// Controller sinkronisasi — status, backfill, riwayat, pengaturan, probe.
import { runSync } from '../services/syncService.js';
import {
  getSyncOverview,
  getSyncHistory,
  probeDevices,
} from '../services/syncStatusService.js';
import { getSyncSettings, saveSyncSettings } from '../services/syncSettings.js';
import { restartSyncScheduler, getSchedulerState } from '../services/syncScheduler.js';
import prisma from '../db.js';
import { findJob, deleteJob as removeJob } from '../services/syncJobStore.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateRange(body = {}) {
  const startDate = String(body.startDate || '').trim();
  const endDate = String(body.endDate || '').trim();
  if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) {
    const err = new Error('Format tanggal harus YYYY-MM-DD (mis. 2026-11-10).');
    err.status = 400;
    throw err;
  }
  if (startDate > endDate) {
    const err = new Error('Tanggal awal tidak boleh melewati tanggal akhir.');
    err.status = 400;
    throw err;
  }
  return { startDate, endDate };
}

export async function getOverview(req, res) {
  const data = await getSyncOverview();
  res.json({ ...data, scheduler: getSchedulerState() });
}

export async function getHistory(req, res) {
  const jobs = await getSyncHistory({
    limit: req.query.limit || 25,
    deviceKey: req.query.deviceKey || null,
  });
  res.json({ jobs });
}

export async function postRunNow(req, res) {
  const { startDate, endDate } = parseDateRange(req.body);
  const onlyDevices = Array.isArray(req.body.devices) && req.body.devices.length ? req.body.devices : null;
  const result = await runSync({
    startDate,
    endDate,
    kind: req.body.kind === 'backfill' ? 'backfill' : 'manual',
    onlyDevices,
  });
  res.json(result);
}

export async function getSettings(req, res) {
  res.json(await getSyncSettings());
}

export async function putSettings(req, res) {
  const saved = await saveSyncSettings(req.body || {});
  await restartSyncScheduler();
  res.json(saved);
}

export async function postProbe(req, res) {
  res.json({ devices: await probeDevices() });
}

export async function deleteJob(req, res) {
  const id = String(req.params.id || '');
  const existing = await findJob(id);
  if (!existing) return res.status(404).json({ error: 'Riwayat sync tidak ditemukan.' });
  await removeJob(id);
  res.json({ deleted: id });
}

export default {
  getOverview,
  getHistory,
  postRunNow,
  getSettings,
  putSettings,
  postProbe,
  deleteJob,
};
