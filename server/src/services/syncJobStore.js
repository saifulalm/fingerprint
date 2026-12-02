// Akses tabel SyncJob.
//
// Kenapa lewat SQL mentah: Prisma CLI (`prisma db push` / `generate`) tidak bisa
// dijalankan di sebagian lingkungan (mis. sandbox yang memblokir spawn engine),
// sehingga klien Prisma yang ter-generate tidak memuat kolom SyncJob terbaru.
// Modul ini memakai kolom yang sama persis dengan schema.prisma, jadi setelah
// `prisma generate` di mesin lain berhasil, modul tetap kompatibel.
import prisma from '../db.js';

const TABLE = '"SyncJob"';

export async function createJob({ deviceKey, deviceLabel, kind, rangeStart, rangeEnd }) {
  const [row] = await prisma.$queryRawUnsafe(
    `INSERT INTO ${TABLE} (id, "deviceKey", "deviceLabel", kind, status, "rangeStart", "rangeEnd", "startTime", "createdAt")
     VALUES (gen_random_uuid()::text, $1, $2, $3, 'running', $4, $5, now(), now())
     RETURNING id`,
    deviceKey, deviceLabel, kind, rangeStart, rangeEnd,
  );
  return row;
}

export async function finishJob(id, data) {
  await prisma.$executeRawUnsafe(
    `UPDATE ${TABLE}
        SET status = $2, pulled = $3, inserted = $4, skipped = $5,
            "totalMatches" = $6, truncated = $7, "durationMs" = $8,
            "recordsCount" = $4, "errorMsg" = $9, "endTime" = now()
      WHERE id = $1`,
    id, data.status, data.pulled ?? 0, data.inserted ?? 0, data.skipped ?? 0,
    data.totalMatches ?? null, Boolean(data.truncated), data.durationMs ?? null,
    data.errorMsg ?? null,
  );
}

export async function failJob(id, data) {
  await prisma.$executeRawUnsafe(
    `UPDATE ${TABLE}
        SET status = 'failed', pulled = $2, inserted = $3, skipped = $4,
            truncated = $5, "durationMs" = $6, "recordsCount" = $3,
            "errorMsg" = $7, "endTime" = now()
      WHERE id = $1`,
    id, data.pulled ?? 0, data.inserted ?? 0, data.skipped ?? 0,
    Boolean(data.truncated), data.durationMs ?? null, data.errorMsg ?? null,
  );
}

const SELECT_COLS = `id, "deviceKey", "deviceLabel", kind, status, "rangeStart", "rangeEnd",
  pulled, inserted, skipped, "totalMatches", truncated, "durationMs",
  "startTime", "endTime", "recordsCount", "errorMsg", "createdAt"`;

export async function listJobs({ limit = 25, deviceKey = null } = {}) {
  const lim = Math.min(200, Math.max(1, Number(limit) || 25));
  if (deviceKey) {
    return prisma.$queryRawUnsafe(
      `SELECT ${SELECT_COLS} FROM ${TABLE} WHERE "deviceKey" = $1 ORDER BY "createdAt" DESC LIMIT $2`,
      deviceKey, lim,
    );
  }
  return prisma.$queryRawUnsafe(
    `SELECT ${SELECT_COLS} FROM ${TABLE} ORDER BY "createdAt" DESC LIMIT $1`, lim,
  );
}

export async function latestJob(deviceKey) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT ${SELECT_COLS} FROM ${TABLE} WHERE "deviceKey" = $1 ORDER BY "createdAt" DESC LIMIT 1`,
    deviceKey,
  );
  return rows[0] || null;
}

export async function findJob(id) {
  const rows = await prisma.$queryRawUnsafe(`SELECT id FROM ${TABLE} WHERE id = $1`, id);
  return rows[0] || null;
}

export async function deleteJob(id) {
  await prisma.$executeRawUnsafe(`DELETE FROM ${TABLE} WHERE id = $1`, id);
}

export default { createJob, finishJob, failJob, listJobs, latestJob, findJob, deleteJob };
