// Riwayat SyncJob: tabel, state kosong, dan pengambilan ulang.
import { History, Inbox } from 'lucide-react';
import { useLang } from '../../context/LanguageContext.jsx';

const statusColor = {
  success: 'var(--success)',
  partial: 'var(--warning)',
  failed: 'var(--danger)',
  running: 'var(--cyan)',
};

function fmt(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
}

function duration(ms) {
  if (!ms) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export default function SyncHistoryTable({ jobs, loading }) {
  const { t } = useLang();

  if (loading) {
    return (
      <div className="card" style={{ padding: 20 }}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} style={{
            height: 14, marginBottom: 12, borderRadius: 'var(--radius-xs)',
            background: 'linear-gradient(90deg, rgba(255,255,255,.04), rgba(255,255,255,.09), rgba(255,255,255,.04))',
            width: `${90 - i * 12}%`,
          }} />
        ))}
      </div>
    );
  }

  if (!jobs.length) {
    return (
      <div className="card" style={{ padding: 32, textAlign: 'center' }}>
        <Inbox size={28} style={{ color: 'var(--text-muted)', marginBottom: 10 }} />
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{t('sync.history_empty')}</div>
        <div style={{ fontSize: 12, color: 'var(--text-sub)' }}>{t('sync.history_empty_hint')}</div>
      </div>
    );
  }

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 720 }}>
          <thead>
            <tr style={{ background: 'rgba(255,255,255,.03)', color: 'var(--text-muted)', fontSize: 10, textTransform: 'uppercase', letterSpacing: '.5px' }}>
              <th style={{ textAlign: 'left', padding: '10px 14px' }}>{t('sync.time')}</th>
              <th style={{ textAlign: 'left', padding: '10px 14px' }}>{t('sync.device')}</th>
              <th style={{ textAlign: 'left', padding: '10px 14px' }}>{t('sync.kind')}</th>
              <th style={{ textAlign: 'left', padding: '10px 14px' }}>{t('sync.range')}</th>
              <th style={{ textAlign: 'right', padding: '10px 14px' }}>{t('sync.pulled')}</th>
              <th style={{ textAlign: 'right', padding: '10px 14px' }}>{t('sync.inserted')}</th>
              <th style={{ textAlign: 'right', padding: '10px 14px' }}>{t('sync.duration')}</th>
              <th style={{ textAlign: 'left', padding: '10px 14px' }}>{t('sync.result')}</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id} style={{ borderTop: '1px solid var(--border)' }}>
                <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>{fmt(j.createdAt)}</td>
                <td style={{ padding: '10px 14px' }}>{j.deviceLabel || j.deviceKey}</td>
                <td style={{ padding: '10px 14px', color: 'var(--text-sub)' }}>{t(`sync.kind_${j.kind}`)}</td>
                <td style={{ padding: '10px 14px', whiteSpace: 'nowrap', color: 'var(--text-sub)' }}>
                  {j.rangeStart ? `${String(j.rangeStart).slice(0, 10)} → ${String(j.rangeEnd).slice(0, 10)}` : '—'}
                </td>
                <td style={{ padding: '10px 14px', textAlign: 'right' }}>{j.pulled ?? '—'}</td>
                <td style={{ padding: '10px 14px', textAlign: 'right', color: 'var(--success)' }}>+{j.inserted}</td>
                <td style={{ padding: '10px 14px', textAlign: 'right', color: 'var(--text-sub)' }}>{duration(j.durationMs)}</td>
                <td style={{ padding: '10px 14px' }}>
                  <span style={{ color: statusColor[j.status] || 'var(--text)', fontWeight: 700 }}>
                    {t(`sync.status_${j.status}`)}
                  </span>
                  {j.truncated && (
                    <span style={{ marginLeft: 6, fontSize: 10, color: 'var(--warning)' }}>· {t('sync.truncated')}</span>
                  )}
                  {j.errorMsg && (
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2, maxWidth: 280 }} title={j.errorMsg}>
                      {j.errorMsg.length > 90 ? `${j.errorMsg.slice(0, 90)}…` : j.errorMsg}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ padding: '10px 14px', fontSize: 11, color: 'var(--text-muted)', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 6 }}>
        <History size={12} />
        {t('sync.history_hint')}
      </div>
    </div>
  );
}
