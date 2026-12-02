// Status & riwayat sinkronisasi — semua angka yang ditampilkan menu.
import prisma from '../db.js';
import { config } from '../config/index.js';
import { getSyncSettings } from './syncSettings.js';
import { getDeviceInfo } from './hikvision.js';
import { fetchEventTotal } from './hikvision.js';
import { fetchDeviceClock, clockStatusFromSkew, CLOCK_TOLERANCE_SECONDS } from './deviceClock.js';
import { todayWIB } from './syncService.js';
import { latestJob, listJobs } from './syncJobStore.js';
import { fmtDateTimeIndonesiaFull } from '../utils/time.js';

const WIB_MS = 7 * 60 * 60 * 1000;

function toWib(ts) {
  if (!ts) return null;
  return new Date(new Date(ts).getTime() + WIB_MS);
}

/** Status per perangkat: data terakhir, lag, event hari ini, job terakhir. */
export async function getDeviceStatuses() {
  const today = todayWIB();
  const rows = await prisma.attendanceRecord.groupBy({
    by: ['deviceKey'],
    _max: { time: true },
    _count: { _all: true },
  });
  const todayRows = await prisma.$queryRawUnsafe(
    `SELECT "deviceKey", count(*)::int AS n FROM "AttendanceRecord"
     WHERE (time + interval '7 hours')::date = $1::date
     GROUP BY 1`,
    today,
  );
  const todayMap = new Map(todayRows.map((r) => [r.deviceKey, r.n]));

  const statuses = [];
  for (const [key, dev] of Object.entries(config.devices)) {
    const row = rows.find((r) => r.deviceKey === key);
    const lastJob = await latestJob(key);
    const latestEvent = row?._max.time || null;
    const lagMinutes = latestEvent ? Math.round((Date.now() - latestEvent.getTime()) / 60000) : null;
    statuses.push({
      deviceKey: key,
      label: dev.label,
      ip: dev.ip,
      direction: dev.direction || key,
      totalRecords: row?._count._all || 0,
      latestEventAt: latestEvent,
      latestEventWib: toWib(latestEvent),
      lagMinutes,
      todayCount: todayMap.get(key) || 0,
      lastJob: lastJob ? {
        id: lastJob.id,
        kind: lastJob.kind,
        status: lastJob.status,
        inserted: lastJob.inserted,
        skipped: lastJob.skipped,
        truncated: lastJob.truncated,
        startTime: lastJob.startTime,
        endTime: lastJob.endTime,
        errorMsg: lastJob.errorMsg,
      } : null,
    });
  }
  return statuses;
}

/** Lubang data per hari (tanggal tanpa event padahal hari kerja). */
export async function getCoverageGaps({ days = 30, skipWeekend = true } = {}) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT to_char(time + interval '7 hours', 'YYYY-MM-DD') AS d, count(*)::int AS n
     FROM "AttendanceRecord"
     WHERE time >= now() - ($1::int || ' days')::interval
     GROUP BY 1`,
    days,
  );
  const have = new Map(rows.map((r) => [r.d, r.n]));
  const gaps = [];
  const cursor = new Date();
  for (let i = 0; i < days; i++) {
    const day = new Date(cursor.getTime() + WIB_MS - i * 86400000).toISOString().slice(0, 10);
    const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
    const weekend = dow === 0 || dow === 6;
    if (!have.has(day) && !(skipWeekend && weekend)) gaps.push(day);
  }
  return gaps;
}

export async function getSyncHistory({ limit = 25, deviceKey = null } = {}) {
  const rows = await listJobs({ limit, deviceKey });
  return rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

/** Uji konektivitas ISAPI + selisih jam perangkat vs server. */
export async function probeDevices() {
  const out = [];
  for (const [key, dev] of Object.entries(config.devices)) {
    const info = await getDeviceInfo(dev);
    let clockSkewSeconds = null;
    let clockStatus = 'unknown';
    let deviceTime = null;
    let taggedOffset = null;
    let timeMode = null;
    let timeZone = null;
    let clockError = null;
    if (info?.status === 'online') {
      const clock = await fetchDeviceClock(dev);
      deviceTime = clock.deviceTime;
      taggedOffset = clock.taggedOffset || null;
      clockSkewSeconds = clock.skewSeconds ?? null;
      timeMode = clock.timeMode || null;
      timeZone = clock.timeZone || null;
      clockStatus = clockStatusFromSkew(clockSkewSeconds);
      if (clock.error) {
        // Jam tidak terbaca bukan alasan menganggap perangkat mati; status
        // jam tetap 'unknown' dan error perangkat asli dipertahankan.
        clockStatus = 'unknown';
        clockError = clock.error;
      }
    }
    let totalToday = null;
    if (info?.status === 'online') {
      // Rentang query memakai zona yang sama dengan sync (WIB), bukan tag
      // zona dari perangkat yang bisa +08:00.
      const r = await fetchEventTotal(dev, todayWIB(), todayWIB(), { tzOffset: config.tzOffset });
      totalToday = r.total;
    }
    out.push({
      deviceKey: key,
      label: dev.label,
      ip: dev.ip,
      online: info?.status === 'online',
      model: info?.model || null,
      serialNo: info?.serialNumber || null,
      firmwareVersion: info?.firmwareVersion || null,
      deviceTime,
      taggedOffset,
      timeMode,
      timeZone,
      clockSkewSeconds,
      clockStatus,
      clockError,
      clockToleranceSeconds: CLOCK_TOLERANCE_SECONDS,
      deviceEventToday: totalToday,
      error: info?.error || null,
    });
  }
  return out;
}

export async function getSyncOverview() {
  const settings = await getSyncSettings();
  const [devices, gaps, history] = await Promise.all([
    getDeviceStatuses(),
    getCoverageGaps({ days: 30 }),
    getSyncHistory({ limit: 10 }),
  ]);
  const now = new Date();
  return {
    serverTime: now,
    // Jam server diformat eksplisit sebagai WIB: tidak bergantung pada TZ
    // proses Node di server produksi.
    serverTimeWib: fmtDateTimeIndonesiaFull(now),
    timezone: 'Asia/Jakarta (WIB, UTC+07:00)',
    todayWib: todayWIB(),
    settings,
    devices,
    coverageGaps: gaps,
    recentJobs: history,
  };
}

export default { getSyncOverview, getDeviceStatuses, getCoverageGaps, getSyncHistory, probeDevices };
