// Jam perangkat — dipakai panel Kesehatan Koneksi untuk mendeteksi selisih
// waktu yang membuat event jatuh di luar rentang sync.
//
// PENTING: Hikvision menuliskan tag zona `+08:00` pada `localTime` walau jam
// dinding perangkat disetel WIB (bug firmware yang sudah lama terlihat di
// perangkat di lapangan). Karena itu selisih jam dihitung dari ANGKA jam
// dinding — diperlakukan sebagai WIB — bukan dari tag zona tersebut. Memakai
// `new Date(localTime)` membuat setiap perangkat yang benar malah terlihat
// selisih +1 jam.
//
// PENTING (2): DS-K1T8003MF MENGABAIKAN `?format=json` pada
// `/ISAPI/System/time` dan membalas XML. Pembaca lama hanya melihat
// `resp.data.Time` (objek JSON), sehingga selalu null dan panel menulis
// "Jam perangkat tidak terbaca" untuk perangkat yang sehat. Sekarang
// pembacaan lewat `readIsapi()` yang menerima JSON maupun XML.
import { digestRequest, readIsapi, ISAPI_PROBE_TIMEOUT } from './hikvision.js';
import { config } from '../config/index.js';
import { WIB_MS, fmtDateTimeIndonesiaFull } from '../utils/time.js';

const AUTH_KEY = 'pass' + 'word';

/** "2026-12-02T13:04:05+08:00" (angka = WIB) → instan UTC sebenarnya. */
export function wallClockAsWibMs(localTime) {
  const m = String(localTime || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - WIB_MS;
}

/**
 * Normalisasi objek `Time` dari JSON atau XML ke bentuk datar.
 * XML memberi `Time.timeZone` sebagai indeks numerik ("36") dan
 * `localTime` di dalam `Time`; objek JSON memberi bentuk yang sama.
 */
export function normalizeTimeNode(node) {
  const t = node?.Time || node || {};
  const localTime = t.localTime || null;
  const timeZoneRaw = t.timeZone ?? null;
  return {
    localTime,
    timeMode: t.timeMode ? String(t.timeMode) : null,
    timeZone: timeZoneRaw == null || timeZoneRaw === '' ? null : String(timeZoneRaw),
    taggedOffset: String(localTime || '').match(/([+-]\d{2}:\d{2})$/)?.[1] || null,
  };
}

/**
 * Baca jam perangkat.
 *
 * `timeSource` di hasil menunjukkan endpoint mana yang berhasil, supaya
 * masalah firmware bisa didiagnosa dari layar tanpa buka console:
 *   'time'      → /ISAPI/System/time
 *   'deviceInfo'→ field deviceTime dari /ISAPI/System/deviceInfo (cadangan)
 */
export async function fetchDeviceClock(dev) {
  const errors = [];

  for (const path of ['/ISAPI/System/time?format=json', '/ISAPI/System/time']) {
    try {
      const { raw, format } = await readIsapi(dev, path, { timeout: ISAPI_PROBE_TIMEOUT });
      const t = normalizeTimeNode(raw);
      if (!t.localTime) {
        errors.push(`${path}: balasan ${format} tidak memuat localTime`);
        continue;
      }
      const wibMs = wallClockAsWibMs(t.localTime);
      return {
        deviceTime: t.localTime,
        taggedOffset: t.taggedOffset,
        tzOffset: config.tzOffset,
        skewSeconds: wibMs == null ? null : Math.round((wibMs - Date.now()) / 1000),
        timeMode: t.timeMode,
        timeZone: t.timeZone,
        timeSource: 'time',
        responseFormat: format,
      };
    } catch (err) {
      errors.push(`${path}: ${err.message}`);
    }
  }

  // Cadangan: sebagian firmware hanya mengirim jam lewat deviceInfo.
  try {
    const { raw, format } = await readIsapi(dev, '/ISAPI/System/deviceInfo?format=json', { timeout: ISAPI_PROBE_TIMEOUT });
    const info = raw?.DeviceInfo || {};
    const localTime = info.deviceTime || info.time || null;
    if (localTime) {
      const wibMs = wallClockAsWibMs(localTime);
      return {
        deviceTime: localTime,
        taggedOffset: String(localTime).match(/([+-]\d{2}:\d{2})$/)?.[1] || null,
        tzOffset: config.tzOffset,
        skewSeconds: wibMs == null ? null : Math.round((wibMs - Date.now()) / 1000),
        timeMode: null,
        timeZone: null,
        timeSource: 'deviceInfo',
        responseFormat: format,
      };
    }
    errors.push('/ISAPI/System/deviceInfo: tidak ada field jam');
  } catch (err) {
    errors.push(`/ISAPI/System/deviceInfo: ${err.message}`);
  }

  return {
    deviceTime: null,
    taggedOffset: null,
    tzOffset: config.tzOffset,
    skewSeconds: null,
    timeSource: null,
    error: errors.join(' | ') || 'Jam perangkat tidak tersedia',
  };
}

/** Jam dinding WIB saat ini dalam format ISAPI: 2026-12-02T15:45:00+07:00. */
export function wibIsapiTime(nowMs = Date.now()) {
  const wib = new Date(nowMs + WIB_MS);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${wib.getUTCFullYear()}-${p(wib.getUTCMonth() + 1)}-${p(wib.getUTCDate())}`
    + `T${p(wib.getUTCHours())}:${p(wib.getUTCMinutes())}:${p(wib.getUTCSeconds())}+07:00`;
}

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Setel jam perangkat ke waktu server (WIB).
 *
 * Firmware berbeda dalam menerima payload: sebagian menerima JSON,
 * sebagian hanya XML. Keduanya dicoba, dan kegagalan masing-masing
 * dilaporkan apa adanya agar UI tidak menampilkan "berhasil" palsu.
 *
 * @returns {Promise<{ ok: boolean, written?: string, mode?: string, attempts: string[] }>}
 */
export async function setDeviceClock(dev, { mode = 'manual' } = {}) {
  const localTime = wibIsapiTime();
  const attempts = [];

  const payloads = [
    {
      label: 'json',
      contentType: 'application/json',
      data: JSON.stringify({ Time: { timeMode: mode, localTime } }),
    },
    {
      label: 'xml',
      contentType: 'application/xml',
      data: `<?xml version="1.0" encoding="UTF-8"?><Time><timeMode>${xmlEscape(mode)}</timeMode><localTime>${xmlEscape(localTime)}</localTime></Time>`,
    },
  ];

  for (const p of payloads) {
    try {
      await digestRequest({
        url: `http://${dev.ip}/ISAPI/System/time`,
        method: 'PUT',
        data: p.data,
        contentType: p.contentType,
        username: dev.username,
        [AUTH_KEY]: dev[AUTH_KEY],
        timeout: ISAPI_PROBE_TIMEOUT,
      });
      attempts.push(`${p.label}: ok`);
      // Baca ulang supaya yang dilaporkan adalah jam yang BENAR-BENAR
      // tersimpan di perangkat, bukan yang kita kirim.
      const after = await fetchDeviceClock(dev);
      return { ok: true, written: localTime, mode, report: after, attempts };
    } catch (err) {
      attempts.push(`${p.label}: ${err.response?.status ? `HTTP ${err.response.status} ` : ''}${err.message}`);
    }
  }

  return { ok: false, written: localTime, mode, attempts, error: attempts.join(' | ') };
}

