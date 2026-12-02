// Mesin sinkronisasi Hikvision → PostgreSQL dengan pelacakan SyncJob.
//
// Perbedaan penting dari `syncRangeToDb` lama:
//   1. Setiap perangkat menghasilkan satu baris SyncJob (running → success /
//      partial / failed) sehingga kegagalan tidak lagi hilang di console.
//   2. Error halaman dan event yang dilewati dihitung dan dikembalikan.
//   3. Batas halaman bisa diatur, dan hasil yang terpotong ditandai
//      `truncated` supaya UI memperingatkan sebelum backfill dianggap selesai.
import { fetchAllEvents, isValidAccess, getVerifyModeFromMinor, getEmpNo } from './hikvision.js';
import { config } from '../config/index.js';
import { parseDeviceTime } from '../utils/time.js';
import prisma from '../db.js';
import { createNameResolver, preferRealName } from './employeeIdentityService.js';
import { getSyncSettings } from './syncSettings.js';
import { createJob, finishJob, failJob } from './syncJobStore.js';

const WIB_MS = 7 * 60 * 60 * 1000;

export function todayWIB() {
  return new Date(Date.now() + WIB_MS).toISOString().slice(0, 10);
}

function shiftDate(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Rentang untuk sync otomatis: mulai dari event terakhir di DB dikurangi
// overlap, bukan selalu 14 hari. Lubang lama tetap bisa diisi lewat backfill.
export async function computeAutoRange(settings) {
  const s = settings || (await getSyncSettings());
  const latest = await prisma.attendanceRecord.findFirst({
    orderBy: { time: 'desc' },
    select: { time: true },
  });
  const endDate = todayWIB();
  if (!latest?.time) {
    return { startDate: shiftDate(endDate, -(s.autoMaxDays - 1)), endDate };
  }
  const wibLatest = new Date(latest.time.getTime() + WIB_MS - s.overlapMinutes * 60 * 1000);
  const startDate = wibLatest.toISOString().slice(0, 10);
  const floor = shiftDate(endDate, -(s.autoMaxDays - 1));
  return { startDate: startDate < floor ? floor : startDate, endDate };
}

async function touchDevice(dev, ok, errorMsg) {
  try {
    await prisma.device.updateMany({
      where: { direction: dev.type },
      data: { lastSeen: ok ? new Date() : undefined, lastError: ok ? null : errorMsg },
    });
  } catch (_) { /* tabel Device opsional saat seeding belum jalan */ }
}

async function syncOneDevice(dev, startDate, endDate, { kind, maxPages, resolver }) {
  const startedAt = Date.now();
  const job = await createJob({
    deviceKey: dev.type,
    deviceLabel: dev.label,
    kind,
    rangeStart: new Date(`${startDate}T00:00:00Z`),
    rangeEnd: new Date(`${endDate}T23:59:59Z`),
  });

  let pulled = 0;
  let inserted = 0;
  let skipped = 0;
  let truncated = false;
  let totalMatches = null;
  const errors = [];

  try {
    const events = await fetchAllEvents(dev, startDate, endDate, { maxPages });
    pulled = events.length;
    truncated = Boolean(events.truncated);
    totalMatches = events.totalMatches ?? null;
    if (events.error) errors.push(events.error);

    const valid = events.filter(isValidAccess);
    skipped += events.length - valid.length;

    for (const ev of valid) {
      try {
        const empNo = getEmpNo(ev);
        const displayName = preferRealName(resolver.name(empNo, ev.deviceKey), ev.name);
        const parsedTime = parseDeviceTime(ev.time);
        if (!parsedTime || isNaN(parsedTime)) { skipped++; continue; }

        await prisma.attendanceRecord.upsert({
          where: { id: `${ev.serialNo || ev.time}-${empNo}-${ev.deviceKey}` },
          update: { employeeName: displayName, time: parsedTime },
          create: {
            id: `${ev.serialNo || ev.time}-${empNo}-${ev.deviceKey}`,
            employeeNo: empNo,
            employeeName: displayName,
            cardNo: ev.cardNo && ev.cardNo !== '-' ? ev.cardNo : null,
            time: parsedTime,
            direction: ev.deviceKey === 'masuk' ? 'Masuk' : 'Keluar',
            verifyMode: getVerifyModeFromMinor(ev.minor),
            doorNo: ev.doorNo != null ? ev.doorNo : 1,
            cardReaderNo: ev.cardReaderNo != null ? ev.cardReaderNo : 1,
            deviceKey: ev.deviceKey,
            deviceLabel: ev.deviceLabel,
            deviceIP: ev.deviceIP,
            major: ev.major ?? null,
            minor: ev.minor ?? null,
            serialNo: ev.serialNo != null ? String(ev.serialNo) : null,
            userType: ev.userType || 'Normal',
            validEnd: null,
            rawTime: ev.time,
          },
        });
        inserted++;
      } catch (err) {
        // Dulu error per event jadi skipped++ tanpa jejak. Sekarang pesan
        // pertama disimpan agar bisa dibaca di riwayat sync.
        skipped++;
        if (errors.length < 5) errors.push(`${empNo || '?'}: ${err.message}`);
      }
    }

    const status = errors.length ? (inserted > 0 ? 'partial' : 'failed') : 'success';
    await finishJob(job.id, {
      status, pulled, inserted, skipped, totalMatches, truncated,
      durationMs: Date.now() - startedAt,
      errorMsg: errors.length ? errors.join('; ').slice(0, 500) : null,
    });
    await touchDevice(dev, status !== 'failed', errors[0] || null);
    return { deviceKey: dev.type, deviceLabel: dev.label, status, pulled, inserted, skipped, truncated, totalMatches, errors };
  } catch (err) {
    await failJob(job.id, {
      pulled, inserted, skipped, truncated,
      durationMs: Date.now() - startedAt,
      errorMsg: err.message?.slice(0, 500) || 'unknown error',
    }).catch(() => {});
    await touchDevice(dev, false, err.message);
    console.warn(`[sync] ${dev.label}: ${err.message}`);
    return { deviceKey: dev.type, deviceLabel: dev.label, status: 'failed', pulled, inserted, skipped, truncated, totalMatches, errors: [err.message] };
  }
}

/**
 * Jalankan sinkronisasi untuk rentang tanggal tertentu.
 *
 * @param {object} opts
 * @param {string} opts.startDate YYYY-MM-DD (WIB)
 * @param {string} opts.endDate   YYYY-MM-DD (WIB)
 * @param {'manual'|'backfill'|'scheduled'|'startup'} opts.kind
 * @param {string[]} opts.onlyDevices deviceKey (masuk/keluar)
 * @param {number} opts.maxPages batas halaman per perangkat
 */
export async function runSync({ startDate, endDate, kind = 'manual', onlyDevices, maxPages } = {}) {
  if (!startDate || !endDate) throw new Error('startDate dan endDate wajib diisi (YYYY-MM-DD).');
  if (startDate > endDate) throw new Error('Tanggal awal tidak boleh melewati tanggal akhir.');

  const settings = await getSyncSettings();
  const targets = onlyDevices?.length
    ? onlyDevices.map((k) => config.devices[k]).filter(Boolean)
    : Object.values(config.devices);
  if (!targets.length) throw new Error('Tidak ada perangkat yang cocok dengan pilihan.');

  const resolver = await createNameResolver();
  const devices = [];
  for (const dev of targets) {
    devices.push(await syncOneDevice(dev, startDate, endDate, {
      kind,
      maxPages: maxPages || settings.pageLimit,
      resolver,
    }));
  }

  const sum = (k) => devices.reduce((n, d) => n + (d[k] || 0), 0);
  return {
    startDate,
    endDate,
    kind,
    synced: sum('inserted'),
    skipped: sum('skipped'),
    pulled: sum('pulled'),
    truncated: devices.some((d) => d.truncated),
    errors: devices.flatMap((d) => d.errors || []),
    devices,
  };
}

export async function runAutoSync() {
  const settings = await getSyncSettings();
  if (!settings.enabled) return { skipped: true, reason: 'disabled' };
  const { startDate, endDate } = await computeAutoRange(settings);
  return runSync({ startDate, endDate, kind: 'scheduled', maxPages: settings.pageLimit });
}

export default { runSync, runAutoSync, computeAutoRange, todayWIB };
