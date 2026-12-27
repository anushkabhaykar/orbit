import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { Eye, RefreshCw, Trash2 } from 'lucide-react';
import {
  deleteAdminBrief,
  fetchAdminBriefDetail,
  fetchAdminBriefs,
} from '../../services/apiClient.js';
import { CHANNELS } from '../../data/constants.js';
import { formatDateTime } from '../../utils/formatters.js';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import Modal from '../../components/ui/Modal.jsx';
import SkeletonLoader from '../../components/ui/SkeletonLoader.jsx';
import ValidationBanner from '../../components/ui/ValidationBanner.jsx';
import styles from './AdminPages.module.css';

export default function AdminBriefsPage() {
  const [search, setSearch] = useState('');
  const [channel, setChannel] = useState('');
  const [engineMode, setEngineMode] = useState('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState({ items: [], pagination: { page: 1, total: 0, totalPages: 1 } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [detailModal, setDetailModal] = useState({ open: false, loading: false, brief: null });
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminBriefs({
        search,
        channel,
        engineMode,
        page,
        limit: 15,
      });
      setData(res);
    } catch (err) {
      setError(err?.message || 'Failed to load briefs.');
    } finally {
      setLoading(false);
    }
  }, [search, channel, engineMode, page]);

  useEffect(() => {
    load();
  }, [load]);

  const openBrief = async (id) => {
    setDetailModal({ open: true, loading: true, brief: null });
    try {
      const res = await fetchAdminBriefDetail(id);
      setDetailModal({ open: true, loading: false, brief: res.brief });
    } catch (err) {
      toast.error(err?.message || 'Unable to load brief details.');
      setDetailModal({ open: false, loading: false, brief: null });
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setSubmitting(true);
    try {
      await deleteAdminBrief(confirmDelete.id);
      toast.success(`Deleted brief "${confirmDelete.title}".`);
      setConfirmDelete(null);
      await load();
    } catch (err) {
      toast.error(err?.message || 'Failed to delete brief.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.stack}>
      <div className={styles.headerRow}>
        <p className={styles.subtitle}>
          Inspect and moderate project briefs across all registered ORBIT users.
        </p>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={load}>
          Refresh
        </Button>
      </div>

      <div className={styles.filterBar}>
        <input
          type="search"
          className={`${styles.input} ${styles.inputGrow}`}
          placeholder="Search by brief title, owner name, or email..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          className={styles.select}
          aria-label="Filter by channel"
          value={channel}
          onChange={(e) => {
            setChannel(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Channels</option>
          {CHANNELS.map((ch) => (
            <option key={ch} value={ch}>
              {ch}
            </option>
          ))}
        </select>
        <select
          className={styles.select}
          aria-label="Filter by engine"
          value={engineMode}
          onChange={(e) => {
            setEngineMode(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Engines</option>
          <option value="gemini">Gemini</option>
          <option value="rule-based">Rule Engine</option>
        </select>
      </div>

      {error && (
        <ValidationBanner
          tone="error"
          title="Error loading briefs"
          message={error}
          actionLabel="Retry"
          onAction={load}
        />
      )}

      {loading ? (
        <SkeletonLoader variant="cards" count={3} />
      ) : data.items.length === 0 ? (
        <EmptyState
          title="No briefs found"
          description="Adjust your search or channel filters."
        />
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Title</th>
                <th>Owner</th>
                <th>Channel</th>
                <th>Engine</th>
                <th>Clarity</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((b) => (
                <tr key={b.id}>
                  <td style={{ fontWeight: 600 }}>{b.title}</td>
                  <td>
                    <div>{b.ownerName}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{b.ownerEmail}</div>
                  </td>
                  <td>
                    <Badge tone="neutral" mono>{b.channel}</Badge>
                  </td>
                  <td>
                    <Badge tone={b.engineMode === 'gemini' ? 'confirmed' : 'orbit'} mono>
                      {b.engineMode}
                    </Badge>
                  </td>
                  <td>
                    <Badge
                      tone={
                        b.clarityScore >= 75
                          ? 'confirmed'
                          : b.clarityScore >= 45
                          ? 'unclear'
                          : 'missing'
                      }
                      mono
                    >
                      {b.clarityScore}%
                    </Badge>
                  </td>
                  <td className={styles.monoCode}>{formatDateTime(b.createdAt)}</td>
                  <td>
                    <div className={styles.rowActions}>
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={Eye}
                        onClick={() => openBrief(b.id)}
                      >
                        Inspect
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        icon={Trash2}
                        onClick={() => setConfirmDelete(b)}
                      >
                        Delete
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className={styles.pagination}>
            <span>
              Showing {data.items.length} of {data.pagination.total} brief(s)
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

      {/* Full Brief Detail Modal */}
      <Modal
        open={detailModal.open}
        onClose={() => setDetailModal({ open: false, loading: false, brief: null })}
        title={detailModal.brief?.title || 'Brief Details'}
        subtitle={
          detailModal.brief?.owner
            ? `Owner: ${detailModal.brief.owner.name} (${detailModal.brief.owner.email})`
            : ''
        }
        size="lg"
      >
        {detailModal.loading ? (
          <SkeletonLoader variant="cards" count={3} />
        ) : detailModal.brief ? (
          <div className={styles.stack}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Badge tone="neutral" mono>{detailModal.brief.channel}</Badge>
              <Badge tone="orbit" mono>{detailModal.brief.engineMode}</Badge>
              <Badge tone="confirmed" mono>Clarity: {detailModal.brief.clarityScore}%</Badge>
            </div>

            {detailModal.brief.summary && (
              <div>
                <h3 style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Summary</h3>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{detailModal.brief.summary}</p>
              </div>
            )}

            <div>
              <h3 style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>10 Dimensions</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
                {(detailModal.brief.dimensions || []).map((d) => (
                  <div
                    key={d.id}
                    style={{
                      padding: 10,
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-default)',
                      background: 'var(--bg-surface-subtle)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, marginBottom: 4 }}>
                      <strong style={{ fontSize: 12.5 }}>{d.name}</strong>
                      <Badge
                        tone={d.status === 'confirmed' ? 'confirmed' : d.status === 'unclear' ? 'unclear' : 'missing'}
                        mono
                      >
                        {d.status}
                      </Badge>
                    </div>
                    <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{d.extractedValue}</p>
                  </div>
                ))}
              </div>
            </div>

            {detailModal.brief.rawText && (
              <div>
                <h3 style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Original Request</h3>
                <pre
                  style={{
                    whiteSpace: 'pre-wrap',
                    fontSize: 12,
                    padding: 12,
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-inset)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  {detailModal.brief.rawText}
                </pre>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(confirmDelete)}
        onClose={() => !submitting && setConfirmDelete(null)}
        title="Delete Brief"
        subtitle={confirmDelete?.ownerEmail}
        size="sm"
      >
        {confirmDelete && (
          <div>
            <p style={{ fontSize: 13.5, lineHeight: 1.55 }}>
              Delete <strong>{confirmDelete.title}</strong> and all linked dimensions, deliverables, and questions?
            </p>
            <div className={styles.confirmFooter}>
              <Button
                variant="secondary"
                size="sm"
                disabled={submitting}
                onClick={() => setConfirmDelete(null)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={submitting}
                onClick={handleDelete}
              >
                Delete Brief
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
