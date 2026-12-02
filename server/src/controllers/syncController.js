// Controller sinkronisasi — status, backfill, riwayat, pengaturan, probe.
import { runSync } from '../services/syncService.js';
import {
  getSyncOverview,
  getSyncHistory,
  probeDevices,
} from '../services/syncStatusService.js';
import { getSyncSettings, saveSyncSettings } from '../services/syncSettings.js';
import { restartSyncScheduler, getSchedulerState } from '../services/syncScheduler.js';
import {
  fetchDeviceClock,
  setDeviceClock,
  clockStatusFromSkew,
  describeSkew,
  deviceTimeWibLabel,
  wibIsapiTime,
  CLOCK_TOLERANCE_SECONDS,
} from '../services/deviceClock.js';
import { getDeviceCapabilities, getNetworkInfo, getDoorWorkStatus } from '../services/hikvisionAdmin.js';
import { config } from '../config/index.js';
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

// ─── Jam & detail per perangkat ────────────────────────────────────────────────

function requireDevice(key) {
  const dev = config.devices[key];
  if (!dev) {
    const err = new Error(`Perangkat "${key}" tidak dikenal.`);
    err.status = 404;
    throw err;
  }
  return dev;
}

/** Jam perangkat + selisih terhadap jam server (WIB). */
export async function getDeviceClock(req, res) {
  const dev = requireDevice(req.params.key);
  const clock = await fetchDeviceClock(dev);
  const clockSkewSeconds = clock.skewSeconds ?? null;
  res.json({
    deviceKey: req.params.key,
    label: dev.label,
    serverTimeWib: wibIsapiTime(),
    ...clock,
    clockStatus: clock.error ? 'unknown' : clockStatusFromSkew(clockSkewSeconds),
    skewLabel: describeSkew(clockSkewSeconds),
    toleranceSeconds: CLOCK_TOLERANCE_SECONDS,
    deviceLabelWib: deviceTimeWibLabel(clock.deviceTime),
  });
}

/** Setel jam perangkat dari jam server (WIB), lalu laporkan hasil bacaan ulang. */
export async function postDeviceClockSync(req, res) {
  const dev = requireDevice(req.params.key);
  const mode = req.body?.mode === 'ntp' ? 'NTP' : 'manual';
  const result = await setDeviceClock(dev, { mode });
  res.status(result.ok ? 200 : 502).json({
    deviceKey: req.params.key,
    label: dev.label,
    serverTimeWib: wibIsapiTime(),
    ...result,
    clockStatus: result.report?.error ? 'unknown' : clockStatusFromSkew(result.report?.skewSeconds ?? null),
    skewLabel: describeSkew(result.report?.skewSeconds ?? null),
  });
}

/** Detail lengkap satu perangkat: identitas, kapabilitas, jaringan, pintu, jam. */
export async function getDeviceDetail(req, res) {
  const dev = requireDevice(req.params.key);
  const [caps, net, work, clock] = await Promise.all([
    getDeviceCapabilities(dev),
    getNetworkInfo(dev),
    getDoorWorkStatus(dev),
    fetchDeviceClock(dev),
  ]);
  res.json({
    deviceKey: req.params.key,
    label: dev.label,
    ip: dev.ip,
    ...caps,
    network: net,
    work,
    clock: {
      ...clock,
      clockStatus: clock.error ? 'unknown' : clockStatusFromSkew(clock.skewSeconds ?? null),
      skewLabel: describeSkew(clock.skewSeconds ?? null),
      toleranceSeconds: CLOCK_TOLERANCE_SECONDS,
      deviceLabelWib: deviceTimeWibLabel(clock.deviceTime),
    },
  });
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
  getDeviceClock,
  postDeviceClockSync,
  getDeviceDetail,
};
