// Attendance sync service — menyinkronkan event Hikvision → PostgreSQL
//
// DIPISAHKAN dari controller karena dipakai oleh tiga tempat:
//   1. POST /api/attendance/sync  (trigger manual)
//   2. Startup server (sinkronisasi otomatis)
//   3. Endpoint laporan (auto-sync agar laporan tidak pernah kosong)
//
// MASALAH YANG DISELESAIKAN:
//   - Pagination perangkat terpotong (lihat fetchAllEvents di hikvision.js).
//   - Event sensor pintu (minor 21/22/23/24/49) tanpa employeeNo tidak boleh
//     masuk tabel laporan.
import prisma from '../db.js';

/**
 * Sinkronkan seluruh event perangkat untuk sebuah rentang tanggal ke DB.
 *
 * @param {string} startDate YYYY-MM-DD (WIB)
 * @param {string} endDate   YYYY-MM-DD (WIB)
 * @param {object} opts
 * @param {string[]} opts.onlyDevices daftar deviceKey yang disinkronkan (default semua)
 * @returns {Promise<{ synced:number, skipped:number, byDevice:object, errors:string[] }>}
 */
export async function syncRangeToDb(startDate, endDate, opts = {}) {
  // Delegasi ke mesin sync baru (syncService) supaya jalur manual/laporan juga
  // menulis SyncJob, menghitung pemotongan halaman, dan meneruskan error.
  const { runSync } = await import('./syncService.js');
  const result = await runSync({
    startDate,
    endDate,
    kind: opts.kind || 'manual',
    onlyDevices: opts.onlyDevices,
    maxPages: opts.maxPages,
  });
  const byDevice = {};
  for (const d of result.devices || []) byDevice[d.deviceKey] = d.inserted;
  return {
    synced: result.synced,
    skipped: result.skipped,
    byDevice,
    errors: result.errors,
    truncated: result.truncated,
    devices: result.devices,
  };
}

/**
 * Cek apakah sebuah rentang tanggal sudah ada datanya di DB.
 * Dipakai untuk deciding auto-sync sebelum membuat laporan.
 *
 * @param {string} startDate YYYY-MM-DD
 * @param {string} endDate   YYYY-MM-DD
 * @returns {Promise<{ count:number, latest:Date|null }>}
 */
export async function checkRangeCoverage(startDate, endDate) {
  const { wibRangeToUtc } = await import('../utils/time.js');
  const range = wibRangeToUtc(startDate, endDate);
  const count = await prisma.attendanceRecord.count({
    where: { time: { gte: range.gte, lte: range.lte } },
  });
  const latest = await prisma.attendanceRecord.findFirst({
    where: { time: { gte: range.gte, lte: range.lte } },
    orderBy: { time: 'desc' },
    select: { time: true },
  });
  return { count, latest: latest?.time ?? null };
}

export default { syncRangeToDb, checkRangeCoverage };
