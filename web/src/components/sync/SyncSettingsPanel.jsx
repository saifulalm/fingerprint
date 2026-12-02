// Pengaturan penjadwal sync: interval, overlap, jendela cadangan, batas halaman.
import { useState, useEffect } from 'react';
import { Save, Loader, Timer } from 'lucide-react';
import { useLang } from '../../context/LanguageContext.jsx';

export default function SyncSettingsPanel({ settings, saving, onSave }) {
  const { t } = useLang();
  const [form, setForm] = useState(settings);

  useEffect(() => { setForm(settings); }, [settings]);

  if (!form) return null;
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="card" style={{ padding: 18 }}>
      <h3 style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
        <Timer size={15} style={{ color: 'var(--primary-light)' }} />
        {t('sync.settings_title')}
      </h3>
      <p style={{ margin: '0 0 16px', fontSize: 12, color: 'var(--text-sub)' }}>{t('sync.settings_hint')}</p>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'rgba(255,255,255,.03)', marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 600 }}>{t('sync.auto_enabled')}</div>
          <div style={{ fontSize: 11, color: 'var(--text-sub)' }}>{t('sync.auto_enabled_hint')}</div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={form.enabled}
          aria-label={t('sync.auto_enabled')}
          onClick={() => set('enabled', !form.enabled)}
          style={{
            width: 44, height: 24, borderRadius: 'var(--radius-full)', border: 'none', cursor: 'pointer',
            background: form.enabled ? 'var(--primary)' : 'rgba(255,255,255,.15)', position: 'relative', transition: 'background .2s',
          }}
        >
          <span style={{
            position: 'absolute', top: 3, left: form.enabled ? 23 : 3, width: 18, height: 18,
            borderRadius: '50%', background: '#fff', transition: 'left .2s',
          }} />
        </button>
      </div>

      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))' }}>
        <div>
          <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-sub)', textTransform: 'uppercase', display: 'block', marginBottom: 6 }}>
            {t('sync.interval')}
          </label>
          <input type="number" min={1} max={1440} className="form-control"
            value={form.intervalMinutes} onChange={(e) => set('intervalMinutes', e.target.value)} />
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{t('sync.interval_hint')}</div>
        </div>
        <div>
          <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-sub)', textTransform: 'uppercase', display: 'block', marginBottom: 6 }}>
            {t('sync.overlap')}
          </label>
          <input type="number" min={0} max={240} className="form-control"
            value={form.overlapMinutes} onChange={(e) => set('overlapMinutes', e.target.value)} />
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{t('sync.overlap_hint')}</div>
        </div>
        <div>
          <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-sub)', textTransform: 'uppercase', display: 'block', marginBottom: 6 }}>
            {t('sync.auto_max_days')}
          </label>
          <input type="number" min={1} max={90} className="form-control"
            value={form.autoMaxDays} onChange={(e) => set('autoMaxDays', e.target.value)} />
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{t('sync.auto_max_days_hint')}</div>
        </div>
        <div>
          <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-sub)', textTransform: 'uppercase', display: 'block', marginBottom: 6 }}>
            {t('sync.page_limit')}
          </label>
          <input type="number" min={10} max={5000} className="form-control"
            value={form.pageLimit} onChange={(e) => set('pageLimit', e.target.value)} />
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{t('sync.page_limit_hint')}</div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
        <button className="btn btn-primary btn-sm" disabled={saving} onClick={() => onSave(form)}>
          {saving ? <Loader size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Save size={14} />}
          <span style={{ marginLeft: 6 }}>{saving ? t('sync.saving') : t('sync.save_settings')}</span>
        </button>
      </div>
    </div>
  );
}
