// Form backfill rentang tanggal + ringkasan hasil.
import { useState } from 'react';
import { Play, Loader, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useLang } from '../../context/LanguageContext.jsx';

function isoDaysAgo(days) {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

export default function BackfillPanel({ devices, running, onRun, result, error }) {
  const { t } = useLang();
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({ startDate: isoDaysAgo(14), endDate: today, devices: [] });

  const toggleDevice = (key) => {
    setForm((f) => ({
      ...f,
      devices: f.devices.includes(key) ? f.devices.filter((k) => k !== key) : [...f.devices, key],
    }));
  };

  const submit = (e) => {
    e.preventDefault();
    onRun({ ...form, devices: form.devices.length ? form.devices : null, kind: 'backfill' });
  };

  return (
    <div className="card" style={{ padding: 18 }}>
      <h3 style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 700 }}>{t('sync.backfill_title')}</h3>
      <p style={{ margin: '0 0 14px', fontSize: 12, color: 'var(--text-sub)' }}>{t('sync.backfill_hint')}</p>

      <form onSubmit={submit} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div>
          <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-sub)', textTransform: 'uppercase', display: 'block', marginBottom: 6 }}>
            {t('sync.start_date')}
          </label>
          <input type="date" className="form-control" value={form.startDate} max={form.endDate}
            onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} required />
        </div>
        <div>
          <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-sub)', textTransform: 'uppercase', display: 'block', marginBottom: 6 }}>
            {t('sync.end_date')}
          </label>
          <input type="date" className="form-control" value={form.endDate} min={form.startDate} max={today}
            onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} required />
        </div>
        <div>
          <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-sub)', textTransform: 'uppercase', display: 'block', marginBottom: 6 }}>
            {t('sync.devices')}
          </label>
          <div style={{ display: 'flex', gap: 10 }}>
            {devices.map((d) => (
              <label key={d.deviceKey} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-sub)' }}>
                <input type="checkbox" checked={form.devices.includes(d.deviceKey)} onChange={() => toggleDevice(d.deviceKey)} />
                {d.label}
              </label>
            ))}
          </div>
        </div>
        <button type="submit" className="btn btn-primary btn-sm" disabled={running}>
          {running ? <Loader size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Play size={14} />}
          <span style={{ marginLeft: 6 }}>{running ? t('sync.running') : t('sync.run')}</span>
        </button>
      </form>

      {devices.length === 0 && (
        <div style={{ marginTop: 14, fontSize: 12, color: 'var(--text-muted)' }}>{t('sync.no_devices')}</div>
      )}

      {error && (
        <div style={{ marginTop: 14, padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'rgba(239,68,68,.1)', color: 'var(--danger)', fontSize: 12 }}>
          {error}
        </div>
      )}

      {result && (
        <div style={{ marginTop: 16, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, fontSize: 13, fontWeight: 700 }}>
            <CheckCircle2 size={15} style={{ color: 'var(--success)' }} />
            {result.startDate} → {result.endDate}: +{result.synced} {t('sync.records')} · {result.skipped} {t('sync.skipped')}
          </div>
          {result.truncated && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'rgba(245,158,11,.12)', color: 'var(--warning)', fontSize: 12, marginBottom: 10 }}>
              <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              {t('sync.truncated_warning')}
            </div>
          )}
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ color: 'var(--text-muted)', textTransform: 'uppercase', fontSize: 10 }}>
                <th style={{ textAlign: 'left', padding: '6px 8px' }}>{t('sync.device')}</th>
                <th style={{ textAlign: 'right', padding: '6px 8px' }}>{t('sync.pulled')}</th>
                <th style={{ textAlign: 'right', padding: '6px 8px' }}>{t('sync.inserted')}</th>
                <th style={{ textAlign: 'right', padding: '6px 8px' }}>{t('sync.skipped')}</th>
                <th style={{ textAlign: 'left', padding: '6px 8px' }}>{t('sync.result')}</th>
              </tr>
            </thead>
            <tbody>
              {(result.devices || []).map((d) => (
                <tr key={d.deviceKey} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={{ padding: '6px 8px' }}>{d.deviceLabel}</td>
                  <td style={{ padding: '6px 8px', textAlign: 'right' }}>{d.pulled}</td>
                  <td style={{ padding: '6px 8px', textAlign: 'right', color: 'var(--success)' }}>+{d.inserted}</td>
                  <td style={{ padding: '6px 8px', textAlign: 'right' }}>{d.skipped}</td>
                  <td style={{ padding: '6px 8px', color: d.status === 'failed' ? 'var(--danger)' : 'var(--text-sub)' }}>
                    {t(`sync.status_${d.status}`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
