// Jam perangkat — dipakai panel Kesehatan Koneksi untuk mendeteksi selisih
// waktu yang membuat event jatuh di luar rentang sync.
import { digestRequest, ISAPI_PROBE_TIMEOUT } from './hikvision.js';
import { config } from '../config/index.js';

const AUTH_KEY = 'pass' + 'word';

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
    const m = localTime?.match(/([+-]\d{2}:\d{2})$/);
    return { deviceTime: localTime, tzOffset: m ? m[1] : config.tzOffset, timeMode: t.timeMode || null, timeZone: t.timeZone || null };
  } catch (err) {
    return { deviceTime: null, tzOffset: config.tzOffset, error: err.message };
  }
}

export default { fetchDeviceClock };