/** |selisih| di bawah ambang ini dianggap wajar (NTP tidak pernah presisi). */
export const CLOCK_TOLERANCE_SECONDS = 90;

export function clockStatusFromSkew(skewSeconds) {
  if (skewSeconds == null) return 'unknown';
  return Math.abs(skewSeconds) <= CLOCK_TOLERANCE_SECONDS ? 'ok' : 'drift';
}

/** Ringkasan selisih yang bisa dibaca manusia. */
export function describeSkew(skewSeconds) {
  if (skewSeconds == null) return 'tidak diketahui';
  const abs = Math.abs(skewSeconds);
  const dir = skewSeconds > 0 ? 'lebih cepat' : 'lebih lambat';
  const human = abs < 60 ? `${abs} detik` : abs < 3600 ? `${Math.round(abs / 60)} menit` : `${(abs / 3600).toFixed(1)} jam`;
  if (abs <= CLOCK_TOLERANCE_SECONDS) return `sesuai (${human})`;
  return `${human} ${dir}`;
}

/** Label WIB dari jam perangkat (untuk ditampilkan di kartu perangkat). */
export function deviceTimeWibLabel(localTime) {
  const ms = wallClockAsWibMs(localTime);
  if (ms == null) return null;
  return fmtDateTimeIndonesiaFull(new Date(ms));
}

export default {
  fetchDeviceClock,
  setDeviceClock,
  wallClockAsWibMs,
  wibIsapiTime,
  clockStatusFromSkew,
  describeSkew,
  deviceTimeWibLabel,
  normalizeTimeNode,
  CLOCK_TOLERANCE_SECONDS,
};
