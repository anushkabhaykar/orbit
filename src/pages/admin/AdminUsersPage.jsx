import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { Eye, RefreshCw, Shield, Trash2, UserCheck, UserX } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext.jsx';
import {
  deleteAdminUser,
  fetchAdminUserDetail,
  fetchAdminUsers,
  updateAdminUser,
} from '../../services/apiClient.js';
import { formatDateTime } from '../../utils/formatters.js';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import Modal from '../../components/ui/Modal.jsx';
import SkeletonLoader from '../../components/ui/SkeletonLoader.jsx';
import ValidationBanner from '../../components/ui/ValidationBanner.jsx';
import styles from './AdminPages.module.css';

export default function AdminUsersPage() {
  const { adminUser: currentAdmin } = useWorkspace();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState({ items: [], pagination: { page: 1, total: 0, totalPages: 1 } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [detailModal, setDetailModal] = useState({ open: false, loading: false, data: null });
  const [confirmAction, setConfirmAction] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminUsers({
        search,
        role: roleFilter,
        status: statusFilter,
        page,
        limit: 15,
      });
      setData(res);
    } catch (err) {
      setError(err?.message || 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, statusFilter, page]);

  useEffect(() => {
    load();
  }, [load]);

  const openDetails = async (userId) => {
    setDetailModal({ open: true, loading: true, data: null });
    try {
      const detail = await fetchAdminUserDetail(userId);
      setDetailModal({ open: true, loading: false, data: detail });
    } catch (err) {
      toast.error(err?.message || 'Unable to load user details.');
      setDetailModal({ open: false, loading: false, data: null });
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    setSubmitting(true);
    try {
      if (confirmAction.type === 'delete') {
        await deleteAdminUser(confirmAction.user.id);
        toast.success(`Deleted user ${confirmAction.user.email}.`);
      } else if (confirmAction.type === 'toggleActive') {
        const nextActive = !confirmAction.user.isActive;
        await updateAdminUser(confirmAction.user.id, { isActive: nextActive });
        toast.success(
          nextActive
            ? `Reactivated ${confirmAction.user.email}.`
            : `Suspended ${confirmAction.user.email}.`
        );
      } else if (confirmAction.type === 'toggleRole') {
        const nextRole = confirmAction.user.role === 'admin' ? 'user' : 'admin';
        await updateAdminUser(confirmAction.user.id, { role: nextRole });
        toast.success(`Updated role for ${confirmAction.user.email} to ${nextRole}.`);
      }
      setConfirmAction(null);
      await load();
    } catch (err) {
      toast.error(err?.message || 'Action failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.stack}>
      <div className={styles.headerRow}>
        <p className={styles.subtitle}>
          Manage registered accounts, roles, account status, and workspace brief counts.
        </p>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={load}>
          Refresh
        </Button>
      </div>

      <div className={styles.filterBar}>
        <input
          type="search"
          className={`${styles.input} ${styles.inputGrow}`}
          placeholder="Search by name or email..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          className={styles.select}
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Roles</option>
          <option value="admin">Admin</option>
          <option value="user">User</option>
        </select>
        <select
          className={styles.select}
          aria-label="Filter by account status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {error && (
        <ValidationBanner
          tone="error"
          title="Error loading users"
          message={error}
          actionLabel="Retry"
          onAction={load}
        />
      )}

      {loading ? (
        <SkeletonLoader variant="cards" count={3} />
      ) : data.items.length === 0 ? (
        <EmptyState
          title="No matching users"
          description="Try clearing your search or status filter."
        />
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Status</th>
                <th>Briefs</th>
                <th>Joined</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((u) => {
                const isSelf = currentAdmin?.id === u.id;
                return (
                  <tr key={u.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{u.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{u.email}</div>
                    </td>
                    <td>
                      <Badge tone={u.role === 'admin' ? 'orbit' : 'neutral'} mono>
                        {u.role.toUpperCase()}
                      </Badge>
                    </td>
                    <td>
                      <Badge tone={u.isActive ? 'confirmed' : 'missing'} mono dot>
                        {u.isActive ? 'ACTIVE' : 'SUSPENDED'}
                      </Badge>
                    </td>
                    <td className={styles.monoCode}>{u.briefCount}</td>
                    <td className={styles.monoCode}>{formatDateTime(u.createdAt)}</td>
                    <td>
                      <div className={styles.rowActions}>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={Eye}
                          onClick={() => openDetails(u.id)}
                        >
                          Details
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={Shield}
                          onClick={() => setConfirmAction({ type: 'toggleRole', user: u })}
                        >
                          {u.role === 'admin' ? 'Make User' : 'Make Admin'}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={u.isActive ? UserX : UserCheck}
                          onClick={() => setConfirmAction({ type: 'toggleActive', user: u })}
                        >
                          {u.isActive ? 'Suspend' : 'Reactivate'}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          icon={Trash2}
                          disabled={isSelf}
                          title={isSelf ? 'Cannot delete your own active account' : 'Delete user'}
                          onClick={() => setConfirmAction({ type: 'delete', user: u })}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className={styles.pagination}>
            <span>
              Showing {data.items.length} of {data.pagination.total} user(s)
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

      {/* User Details Modal */}
      <Modal
        open={detailModal.open}
        onClose={() => setDetailModal({ open: false, loading: false, data: null })}
        title={detailModal.data?.user?.name || 'User Details'}
        subtitle={detailModal.data?.user?.email}
        size="md"
      >
        {detailModal.loading ? (
          <SkeletonLoader variant="cards" count={2} />
        ) : detailModal.data ? (
          <div className={styles.stack}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Badge tone={detailModal.data.user.role === 'admin' ? 'orbit' : 'neutral'} mono>
                Role: {detailModal.data.user.role}
              </Badge>
              <Badge tone={detailModal.data.user.isActive ? 'confirmed' : 'missing'} mono>
                {detailModal.data.user.isActive ? 'Active' : 'Suspended'}
              </Badge>
              <Badge tone="neutral" mono>
                Briefs: {detailModal.data.user.briefCount}
              </Badge>
            </div>

            <div>
              <h3 style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 8 }}>Recent Briefs</h3>
              {detailModal.data.recentBriefs.length === 0 ? (
                <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No briefs created.</p>
              ) : (
                <ul style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 16 }}>
                  {detailModal.data.recentBriefs.map((b) => (
                    <li key={b.id} style={{ fontSize: 13 }}>
                      <strong>{b.title}</strong> ({b.channel}, {b.clarityScore}%)
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 8 }}>Recent Activity</h3>
              {detailModal.data.recentActivity.length === 0 ? (
                <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No recent logs.</p>
              ) : (
                <ul style={{ display: 'flex', flexDirection: 'column', gap: 6, listStyle: 'none', padding: 0 }}>
                  {detailModal.data.recentActivity.map((log) => (
                    <li key={log.id} style={{ fontSize: 12.5, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span className={styles.monoCode}>{log.action}</span>
                      <span style={{ color: 'var(--text-muted)' }}>{formatDateTime(log.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Confirmation Dialog */}
      <Modal
        open={Boolean(confirmAction)}
        onClose={() => !submitting && setConfirmAction(null)}
        title="Confirm Administrative Action"
        subtitle={confirmAction?.user?.email}
        size="sm"
      >
        {confirmAction && (
          <div>
            <p style={{ fontSize: 13.5, lineHeight: 1.55 }}>
              {confirmAction.type === 'delete'
                ? `Permanently delete user "${confirmAction.user.name}" and all of their sessions and briefs? This cannot be undone.`
                : confirmAction.type === 'toggleActive'
                ? confirmAction.user.isActive
                  ? `Suspend "${confirmAction.user.name}"? Active sessions will be revoked immediately.`
                  : `Reactivate "${confirmAction.user.name}" so they can sign in again?`
                : `Change "${confirmAction.user.name}" role from "${confirmAction.user.role}" to "${
                    confirmAction.user.role === 'admin' ? 'user' : 'admin'
                  }"?`}
            </p>
            <div className={styles.confirmFooter}>
              <Button
                variant="secondary"
                size="sm"
                disabled={submitting}
                onClick={() => setConfirmAction(null)}
              >
                Cancel
              </Button>
              <Button
                variant={confirmAction.type === 'delete' ? 'danger' : 'primary'}
                size="sm"
                loading={submitting}
                onClick={executeConfirmedAction}
              >
                Confirm
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
