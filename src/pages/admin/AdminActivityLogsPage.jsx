import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { fetchAdminActivityLogs } from '../../services/apiClient.js';
import { formatDateTime } from '../../utils/formatters.js';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import SkeletonLoader from '../../components/ui/SkeletonLoader.jsx';
import ValidationBanner from '../../components/ui/ValidationBanner.jsx';
import styles from './AdminPages.module.css';

export default function AdminActivityLogsPage() {
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState({
    items: [],
    availableActions: [],
    pagination: { page: 1, total: 0, totalPages: 1 },
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminActivityLogs({
        search,
        action,
        from,
        to,
        page,
        limit: 25,
      });
      setData(res);
    } catch (err) {
      setError(err?.message || 'Failed to load activity logs.');
    } finally {
      setLoading(false);
    }
  }, [search, action, from, to, page]);

  useEffect(() => {
    load();
  }, [load]);

  const getActionTone = (act) => {
    if (act.includes('deleted') || act.includes('suspended') || act.includes('failure') || act.includes('blocked')) {
      return 'missing';
    }
    if (act.includes('admin.') || act.includes('role')) {
      return 'unclear';
    }
    if (act.includes('register') || act.includes('created') || act.includes('reactivated')) {
      return 'confirmed';
    }
    return 'orbit';
  };

  return (
    <div className={styles.stack}>
      <div className={styles.headerRow}>
        <p className={styles.subtitle}>
          Immutable audit trail of authentication, brief lifecycle, AI failures, and administrator actions.
        </p>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={load}>
          Refresh
        </Button>
      </div>

      <div className={styles.filterBar}>
        <input
          type="search"
          className={`${styles.input} ${styles.inputGrow}`}
          placeholder="Search user email, action, or target ID..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          className={styles.select}
          aria-label="Filter by action type"
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Actions</option>
          {(data.availableActions || []).map((act) => (
            <option key={act} value={act}>
              {act}
            </option>
          ))}
        </select>
        <input
          type="date"
          className={styles.input}
          aria-label="From date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            setPage(1);
          }}
        />
        <input
          type="date"
          className={styles.input}
          aria-label="To date"
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            setPage(1);
          }}
        />
      </div>

      {error && (
        <ValidationBanner
          tone="error"
          title="Unable to load activity logs"
          message={error}
          actionLabel="Retry"
          onAction={load}
        />
      )}

      {loading ? (
        <SkeletonLoader variant="cards" count={3} />
      ) : data.items.length === 0 ? (
        <EmptyState
          title="No matching audit events"
          description="Try broadening your date or action filters."
        />
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Target</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((log) => (
                <tr key={log.id}>
                  <td className={styles.monoCode}>{formatDateTime(log.createdAt)}</td>
                  <td>
                    <div style={{ fontWeight: 500 }}>{log.actorName}</div>
                    {log.actorEmail && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {log.actorEmail}
                      </div>
                    )}
                  </td>
                  <td>
                    <Badge tone={getActionTone(log.action)} mono>
                      {log.action}
                    </Badge>
                  </td>
                  <td className={styles.monoCode}>
                    {log.targetType ? `${log.targetType}:${log.targetId}` : '—'}
                  </td>
                  <td className={styles.monoCode} style={{ maxWidth: 340, wordBreak: 'break-word' }}>
                    {log.details && Object.keys(log.details).length > 0
                      ? JSON.stringify(log.details)
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className={styles.pagination}>
            <span>
              Showing {data.items.length} of {data.pagination.total} log(s)
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= data.pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
