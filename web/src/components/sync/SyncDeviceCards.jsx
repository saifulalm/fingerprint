// Kartu status per perangkat + aksi sync cepat.
import { Wifi, WifiOff, RefreshCw, Clock, Database, AlertTriangle, Activity } from 'lucide-react';
import { useLang } from '../../context/LanguageContext.jsx';

function lagLabel(minutes, t) {
  if (minutes == null) return t('sync.never');
  if (minutes < 60) return `${minutes} ${t('sync.minutes')}`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} ${t('sync.hours')}`;
  return `${Math.round(minutes / 1440)} ${t('sync.days')}`;
}

function fmt(ts, withWib = true) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d)) return '—';
  // Selalu tampilkan WIB, apa pun zona waktu browser/komputer admin.
  const text = d.toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta', dateStyle: 'short', timeStyle: 'short',
  });
  return withWib ? `${text} WIB` : text;
}

/**
 * Jam dinding perangkat ("2026-12-02T15:19:00+08:00") → "02/12/26, 15.19 WIB".
 * TIDAK lewat `new Date()`: tag zona dari firmware tidak bisa dipercaya
 * (menulis +08:00 walau jam disetel WIB), jadi angka jamnya dipakai apa adanya.
 */
function wallClock(localTime) {
  if (!localTime) return '—';
  const m = String(localTime).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return String(localTime);
  return `${m[3]}/${m[2]}/${m[1].slice(2)}, ${m[4]}.${m[5]} WIB`;
}

function skewLabel(seconds) {
  if (seconds == null) return '—';
  const abs = Math.abs(seconds);
  if (abs < 60) return `${seconds > 0 ? '+' : ''}${seconds} s`;
  return `${seconds > 0 ? '+' : ''}${Math.round(seconds / 60)} mnt`;
}

const statusColor = {
  success: 'var(--success)',
  partial: 'var(--warning)',
  failed: 'var(--danger)',
  running: 'var(--cyan)',
};

export default function SyncDeviceCards({ devices, probing, onProbe, onSyncNow, syncingKey, onClockSync, clockBusyKey, onOpenDetail, detailDeviceKey, renderDetail }) {
  const { t } = useLang();

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 13, color: 'var(--text-sub)' }}>
          {t('sync.status_hint')}
        </div>
        <button className="btn btn-outline btn-sm" onClick={onProbe} disabled={probing}>
          <Activity size={14} style={{ marginRight: 6 }} />
          {probing ? t('sync.probing') : t('sync.probe')}
        </button>
      </div>

      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))' }}>
        {devices.map((d) => {
          const online = d.probe ? d.probe.online : null;
          const lastJob = d.lastJob;
          return (
            <div key={d.deviceKey} className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {online === false
                    ? <WifiOff size={16} style={{ color: 'var(--danger)' }} />
                    : <Wifi size={16} style={{ color: online ? 'var(--success)' : 'var(--text-muted)' }} />}
                  <strong style={{ fontSize: 14 }}>{d.label}</strong>
                </div>
                <span style={{
                  fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 'var(--radius-full)',
                  background: online === false ? 'rgba(239,68,68,.14)' : online ? 'rgba(16,185,129,.14)' : 'rgba(255,255,255,.06)',
                  color: online === false ? 'var(--danger)' : online ? 'var(--success)' : 'var(--text-muted)',
                  textTransform: 'uppercase', letterSpacing: '.4px',
                }}>
                  {online == null ? t('sync.unknown') : online ? t('sync.online') : t('sync.offline')}
                </span>
              </div>

              <div style={{ fontSize: 12, color: 'var(--text-sub)', display: 'grid', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{d.ip}</span>
                  <span style={{ fontFamily: 'monospace' }}>{d.totalRecords} {t('sync.records')}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span><Clock size={12} style={{ verticalAlign: -2, marginRight: 4 }} />{t('sync.last_event')}</span>
                  <span>{fmt(d.latestEventAt)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span><Database size={12} style={{ verticalAlign: -2, marginRight: 4 }} />{t('sync.today_count')}</span>
                  <span>{d.todayCount}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{t('sync.lag')}</span>
                  <span style={{ color: d.lagMinutes > 1440 ? 'var(--danger)' : 'var(--text)' }}>
                    {lagLabel(d.lagMinutes, t)}
                  </span>
                </div>
              </div>

              {lastJob && (
                <div style={{
                  fontSize: 11, padding: '8px 10px', borderRadius: 'var(--radius-sm)',
                  background: 'rgba(255,255,255,.03)', border: '1px solid var(--border)',
                  color: 'var(--text-sub)', display: 'flex', flexDirection: 'column', gap: 3,
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ fontWeight: 700, color: statusColor[lastJob.status] || 'var(--text)' }}>
                      {t(`sync.status_${lastJob.status}`)}
                    </span>
                    <span>{fmt(lastJob.createdAt)}</span>
                  </div>
                  <div>+{lastJob.inserted} · {lastJob.skipped} {t('sync.skipped')}</div>
                  {lastJob.errorMsg && (
                    <div style={{ color: 'var(--warning)', wordBreak: 'break-word' }}>
                      <AlertTriangle size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                      {lastJob.errorMsg}
                    </div>
                  )}
                </div>
              )}

              {d.probe && (
                <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'grid', gap: 3 }}>
                  {d.probe.error
                    ? <span style={{ color: 'var(--danger)' }}>{d.probe.error}</span>
                    : <>
                        <span>{d.probe.model || 'Hikvision'} · {wallClock(d.probe.deviceTime)}</span>
                        <span style={{
                          color: d.probe.clockStatus === 'drift'
                            ? 'var(--danger)'
                            : d.probe.clockStatus === 'ok' ? 'var(--success)' : 'var(--text-muted)',
                        }}>
                          <Clock size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                          {d.probe.clockStatus === 'ok'
                            ? `${t('sync.clock_ok')} (${skewLabel(d.probe.clockSkewSeconds)})`
                            : d.probe.clockStatus === 'drift'
                              ? `${t('sync.clock_drift')}: ${skewLabel(d.probe.clockSkewSeconds)}`
                              : t('sync.clock_unknown')}
                        </span>
                        {d.probe.clockStatus === 'unknown' && d.probe.clockError && (
                          <span style={{ fontSize: 10, wordBreak: 'break-word' }}>{d.probe.clockError}</span>
                        )}
                      </>}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => onSyncNow([d.deviceKey])}
                  disabled={syncingKey === d.deviceKey}
                  style={{ flex: 1 }}
                >
                  <RefreshCw size={13} style={{ marginRight: 6, animation: syncingKey === d.deviceKey ? 'spin 1s linear infinite' : 'none' }} />
                  {syncingKey === d.deviceKey ? t('sync.syncing') : t('sync.sync_now')}
                </button>
                {onClockSync && (
                  <button
                    className="btn btn-outline btn-sm"
                    onClick={() => onClockSync(d.deviceKey)}
                    disabled={clockBusyKey === d.deviceKey || online === false}
                    title={t('sync.clock_set')}
                    aria-label={`${t('sync.clock_set')} ${d.label}`}
                  >
                    <Clock size={13} style={{ animation: clockBusyKey === d.deviceKey ? 'spin 1s linear infinite' : 'none' }} />
                  </button>
                )}
                {onOpenDetail && (
                  <button
                    className="btn btn-outline btn-sm"
                    onClick={() => onOpenDetail(detailDeviceKey === d.deviceKey ? null : d.deviceKey)}
                    aria-expanded={detailDeviceKey === d.deviceKey}
                    title={t('sync.detail_title')}
                  >
                    <Activity size={13} />
                  </button>
                )}
              </div>

              {onOpenDetail && detailDeviceKey === d.deviceKey && renderDetail?.(d)}
            </div>
          );
        })}
      </div>
    </>
  );
}
