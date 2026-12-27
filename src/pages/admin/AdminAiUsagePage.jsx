import React, { useCallback, useEffect, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
} from 'chart.js';
import { RefreshCw } from 'lucide-react';
import { fetchAdminAiUsage } from '../../services/apiClient.js';
import { formatDateTime } from '../../utils/formatters.js';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import SkeletonLoader from '../../components/ui/SkeletonLoader.jsx';
import ValidationBanner from '../../components/ui/ValidationBanner.jsx';
import styles from './AdminPages.module.css';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

export default function AdminAiUsagePage() {
  const [days, setDays] = useState('14');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminAiUsage({ days });
      setData(res);
    } catch (err) {
      setError(err?.message || 'Failed to load AI usage metrics.');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <SkeletonLoader variant="cards" count={4} />;
  if (error) {
    return (
      <ValidationBanner
        tone="error"
        title="Unable to load AI usage"
        message={error}
        actionLabel="Retry"
        onAction={load}
      />
    );
  }

  const s = data?.summary || {};
  const trend = data?.trend || [];

  const trendData = {
    labels: trend.map((d) => d.day.slice(5)),
    datasets: [
      {
        label: 'Successful',
        data: trend.map((d) => d.success),
        backgroundColor: '#10b981',
        borderRadius: 4,
      },
      {
        label: 'Failed / Fallback',
        data: trend.map((d) => d.failed),
        backgroundColor: '#f43f5e',
        borderRadius: 4,
      },
    ],
  };

  const trendOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    scales: {
      x: { stacked: true, grid: { display: false } },
      y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } },
    },
  };

  return (
    <div className={styles.stack}>
      <div className={styles.headerRow}>
        <p className={styles.subtitle}>
          Real AI and Rule Engine execution telemetry recorded by the backend. Unavailable token counts are never estimated.
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <select
            className={styles.select}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            aria-label="Trend window"
          >
            <option value="7">Last 7 days</option>
            <option value="14">Last 14 days</option>
            <option value="30">Last 30 days</option>
          </select>
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={load}>
            Refresh
          </Button>
        </div>
      </div>

      <div className={styles.kpiGrid}>
        <div className={styles.card}>
          <div className={styles.kpiLabel}>Total AI Requests</div>
          <div className={styles.kpiValue}>{s.totalRequests ?? 0}</div>
          <div className={styles.kpiSub}>Recorded /api/analyze requests</div>
        </div>
        <div className={styles.card}>
          <div className={styles.kpiLabel}>Successful Requests</div>
          <div className={styles.kpiValue} style={{ color: 'var(--confirmed-accent)' }}>
            {s.successCount ?? 0}
          </div>
          <div className={styles.kpiSub}>Completed without errors</div>
        </div>
        <div className={styles.card}>
          <div className={styles.kpiLabel}>Failed / Fallback</div>
          <div className={styles.kpiValue} style={{ color: 'var(--missing-accent)' }}>
            {(s.failedCount ?? 0) + (s.fallbackCount ?? 0)}
          </div>
          <div className={styles.kpiSub}>
            {s.failedCount ?? 0} failed · {s.fallbackCount ?? 0} fallback
          </div>
        </div>
        <div className={styles.card}>
          <div className={styles.kpiLabel}>Reported Tokens</div>
          <div className={styles.kpiValue}>
            {s.totalTokensReported !== null && s.totalTokensReported !== undefined
              ? s.totalTokensReported.toLocaleString()
              : 'Unavailable'}
          </div>
          <div className={styles.kpiSub}>
            {s.tokenReportedCount > 0
              ? `Across ${s.tokenReportedCount} Gemini response(s)`
              : 'No provider token telemetry recorded yet'}
          </div>
        </div>
      </div>

      <section className={styles.card} aria-label="AI usage trend chart">
        <div className={styles.cardHeader}>
          <h2 className={styles.cardTitle}>Request Trend ({days} Days)</h2>
        </div>
        <div className={styles.chartBox}>
          <Bar data={trendData} options={trendOptions} />
        </div>
      </section>

      <section className={styles.tableWrap} aria-label="Requests by provider and model">
        <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-default)' }}>
          <h2 className={styles.cardTitle}>Requests by Provider / Model</h2>
        </div>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Provider</th>
              <th>Model</th>
              <th>Total</th>
              <th>Success</th>
              <th>Errors / Fallbacks</th>
              <th>Reported Tokens</th>
            </tr>
          </thead>
          <tbody>
            {(data?.byProviderModel || []).length === 0 ? (
              <tr>
                <td colSpan={6} style={{ color: 'var(--text-muted)' }}>
                  No AI requests logged yet.
                </td>
              </tr>
            ) : (
              data.byProviderModel.map((row, idx) => (
                <tr key={`${row.provider}-${row.model}-${idx}`}>
                  <td>
                    <Badge tone={row.provider === 'gemini' ? 'confirmed' : 'orbit'} mono>
                      {row.provider}
                    </Badge>
                  </td>
                  <td className={styles.monoCode}>{row.model}</td>
                  <td>{row.total}</td>
                  <td>{row.successCount}</td>
                  <td>{row.errorCount}</td>
                  <td className={styles.monoCode}>
                    {row.totalTokensReported !== null
                      ? row.totalTokensReported.toLocaleString()
                      : 'Unavailable'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className={styles.tableWrap} aria-label="Recent AI errors and fallbacks">
        <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-default)' }}>
          <h2 className={styles.cardTitle}>Recent AI Errors & Fallbacks</h2>
        </div>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Status</th>
              <th>Provider / Model</th>
              <th>User</th>
              <th>Error</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {(data?.recentEvents || []).length === 0 ? (
              <tr>
                <td colSpan={5} style={{ color: 'var(--text-muted)' }}>
                  No recent AI failures or fallbacks recorded.
                </td>
              </tr>
            ) : (
              data.recentEvents.map((ev) => (
                <tr key={ev.id}>
                  <td>
                    <Badge tone={ev.requestStatus === 'failed' ? 'missing' : 'unclear'} mono>
                      {ev.requestStatus.toUpperCase()}
                    </Badge>
                  </td>
                  <td className={styles.monoCode}>
                    {ev.provider} / {ev.model}
                  </td>
                  <td>{ev.userEmail || ev.userName}</td>
                  <td style={{ maxWidth: 360, fontSize: 12.5 }}>
                    {ev.errorMessage || 'Unavailable'}
                  </td>
                  <td className={styles.monoCode}>{formatDateTime(ev.createdAt)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
