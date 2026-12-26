import React, { useCallback, useEffect, useState } from 'react';
import { Cpu, Database, RefreshCw, Server, Sparkles } from 'lucide-react';
import { fetchAdminSystemHealth } from '../../services/apiClient.js';
import { formatDateTime } from '../../utils/formatters.js';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import SkeletonLoader from '../../components/ui/SkeletonLoader.jsx';
import ValidationBanner from '../../components/ui/ValidationBanner.jsx';
import styles from './AdminPages.module.css';

export default function AdminSystemHealthPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminSystemHealth();
      setData(res);
    } catch (err) {
      setError(err?.message || 'Failed to check system health.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <SkeletonLoader variant="cards" count={4} />;
  if (error) {
    return (
      <ValidationBanner
        tone="error"
        title="Health check failed"
        message={error}
        actionLabel="Retry"
        onAction={load}
      />
    );
  }

  const svc = data?.services || {};

  return (
    <div className={styles.stack}>
      <div className={styles.headerRow}>
        <div>
          <p className={styles.subtitle}>
            Last checked: {data?.checkedAt ? formatDateTime(data.checkedAt) : 'Unknown'}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Badge tone={data?.overallStatus === 'healthy' ? 'confirmed' : 'unclear'} mono dot>
            {(data?.overallStatus || 'unknown').toUpperCase()}
          </Badge>
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={load}>
            Check Now
          </Button>
        </div>
      </div>

      <div className={styles.twoCol}>
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Database size={18} style={{ color: 'var(--orbit-500)' }} />
              <h2 className={styles.cardTitle}>PostgreSQL Database</h2>
            </div>
            <Badge tone={svc.postgres?.ok ? 'confirmed' : 'missing'} mono dot>
              {(svc.postgres?.status || 'unavailable').toUpperCase()}
            </Badge>
          </div>
          <p className={styles.kpiSub}>
            Query Latency: <span className={styles.monoCode}>{svc.postgres?.latencyMs ?? '—'} ms</span>
          </p>
          <p className={styles.kpiSub}>
            Least-privilege role connection pool with parameterized SQL queries.
          </p>
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Server size={18} style={{ color: 'var(--orbit-500)' }} />
              <h2 className={styles.cardTitle}>Node.js Express Gateway</h2>
            </div>
            <Badge tone={svc.node?.ok ? 'confirmed' : 'missing'} mono dot>
              {(svc.node?.status || 'connected').toUpperCase()}
            </Badge>
          </div>
          <p className={styles.kpiSub}>
            Runtime: <span className={styles.monoCode}>{svc.node?.nodeVersion || 'Node.js'}</span> · Uptime:{' '}
            <span className={styles.monoCode}>{svc.node?.uptimeSeconds ?? 0}s</span>
          </p>
          <p className={styles.kpiSub}>
            Helmet, CORS allowlist, CSRF origin guard, and session RBAC active.
          </p>
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Cpu size={18} style={{ color: 'var(--orbit-500)' }} />
              <h2 className={styles.cardTitle}>Python FastAPI Engine</h2>
            </div>
            <Badge tone={svc.python?.ok ? 'confirmed' : 'missing'} mono dot>
              {(svc.python?.status || 'unavailable').toUpperCase()}
            </Badge>
          </div>
          <p className={styles.kpiSub}>
            Health Latency: <span className={styles.monoCode}>{svc.python?.latencyMs ?? '—'} ms</span>
          </p>
          <p className={styles.kpiSub}>
            Internal-only NLP analysis & verbatim quote verification service.
          </p>
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={18} style={{ color: 'var(--orbit-500)' }} />
              <h2 className={styles.cardTitle}>Gemini AI Integration</h2>
            </div>
            <Badge tone={svc.gemini?.configured ? 'confirmed' : 'orbit'} mono dot>
              {svc.gemini?.configured ? 'CONFIGURED' : 'RULE ENGINE FALLBACK'}
            </Badge>
          </div>
          <p className={styles.kpiSub}>
            Active Mode: <span className={styles.monoCode}>{svc.gemini?.mode || 'rule-based'}</span>
          </p>
          <p className={styles.kpiSub}>
            Configured Model: <span className={styles.monoCode}>{svc.gemini?.model || 'Unavailable'}</span>
          </p>
        </section>
      </div>
    </div>
  );
}
