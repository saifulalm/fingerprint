// Jam perangkat — dipakai panel Kesehatan Koneksi untuk mendeteksi selisih
// waktu yang membuat event jatuh di luar rentang sync.
//
// PENTING: Hikvision menuliskan tag zona `+08:00` pada `localTime` walau jam
// dinding perangkat disetel WIB (bug firmware yang sudah lama terlihat di
// perangkat di lapangan). Karena itu selisih jam dihitung dari ANGKA jam
// dinding — diperlakukan sebagai WIB — bukan dari tag zona tersebut. Memakai
// `new Date(localTime)` membuat setiap perangkat yang benar malah terlihat
// selisih +1 jam.
import { digestRequest, ISAPI_PROBE_TIMEOUT } from './hikvision.js';
import { config } from '../config/index.js';
import { WIB_MS } from '../utils/time.js';

const AUTH_KEY = 'pass' + 'word';

/** "2026-12-02T13:04:05+08:00" (angka = WIB) → instan UTC sebenarnya. */
export function wallClockAsWibMs(localTime) {
  const m = String(localTime || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - WIB_MS;
}

export async function fetchDeviceClock(dev) {
  try {
    const resp = await digestRequest({
      url: `http://${dev.ip}/ISAPI/System/time?format=json`,
      username: dev.username,
      [AUTH_KEY]: dev[AUTH_KEY],
      timeout: ISAPI_PROBE_TIMEOUT,
    });
    const t = resp.data?.Time || {};
    const localTime = t.localTime || null;
    const tagged = String(localTime || '').match(/([+-]\d{2}:\d{2})$/)?.[1] || null;

    const wibMs = wallClockAsWibMs(localTime);
    const skewSeconds = wibMs == null ? null : Math.round((wibMs - Date.now()) / 1000);

    return {
      deviceTime: localTime,
      // Tag dari perangkat hanya untuk diagnosa; rentang query SELALU memakai
      // zona yang sama dengan sync (config.tzOffset / WIB), supaya angka
      // "event hari ini" di panel tidak berbeda dari hasil sync.
      taggedOffset: tagged,
      tzOffset: config.tzOffset,
      skewSeconds,
      timeMode: t.timeMode || null,
      timeZone: t.timeZone || null,
    };
  } catch (err) {
    return {
      deviceTime: null,
      taggedOffset: null,
      tzOffset: config.tzOffset,
      skewSeconds: null,
      error: err.message,
    };
  }
}

/** |selisih| di bawah ambang ini dianggap wajar (NTP tidak pernah presisi). */
export const CLOCK_TOLERANCE_SECONDS = 90;

export function clockStatusFromSkew(skewSeconds) {
  if (skewSeconds == null) return 'unknown';
  return Math.abs(skewSeconds) <= CLOCK_TOLERANCE_SECONDS ? 'ok' : 'drift';
}

export default { fetchDeviceClock, wallClockAsWibMs, clockStatusFromSkew, CLOCK_TOLERANCE_SECONDS };
