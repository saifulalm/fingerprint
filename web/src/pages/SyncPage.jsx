// Halaman Sinkronisasi — status perangkat, backfill rentang, riwayat, pengaturan.
import { useState, useEffect, useCallback } from 'react';
import { RefreshCw, AlertCircle } from 'lucide-react';
import api from '../services/api.js';
import { useLang } from '../context/LanguageContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import SyncDeviceCards from '../components/sync/SyncDeviceCards.jsx';
import BackfillPanel from '../components/sync/BackfillPanel.jsx';
import SyncHistoryTable from '../components/sync/SyncHistoryTable.jsx';
import SyncSettingsPanel from '../components/sync/SyncSettingsPanel.jsx';
import DeviceDetailPanel from '../components/sync/DeviceDetailPanel.jsx';

const TABS = ['overview', 'backfill', 'history', 'settings'];

/** Tanggal kalender WIB (YYYY-MM-DD) — tidak mengikuti zona waktu browser. */
function wibDate(daysAgo = 0) {
  return new Date(Date.now() - daysAgo * 86_400_000)
    .toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
}

function fmtWib(ts) {
  if (!ts) return '—';
  return `${new Date(ts).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta', dateStyle: 'short', timeStyle: 'short',
  })} WIB`;
}

export default function SyncPage() {
  const { t } = useLang();
  const toast = useToast();
  const [tab, setTab] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [probes, setProbes] = useState({});
  const [probing, setProbing] = useState(false);
  const [syncingKey, setSyncingKey] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [runResult, setRunResult] = useState(null);
  const [runError, setRunError] = useState('');
  const [running, setRunning] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [clockBusyKey, setClockBusyKey] = useState(null);
  const [detailDeviceKey, setDetailDeviceKey] = useState(null);

  const loadOverview = useCallback(async () => {
    try {
      const { data } = await api.get('/sync/overview');
      setOverview(data);
      setError('');
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const { data } = await api.get('/sync/history', { params: { limit: 50 } });
      setHistory(data.jobs || []);
    } catch (err) {
      toast(err.response?.data?.error || err.message, 'error');
    } finally {
      setHistoryLoading(false);
    }
  }, [toast]);

  useEffect(() => { loadOverview(); }, [loadOverview]);
  useEffect(() => { if (tab === 'history') loadHistory(); }, [tab, loadHistory]);

  const devices = (overview?.devices || []).map((d) => ({ ...d, probe: probes[d.deviceKey] }));

  const handleProbe = async () => {
    setProbing(true);
    try {
      const { data } = await api.post('/sync/probe');
      const map = {};
      for (const d of data.devices || []) map[d.deviceKey] = d;
      setProbes(map);
      toast(t('sync.probe_done'), 'success');
    } catch (err) {
      toast(err.response?.data?.error || err.message, 'error');
    } finally {
      setProbing(false);
    }
  };

  const handleClockSync = async (key) => {
    setClockBusyKey(key);
    try {
      const { data } = await api.post(`/sync/devices/${key}/clock`);
      if (data.ok) {
        toast(t('sync.clock_synced'), 'success');
      } else {
        toast(data.error || t('sync.clock_sync_failed'), 'error');
      }
      // Probe ulang supaya kartu menampilkan jam yang BARU tersimpan.
      await handleProbe();
    } catch (err) {
      toast(err.response?.data?.error || err.message, 'error');
    } finally {
      setClockBusyKey(null);
    }
  };

  const runSync = async (payload, key = null) => {
    setRunning(true);
    setSyncingKey(key);
    setRunError('');
    setRunResult(null);
    try {
      const { data } = await api.post('/sync/run', payload);
      setRunResult(data);
      toast(`+${data.synced} ${t('sync.records')}`, data.errors?.length ? 'warning' : 'success');
      await loadOverview();
      if (tab === 'history') await loadHistory();
      return data;
    } catch (err) {
      const msg = err.response?.data?.error || err.message;
      setRunError(msg);
      toast(msg, 'error');
      return null;
    } finally {
      setRunning(false);
      setSyncingKey(null);
    }
  };

  const handleSyncNow = (onlyDevices) => {
    const today = wibDate(0);
    const from = wibDate(13);
    return runSync({ startDate: from, endDate: today, devices: onlyDevices, kind: 'manual' }, onlyDevices?.[0]);
  };

  const handleSaveSettings = async (form) => {
    setSavingSettings(true);
    try {
      await api.put('/sync/settings', form);
      toast(t('sync.settings_saved'), 'success');
      await loadOverview();
    } catch (err) {
      toast(err.response?.data?.error || err.message, 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const scheduler = overview?.scheduler;

  return (
    <div style={{ maxWidth: 1180, margin: '0 auto', padding: '4px 0 24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '-.4px' }}>{t('sync.title')}</h1>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-sub)' }}>{t('sync.subtitle')}</p>
          {overview?.serverTimeWib && (
            <p style={{ margin: '3px 0 0', fontSize: 11.5, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
              {t('sync.server_clock')}: {overview.serverTimeWib} WIB · {overview.timezone}
            </p>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{
            fontSize: 11, fontWeight: 700, padding: '5px 10px', borderRadius: 'var(--radius-full)',
            background: overview?.settings?.enabled ? 'rgba(16,185,129,.14)' : 'rgba(255,255,255,.06)',
            color: overview?.settings?.enabled ? 'var(--success)' : 'var(--text-muted)',
          }}>
            {overview?.settings?.enabled
              ? t('sync.auto_on').replace('{m}', overview?.settings?.intervalMinutes ?? '—')
              : t('sync.auto_off')}
          </span>
          <button className="btn btn-outline btn-sm" onClick={loadOverview} disabled={loading}>
            <RefreshCw size={13} style={{ marginRight: 6, animation: loading ? 'spin 1s linear infinite' : 'none' }} />
            {t('sync.refresh')}
          </button>
        </div>
      </div>

      <div role="tablist" style={{ display: 'flex', gap: 6, marginBottom: 16, borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
        {TABS.map((key) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            style={{
              background: 'none', border: 'none', cursor: 'pointer', padding: '10px 14px',
              fontSize: 12.5, fontWeight: 700,
              color: tab === key ? 'var(--primary-light)' : 'var(--text-sub)',
              borderBottom: tab === key ? '2px solid var(--primary-light)' : '2px solid transparent',
              marginBottom: -1,
            }}
          >
            {t(`sync.tab_${key}`)}
          </button>
        ))}
      </div>

      {loading && !overview && (
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))' }}>
          {[0, 1].map((i) => (
            <div key={i} className="card" style={{ padding: 20, height: 190 }}>
              <div style={{ height: 14, width: '55%', borderRadius: 'var(--radius-xs)', background: 'rgba(255,255,255,.07)', marginBottom: 12 }} />
              <div style={{ height: 10, width: '85%', borderRadius: 'var(--radius-xs)', background: 'rgba(255,255,255,.05)', marginBottom: 8 }} />
              <div style={{ height: 10, width: '70%', borderRadius: 'var(--radius-xs)', background: 'rgba(255,255,255,.05)' }} />
            </div>
          ))}
        </div>
      )}

      {error && !overview && (
        <div className="card" style={{ padding: 22, borderColor: 'rgba(239,68,68,.35)' }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', color: 'var(--danger)', fontSize: 13, fontWeight: 600 }}>
            <AlertCircle size={16} />
            {t('sync.load_error')}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-sub)', marginTop: 6 }}>{error}</div>
          <button className="btn btn-outline btn-sm" style={{ marginTop: 12 }} onClick={loadOverview}>{t('sync.retry')}</button>
        </div>
      )}

      {overview && (
        <>
          {tab === 'overview' && (
            <>
              <SyncDeviceCards
                devices={devices}
                probing={probing}
                onProbe={handleProbe}
                onSyncNow={handleSyncNow}
                syncingKey={syncingKey}
                onClockSync={handleClockSync}
                clockBusyKey={clockBusyKey}
                onOpenDetail={setDetailDeviceKey}
                detailDeviceKey={detailDeviceKey}
                renderDetail={(d) => (
                  <DeviceDetailPanel
                    key={d.deviceKey}
                    deviceKey={d.deviceKey}
                    label={d.label}
                    onClose={() => setDetailDeviceKey(null)}
                    onClockSync={handleClockSync}
                    clockBusy={clockBusyKey === d.deviceKey}
                  />
                )}
              />
              {overview.coverageGaps?.length > 0 && (
                <div className="card" style={{ marginTop: 14, padding: '12px 16px', borderColor: 'rgba(245,158,11,.3)' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--warning)', marginBottom: 6 }}>
                    {t('sync.gaps_title').replace('{n}', overview.coverageGaps.length)}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-sub)' }}>
                    {overview.coverageGaps.slice(0, 8).join(', ')}
                    {overview.coverageGaps.length > 8 ? ' …' : ''} — {t('sync.gaps_hint')}
                  </div>
                </div>
              )}
              {scheduler?.lastRun && (
                <div style={{ marginTop: 12, fontSize: 11.5, color: 'var(--text-muted)' }}>
                  {t('sync.last_auto')}: {new Date(scheduler.lastRun.at).toLocaleString('id-ID')}
                </div>
              )}
            </>
          )}

          {tab === 'backfill' && (
            <BackfillPanel
              devices={overview.devices || []}
              running={running}
              onRun={(payload) => runSync(payload)}
              result={runResult}
              error={runError}
            />
          )}

          {tab === 'history' && (
            <SyncHistoryTable jobs={history} loading={historyLoading} />
          )}

          {tab === 'settings' && (
            <SyncSettingsPanel
              settings={overview.settings}
              saving={savingSettings}
              onSave={handleSaveSettings}
            />
          )}
        </>
      )}
    </div>
  );
}
