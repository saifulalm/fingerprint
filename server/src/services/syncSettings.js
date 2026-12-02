// Pengaturan sinkronisasi — satu sumber kebenaran untuk tombol manual,
// backfill, dan penjadwal otomatis.
//
// Disimpan di tabel SystemSetting dengan awalan `sync_` supaya ikut strategi
// penyimpanan yang sudah dipakai modul settings lain (tidak ada tabel baru).
import prisma from '../db.js';

export const SYNC_SETTING_IDS = {
  enabled: 'sync_enabled',
  intervalMinutes: 'sync_interval_minutes',
  overlapMinutes: 'sync_overlap_minutes',
  autoMaxDays: 'sync_auto_max_days',
  pageLimit: 'sync_page_limit',
};

// Default aman: sync otomatis tiap 5 menit, overlap 10 menit (menangkap event
// yang telat dikirim perangkat), dan jendela cadangan 14 hari bila DB kosong.
export const DEFAULT_SYNC_SETTINGS = {
  enabled: true,
  intervalMinutes: 5,
  overlapMinutes: 10,
  autoMaxDays: 14,
  pageLimit: 400,
};

const LIMITS = {
  intervalMinutes: { min: 1, max: 1440 },
  overlapMinutes: { min: 0, max: 240 },
  autoMaxDays: { min: 1, max: 90 },
  pageLimit: { min: 10, max: 5000 },
};

function clampInt(value, { min, max }, fallback) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export async function getSyncSettings() {
  const rows = await prisma.systemSetting.findMany({
    where: { id: { in: Object.values(SYNC_SETTING_IDS) } },
  });
  const map = new Map(rows.map((r) => [r.id, r.value]));
  return {
    enabled: map.has(SYNC_SETTING_IDS.enabled)
      ? String(map.get(SYNC_SETTING_IDS.enabled)) === 'true'
      : DEFAULT_SYNC_SETTINGS.enabled,
    intervalMinutes: clampInt(map.get(SYNC_SETTING_IDS.intervalMinutes), LIMITS.intervalMinutes, DEFAULT_SYNC_SETTINGS.intervalMinutes),
    overlapMinutes: clampInt(map.get(SYNC_SETTING_IDS.overlapMinutes), LIMITS.overlapMinutes, DEFAULT_SYNC_SETTINGS.overlapMinutes),
    autoMaxDays: clampInt(map.get(SYNC_SETTING_IDS.autoMaxDays), LIMITS.autoMaxDays, DEFAULT_SYNC_SETTINGS.autoMaxDays),
    pageLimit: clampInt(map.get(SYNC_SETTING_IDS.pageLimit), LIMITS.pageLimit, DEFAULT_SYNC_SETTINGS.pageLimit),
  };
}

export async function saveSyncSettings(patch = {}) {
  const current = await getSyncSettings();
  const next = {
    enabled: patch.enabled != null ? Boolean(patch.enabled) : current.enabled,
    intervalMinutes: patch.intervalMinutes != null ? clampInt(patch.intervalMinutes, LIMITS.intervalMinutes, current.intervalMinutes) : current.intervalMinutes,
    overlapMinutes: patch.overlapMinutes != null ? clampInt(patch.overlapMinutes, LIMITS.overlapMinutes, current.overlapMinutes) : current.overlapMinutes,
    autoMaxDays: patch.autoMaxDays != null ? clampInt(patch.autoMaxDays, LIMITS.autoMaxDays, current.autoMaxDays) : current.autoMaxDays,
    pageLimit: patch.pageLimit != null ? clampInt(patch.pageLimit, LIMITS.pageLimit, current.pageLimit) : current.pageLimit,
  };

  const writes = [
    prisma.systemSetting.upsert({
      where: { id: SYNC_SETTING_IDS.enabled },
      update: { value: String(next.enabled) },
      create: { id: SYNC_SETTING_IDS.enabled, value: String(next.enabled) },
    }),
    prisma.systemSetting.upsert({
      where: { id: SYNC_SETTING_IDS.intervalMinutes },
      update: { value: String(next.intervalMinutes) },
      create: { id: SYNC_SETTING_IDS.intervalMinutes, value: String(next.intervalMinutes) },
    }),
    prisma.systemSetting.upsert({
      where: { id: SYNC_SETTING_IDS.overlapMinutes },
      update: { value: String(next.overlapMinutes) },
      create: { id: SYNC_SETTING_IDS.overlapMinutes, value: String(next.overlapMinutes) },
    }),
    prisma.systemSetting.upsert({
      where: { id: SYNC_SETTING_IDS.autoMaxDays },
      update: { value: String(next.autoMaxDays) },
      create: { id: SYNC_SETTING_IDS.autoMaxDays, value: String(next.autoMaxDays) },
    }),
    prisma.systemSetting.upsert({
      where: { id: SYNC_SETTING_IDS.pageLimit },
      update: { value: String(next.pageLimit) },
      create: { id: SYNC_SETTING_IDS.pageLimit, value: String(next.pageLimit) },
    }),
  ];

  await prisma.$transaction(writes);
  return next;
}

export default { getSyncSettings, saveSyncSettings, DEFAULT_SYNC_SETTINGS, SYNC_SETTING_IDS };
