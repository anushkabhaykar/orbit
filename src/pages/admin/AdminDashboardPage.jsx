import React, { useCallback, useEffect, useState } from 'react';
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Bar, Line } from 'react-chartjs-2';
import { RefreshCw } from 'lucide-react';
import { fetchAdminOverview } from '../../services/apiClient.js';
import { formatDateTime } from '../../utils/formatters.js';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import SkeletonLoader from '../../components/ui/SkeletonLoader.jsx';
import ValidationBanner from '../../components/ui/ValidationBanner.jsx';
import styles from './AdminPages.module.css';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Filler,
  Tooltip,
  Legend
);

const CHART_OPTIONS = {
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  plugins: {
    legend: { display: false },
  },
  scales: {
    x: {
      grid: { display: false },
      ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 7, font: { size: 11 } },
    },
    y: {
      beginAtZero: true,
      ticks: { precision: 0, font: { size: 11 } },
    },
  },
};

export default function AdminDashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminOverview();
      setData(res);
    } catch (err) {
      setError(err?.message || 'Failed to load admin overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return <SkeletonLoader variant="cards" count={4} />;
  }

  if (error) {
    return (
      <ValidationBanner
        tone="error"
        title="Unable to load overview"
        message={error}
        actionLabel="Retry"
        onAction={load}
      />
    );
  }

  const stats = data?.stats || {};
  const sys = data?.systemStatus || {};
  const userSeries = data?.charts?.userRegistrations || [];
  const briefSeries = data?.charts?.briefCreations || [];

  const regChartData = {
    labels: userSeries.map((d) => d.day.slice(5)),
    datasets: [
      {
        label: 'New Users',
        data: userSeries.map((d) => d.count),
        borderColor: '#2558ff',
        backgroundColor: 'rgba(37, 88, 255, 0.14)',
        fill: true,
        tension: 0.3,
      },
    ],
  };

  const briefChartData = {
    labels: briefSeries.map((d) => d.day.slice(5)),
    datasets: [
      {
        label: 'Briefs Created',
        data: briefSeries.map((d) => d.count),
        backgroundColor: '#10b981',
        borderRadius: 6,
      },
    ],
  };

  const kpis = [
    { label: 'Total Users', value: stats.totalUsers ?? 0, sub: `${stats.activeAdmins ?? 0} active admin(s)` },
    { label: 'Active Users', value: stats.activeUsers ?? 0, sub: 'Enabled accounts' },
    { label: 'Suspended Users', value: stats.suspendedUsers ?? 0, sub: 'Blocked from sign-in' },
    { label: 'Total Briefs', value: stats.totalBriefs ?? 0, sub: `${stats.briefsToday ?? 0} created today` },
    { label: 'Briefs Created Today', value: stats.briefsToday ?? 0, sub: 'Since midnight UTC/server day' },
    { label: 'Total AI Requests', value: stats.totalAiRequests ?? 0, sub: 'Logged /api/analyze runs' },
    { label: 'Successful AI Requests', value: stats.successfulAiRequests ?? 0, sub: 'Gemini or Rule Engine OK' },
    { label: 'Failed / Fallback AI', value: stats.failedAiRequests ?? 0, sub: 'Errors or Gemini fallbacks' },
  ];

  return (
    <div className={styles.stack}>
      <div className={styles.headerRow}>
        <p className={styles.subtitle}>
          Live PostgreSQL telemetry across users, briefs, AI requests, and audit events.
        </p>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={load}>
          Refresh
        </Button>
      </div>

      {/* System Status Summary */}
      <div className={styles.card}>
        <div className={styles.cardHeader} style={{ marginBottom: 10 }}>
          <h2 className={styles.cardTitle}>System Status Summary</h2>
          <Badge tone={sys.postgres === 'connected' && sys.python === 'connected' ? 'confirmed' : 'unclear'} mono dot>
            {sys.maintenanceMode ? 'MAINTENANCE MODE' : 'OPERATIONAL'}
          </Badge>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Badge tone={sys.postgres === 'connected' ? 'confirmed' : 'missing'} mono>
            PostgreSQL: {sys.postgres || 'unknown'}
          </Badge>
          <Badge tone="confirmed" mono>
            Node API: {sys.node || 'connected'}
          </Badge>
          <Badge tone={sys.python === 'connected' ? 'confirmed' : 'missing'} mono>
            Python Engine: {sys.python || 'unknown'}
          </Badge>
          <Badge tone={sys.geminiConfigured ? 'confirmed' : 'orbit'} mono>
            AI Mode: {sys.geminiConfigured ? 'GEMINI LIVE' : 'RULE ENGINE'}
          </Badge>
        </div>
      </div>

      {/* KPI Cards */}
      <div className={styles.kpiGrid}>
        {kpis.map((item) => (
          <div key={item.label} className={styles.card}>
            <div className={styles.kpiLabel}>{item.label}</div>
            <div className={styles.kpiValue}>{item.value}</div>
            <div className={styles.kpiSub}>{item.sub}</div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className={styles.twoCol}>
        <section className={styles.card} aria-label="User registration chart">
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>User Registrations (14 Days)</h2>
          </div>
          <div className={styles.chartBox}>
            <Line data={regChartData} options={CHART_OPTIONS} />
          </div>
        </section>

        <section className={styles.card} aria-label="Brief creation chart">
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>Brief Creations (14 Days)</h2>
          </div>
          <div className={styles.chartBox}>
            <Bar data={briefChartData} options={CHART_OPTIONS} />
          </div>
        </section>
      </div>

      {/* Recent Activity & Recent Briefs */}
      <div className={styles.twoCol}>
        <section className={styles.tableWrap} aria-label="Recent activity">
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-default)' }}>
            <h2 className={styles.cardTitle}>Recent Activity</h2>
          </div>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Action</th>
                <th>Actor</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {(data?.recentActivity || []).length === 0 ? (
                <tr>
                  <td colSpan={3} style={{ color: 'var(--text-muted)' }}>
                    No activity recorded yet.
                  </td>
                </tr>
              ) : (
                data.recentActivity.map((log) => (
                  <tr key={log.id}>
                    <td>
                      <Badge tone="orbit" mono>{log.action}</Badge>
                    </td>
                    <td>{log.actorEmail || log.actorName}</td>
                    <td className={styles.monoCode}>{formatDateTime(log.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>

        <section className={styles.tableWrap} aria-label="Recent briefs">
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-default)' }}>
            <h2 className={styles.cardTitle}>Recent Briefs</h2>
          </div>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Title</th>
                <th>Owner</th>
                <th>Score</th>
              </tr>
            </thead>
            <tbody>
              {(data?.recentBriefs || []).length === 0 ? (
                <tr>
                  <td colSpan={3} style={{ color: 'var(--text-muted)' }}>
                    No briefs created yet.
                  </td>
                </tr>
              ) : (
                data.recentBriefs.map((b) => (
                  <tr key={b.id}>
                    <td style={{ fontWeight: 500 }}>{b.title}</td>
                    <td>{b.ownerEmail}</td>
                    <td>
                      <Badge
                        tone={b.clarityScore >= 75 ? 'confirmed' : b.clarityScore >= 45 ? 'unclear' : 'missing'}
                        mono
                      >
                        {b.clarityScore}%
                      </Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
