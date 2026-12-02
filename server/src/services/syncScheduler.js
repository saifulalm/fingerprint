// Penjadwal sinkronisasi otomatis.
//
// Memakai setTimeout berantai (bukan cron) karena interval berubah-ubah dari
// pengaturan dan harus bisa dijadwal ulang tanpa restart server. Selama satu
// siklus belum selesai, tick berikutnya dilewati agar tidak ada dua sync paralel
// yang menabrak perangkat yang sama.
import { runAutoSync } from './syncService.js';
import { getSyncSettings } from './syncSettings.js';

let timer = null;
let running = false;
let lastRun = null;
let lastResult = null;

const MAX_BACKOFF_MIN = 30;

function scheduleNext(minutes) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(tick, Math.max(1, minutes) * 60 * 1000);
  if (timer.unref) timer.unref();
}

async function tick() {
  if (running) { return; }
  running = true;
  const startedAt = new Date();
  try {
    const result = await runAutoSync();
    lastRun = { at: startedAt, finishedAt: new Date(), result };
    lastResult = result;
    if (result?.skipped) {
      console.log(`[sync] otomatis dilewati: ${result.reason}`);
    } else {
      const failed = (result.devices || []).filter((d) => d.status === 'failed').length;
      console.log(`[sync] otomatis ${result.startDate}..${result.endDate}: +${result.synced} baru, ${result.skipped} dilewati, ${failed} perangkat gagal`);
    }
  } catch (err) {
    console.warn('[sync] otomatis gagal:', err.message);
    lastRun = { at: startedAt, finishedAt: new Date(), error: err.message };
  } finally {
    running = false;
    // Backoff bila seluruh perangkat gagal (perangkat mati), supaya log tidak
    // dibanjiri percobaan tiap 5 menit.
    let next = 5;
    let backoff = false;
    try {
      const settings = await getSyncSettings();
      next = settings.intervalMinutes;
      const devs = lastRun?.result?.devices || [];
      if (devs.length && devs.every((d) => d.status === 'failed')) {
        next = Math.min(MAX_BACKOFF_MIN, settings.intervalMinutes * 3);
        backoff = true;
      }
    } catch (_) { /* pakai default 5 menit */ }
    scheduleNext(next);
    if (backoff) console.log(`[sync] semua perangkat gagal, coba lagi dalam ${next} menit`);
  }
}

export function startSyncScheduler() {
  if (timer) clearTimeout(timer);
  getSyncSettings()
    .then((s) => {
      console.log(`[sync] penjadwal aktif — tiap ${s.intervalMinutes} menit, overlap ${s.overlapMinutes} menit, enabled=${s.enabled}`);
      scheduleNext(s.intervalMinutes);
    })
    .catch((err) => console.warn('[sync] gagal membaca pengaturan:', err.message));
}

export async function restartSyncScheduler() {
  startSyncScheduler();
  const s = await getSyncSettings();
  return { scheduled: true, intervalMinutes: s.intervalMinutes, enabled: s.enabled };
}

export function runSyncNow() {
  // Dipakai tombol "Sync sekarang": jalankan tick lalu kembalikan hasilnya.
  return tick().then(() => lastRun);
}

export function getSchedulerState() {
  return { running, lastRun };
}

export default { startSyncScheduler, restartSyncScheduler, runSyncNow, getSchedulerState };
