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
  // Jam dinding WIB yang akan ditulis. Tanda zona pada payload MENGIKUTI
  // perangkat: firmware menulis `+08:00` walau jam dindingnya WIB, dan bila
  // kita kirim `+07:00` perangkat menggeser jam satu jam.
  const requested = wibIsapiTime();

  let current = null;
  try { current = await fetchDeviceClock(dev); } catch { /* tetap lanjut */ }

  const tag = current?.taggedOffset || '+08:00';
  const localTime = requested.replace(/\+07:00$/, tag);
  const timeZone = current?.timeZone && /[A-Za-z]/.test(current.timeZone) ? current.timeZone : null;
  const zoneIndex = /^\d+$/.test(String(current?.timeZone || '')) ? Number(current.timeZone) : null;

  const attempts = [];

  // Strategi paling aman: kembalikan XML yang PERANGKAT sendiri kirim, hanya
  // ganti nilai `localTime`. Dengan begitu urutan elemen, atribut version,
  // namespace, dan timeZone persis seperti yang firmware harapkan.
  let echo = null;
  try {
    const r = await readIsapi(dev, '/ISAPI/System/time', { timeout: ISAPI_PROBE_TIMEOUT });
    if (r.format === 'xml' && /<localTime>/.test(String(r.body))) {
      echo = {
        label: 'echo-device-xml',
        path: '/ISAPI/System/time',
        contentType: 'application/xml',
        data: String(r.body).replace(/<localTime>[^<]*<\/localTime>/, `<localTime>${xmlEscape(localTime)}</localTime>`),
      };
    } else if (r.format === 'json' && r.raw?.Time) {
      const clone = JSON.parse(JSON.stringify(r.raw));
      clone.Time.localTime = localTime;
      echo = {
        label: 'echo-device-json',
        path: '/ISAPI/System/time',
        contentType: 'application/json',
        data: JSON.stringify(clone),
      };
    }
  } catch { /* lanjut dengan varian statis */ }

  const variants = [
    ...(echo ? [echo] : []),
    {
      // Bentuk yang diwajibkan ISAPI: envelope dengan version + xmlns.
      label: 'xml-full',
      path: '/ISAPI/System/time',
      contentType: 'application/xml',
      data: `<?xml version="1.0" encoding="UTF-8"?>\n<Time version="2.0" xmlns="http://www.hikvision.com/ver20/XMLSchema">`
        + `<timeMode>${xmlEscape(mode)}</timeMode>`
        + `<localTime>${xmlEscape(localTime)}</localTime>`
        + (timeZone ? `<timeZone>${xmlEscape(timeZone)}</timeZone>` : '')
        + `</Time>`,
    },
    {
      // Tanpa atribut — sebagian firmware lama justru menolak atribut.
      label: 'xml-plain',
      path: '/ISAPI/System/time',
      contentType: 'application/xml',
      data: `<?xml version="1.0" encoding="UTF-8"?><Time><timeMode>${xmlEscape(mode)}</timeMode><localTime>${xmlEscape(localTime)}</localTime></Time>`,
    },
    {
      // Endpoint khusus jam saja — yang dipakai banyak terminal akses.
      label: 'localTime',
      path: '/ISAPI/System/time/localTime',
      contentType: 'application/xml',
      data: `<?xml version="1.0" encoding="UTF-8"?><Time><localTime>${xmlEscape(localTime)}</localTime></Time>`,
    },
    {
      label: 'json',
      path: '/ISAPI/System/time',
      contentType: 'application/json',
      data: JSON.stringify({
        Time: {
          timeMode: mode,
          localTime,
          ...(zoneIndex != null ? { timeZone: zoneIndex } : {}),
        },
      }),
    },
    {
      // Sebagian firmware hanya menerima JSON bila format=json diminta.
      label: 'json-format',
      path: '/ISAPI/System/time?format=json',
      contentType: 'application/json',
      data: JSON.stringify({
        Time: {
          timeMode: mode,
          localTime,
          ...(zoneIndex != null ? { timeZone: zoneIndex } : {}),
        },
      }),
    },
  ];

  for (const v of variants) {
    try {
      const resp = await digestRequest({
        url: `http://${dev.ip}${v.path}`,
        method: 'PUT',
        data: v.data,
        contentType: v.contentType,
        username: dev.username,
        [AUTH_KEY]: dev[AUTH_KEY],
        timeout: ISAPI_PROBE_TIMEOUT,
      });
      // ISAPI bisa membalas 200 dengan statusCode 4 di dalam body.
      const rejected = isapiRejection(resp.data);
      if (rejected) {
        attempts.push(`${v.label}: ${rejected}`);
        continue;
      }
      attempts.push(`${v.label}: ok`);
      // Baca ulang supaya yang dilaporkan adalah jam yang BENAR-BENAR
      // tersimpan di perangkat, bukan yang kita kirim.
      const after = await fetchDeviceClock(dev);
      return { ok: true, written: localTime, mode, timeZone, tag, report: after, attempts };
    } catch (err) {
      attempts.push(`${v.label}: ${describePutError(err)}`);
    }
  }

  return {
    ok: false,
    written: localTime,
    mode,
    timeZone,
    tag,
    attempts,
    error: `Perangkat menolak penyetelan jam. ${attempts.join(' | ')}`,
  };
}

/** Ambil alasan penolakan dari body ISAPI (XML atau JSON), tanpa tag. */
function isapiRejection(body) {
  if (body == null) return null;
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const code = (text.match(/"?statusCode"?\s*[:=]\s*"?([1-9])/) || text.match(/<statusCode>\s*([1-9])/) || [])[1];
  if (!code || Number(code) < 4) return null;
  const reason = (text.match(/"?statusString"?\s*[:=]\s*"?([^"<]+)/) || [])[1] || '';
  return `statusCode ${code}${reason ? ` (${reason.trim()})` : ''}`;
}

/** Pesan error yang menyertakan alasan dari perangkat, bukan hanya "400". */
function describePutError(err) {
  const status = err.response?.status;
  const body = err.response?.data;
  let reason = '';
  if (body != null) {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    const clean = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    reason = clean.slice(0, 140);
  }
  return `${status ? `HTTP ${status}` : err.message}${reason ? ` — ${reason}` : ''}`;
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
