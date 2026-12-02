// Panel detail satu perangkat Hikvision — identitas, jaringan, pintu, jam.
//
// Dipakai dari kartu menu Sinkronisasi. Data diambil dari
// `GET /api/sync/devices/:key/detail` yang membaca langsung ISAPI, jadi
// angka di sini adalah kondisi perangkat saat panel dibuka, bukan cache.
import { useEffect, useState, useCallback } from 'react';
import { RefreshCw, Clock, Cpu, Network, DoorOpen, X, AlertTriangle } from 'lucide-react';
import { useLang } from '../../context/LanguageContext.jsx';
import api from '../../services/api.js';

const rowStyle = { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12, padding: '3px 0' };
const labelStyle = { color: 'var(--text-muted)' };
const valueStyle = { color: 'var(--text)', fontFamily: 'monospace', textAlign: 'right', wordBreak: 'break-all' };

function Row({ label, value }) {
  return (
    <div style={rowStyle}>
      <span style={labelStyle}>{label}</span>
      <span style={valueStyle}>{value || '—'}</span>
    </div>
  );
}

function SubHead({ icon: Icon, label }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 7, margin: '0 0 6px',
      fontSize: 11, fontWeight: 700, letterSpacing: '.5px', textTransform: 'uppercase',
      color: 'var(--text-muted)',
    }}>
      <Icon size={13} style={{ color: 'var(--primary-light)' }} />
      {label}
    </div>
  );
}

/** "2026-12-02T15:19:00+08:00" → "02/12/26, 15.19 WIB" (angka = jam dinding). */
function wallClockText(localTime) {
  if (!localTime) return '—';
  const m = String(localTime).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return localTime;
  return `${m[3]}/${m[2]}/${m[1].slice(2)}, ${m[4]}.${m[5]} WIB`;
}

function clockTone(clock) {
  if (!clock || clock.clockStatus === 'unknown') return 'var(--text-muted)';
  return clock.clockStatus === 'ok' ? 'var(--success)' : 'var(--danger)';
}

export default function DeviceDetailPanel({ deviceKey, label, onClose, onClockSync, clockBusy }) {
  const { t } = useLang();
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get(`/sync/devices/${deviceKey}/detail`);
      setDetail(data);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  }, [deviceKey]);

  useEffect(() => { load(); }, [load]);

  const info = detail?.deviceInfo || {};
  const net = detail?.network?.interfaces?.[0] || {};
  const work = detail?.work || {};
  const clock = detail?.clock || {};
  const caps = detail?.systemCapabilities || [];

  return (
    <div className="card" style={{ marginTop: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <strong style={{ fontSize: 13 }}>{t('sync.detail_title')} — {label}</strong>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-outline btn-sm" onClick={load} disabled={loading}>
            <RefreshCw size={13} style={{ marginRight: 5, animation: loading ? 'spin 1s linear infinite' : 'none' }} />
            {t('sync.refresh')}
          </button>
          <button className="btn btn-outline btn-sm" onClick={onClose} aria-label={t('sync.close')}>
            <X size={13} />
          </button>
        </div>
      </div>

      {error && (
        <div style={{ fontSize: 12, color: 'var(--danger)', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
          <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
          <span style={{ wordBreak: 'break-word' }}>{error}</span>
        </div>
      )}

      {loading && !detail && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('sync.detail_loading')}</div>}

      {detail && (
        <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }}>
          <div>
            <SubHead icon={Cpu} label={t('sync.detail_identity')} />
            <Row label={t('sync.detail_device_name')} value={info.deviceName} />
            <Row label={t('sync.detail_model')} value={info.model} />
            <Row label={t('sync.detail_serial')} value={info.serialNumber} />
            <Row label={t('sync.detail_firmware')} value={info.firmwareVersion} />
            <Row label={t('sync.detail_hardware')} value={info.hardwareVersion} />
            <Row label={t('sync.detail_ip')} value={detail.ip} />
          </div>

          <div>
            <SubHead icon={Network} label={t('sync.detail_network')} />
            <Row label="MAC" value={net.macAddress} />
            <Row label={t('sync.detail_addressing')} value={net.addressingType} />
            <Row label={t('sync.detail_gateway')} value={net.gateway} />
            <Row label="IP" value={net.ipAddress} />
            <Row label={t('sync.detail_capabilities')} value={caps.length ? `${caps.length}` : '—'} />
          </div>

          <div>
            <SubHead icon={DoorOpen} label={t('sync.detail_door')} />
            <Row label={t('sync.detail_door_status')} value={work.online ? (work.doorStatus ?? '—') : t('sync.offline')} />
            <Row label={t('sync.detail_lock')} value={work.doorLockStatus} />
            <Row label={t('sync.detail_tamper')} value={work.hostAntiDismantleStatus} />
            <Row label={t('sync.detail_reader')} value={work.cardReaderOnlineStatus} />
          </div>

          <div>
            <SubHead icon={Clock} label={t('sync.detail_clock')} />
            <Row label={t('sync.detail_device_time')} value={wallClockText(clock.deviceTime)} />
            <Row label={t('sync.detail_skew')} value={clock.skewLabel} />
            <Row label={t('sync.detail_time_mode')} value={clock.timeMode} />
            <Row label={t('sync.detail_tz')} value={clock.timeZone} />
            <Row label={t('sync.detail_source')} value={clock.timeSource || clock.error} />
            <div style={{ fontSize: 11.5, color: clockTone(clock), marginTop: 4 }}>
              {clock.clockStatus === 'ok'
                ? t('sync.clock_ok')
                : clock.clockStatus === 'drift'
                  ? t('sync.clock_drift')
                  : t('sync.clock_unknown')}
            </div>
            {clock.error && (
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4, wordBreak: 'break-word' }}>
                {clock.error}
              </div>
            )}
            <button
              className="btn btn-primary btn-sm"
              onClick={() => onClockSync(deviceKey)}
              disabled={clockBusy}
              style={{ marginTop: 10 }}
            >
              <Clock size={13} style={{ marginRight: 5, animation: clockBusy ? 'spin 1s linear infinite' : 'none' }} />
              {clockBusy ? t('sync.clock_syncing') : t('sync.clock_set')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
