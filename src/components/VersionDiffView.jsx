import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import {
  CheckCircle2,
  Eye,
  FileDown,
  GitCompare,
  History,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  approveBriefApi,
  compareBriefVersionsApi,
  fetchBriefVersionsApi,
  rejectBriefApi,
  submitBriefForApprovalApi,
} from '../services/apiClient.js';
import { formatDateTime } from '../utils/formatters.js';
import Badge from './ui/Badge.jsx';
import Button from './ui/Button.jsx';
import SkeletonLoader from './ui/SkeletonLoader.jsx';
import ValidationBanner from './ui/ValidationBanner.jsx';

export default function VersionDiffView({
  brief,
  user,
  onExportSow,
}) {
  const [versions, setVersions] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [diff, setDiff] = useState(null);
  const [baseVer, setBaseVer] = useState('');
  const [targetVer, setTargetVer] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [approverName, setApproverName] = useState(user?.name || '');
  const [approverRole, setApproverRole] = useState('Project Manager');
  const [clientName, setClientName] = useState('');
  const [exclusions, setExclusions] = useState('');
  const [assumptions, setAssumptions] = useState('');
  const [approvalNotes, setApprovalNotes] = useState('');
  const [approving, setApproving] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [previewSowOpen, setPreviewSowOpen] = useState(false);
  const [inspectVersion, setInspectVersion] = useState(null);

  const loadData = useCallback(async () => {
    if (!brief?.id) return;
    setLoading(true);
    setError(null);
    try {
      const [verRes, cmpRes] = await Promise.all([
        fetchBriefVersionsApi(brief.id),
        compareBriefVersionsApi(brief.id),
      ]);
      const list = verRes.versions || [];
      setVersions(list);
      setAuditLogs(verRes.auditLogs || []);
      setApprovals(verRes.approvals || []);
      setDiff(cmpRes.diff || null);
      if (list.length > 0) {
        setTargetVer(String(cmpRes.diff?.targetVersion || list[0].versionNumber));
        setBaseVer(
          String(
            cmpRes.diff?.baseVersion ||
              (list.length > 1 ? list[1].versionNumber : list[0].versionNumber)
          )
        );
      }
    } catch (err) {
      setError(err?.message || 'Unable to load version history.');
    } finally {
      setLoading(false);
    }
  }, [brief?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCompare = async (nextBase, nextTarget) => {
    if (!brief?.id || !nextBase || !nextTarget) return;
    try {
      const res = await compareBriefVersionsApi(brief.id, nextBase, nextTarget);
      setDiff(res.diff || null);
    } catch (err) {
      toast.error(err?.message || 'Unable to compare versions.');
    }
  };

  const handleApprove = async (e) => {
    e.preventDefault();
    if (approverName.trim().length < 2) {
      toast.warning('Enter an approver name.');
      return;
    }
    setApproving(true);
    try {
      const res = await approveBriefApi(brief.id, {
        approverName: approverName.trim(),
        approverRole: approverRole.trim() || 'Project Manager',
        clientName: clientName.trim(),
        exclusions: exclusions.trim(),
        assumptions: assumptions.trim(),
        approvalNotes: approvalNotes.trim(),
      });
      toast.success(`Approved v${res.approval.versionNumber} for Statement of Work.`);
      await loadData();
    } catch (err) {
      toast.error(err?.message || 'Failed to record approval.');
    } finally {
      setApproving(false);
    }
  };

  const handleSubmitForApproval = async () => {
    setSubmittingReview(true);
    try {
      await submitBriefForApprovalApi(brief.id);
      toast.info('SOW submitted for approval review.');
      await loadData();
    } catch (err) {
      toast.error(err?.message || 'Unable to submit SOW for review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleReject = async () => {
    if (rejectionReason.trim().length < 3) {
      toast.warning('Enter a brief revision reason.');
      return;
    }
    setRejecting(true);
    try {
      await rejectBriefApi(brief.id, {
        reviewerName: approverName.trim() || user?.name || 'Reviewer',
        rejectionReason: rejectionReason.trim(),
      });
      toast.info('SOW returned for revision.');
      setRejectionReason('');
      await loadData();
    } catch (err) {
      toast.error(err?.message || 'Failed to record revision request.');
    } finally {
      setRejecting(false);
    }
  };

  if (loading) return <SkeletonLoader variant="cards" count={3} />;
  if (error) {
    return (
      <ValidationBanner
        tone="error"
        title="Unable to load Version History"
        message={error}
        actionLabel="Retry"
        onAction={loadData}
      />
    );
  }

  const latestApproval = approvals[0] || null;
  const latestVersion = versions[0] || null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Scope Diff 3-Stage Progression */}
      {diff && (
        <section
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            borderRadius: 'var(--radius-lg)',
            padding: 18,
          }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              marginBottom: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <GitCompare size={18} style={{ color: 'var(--orbit-500)' }} />
              <h2 style={{ fontSize: 16.5, fontWeight: 700 }}>
                Quote-Ready Scope Diff (v{diff.baseVersion} → v{diff.targetVersion})
              </h2>
              <Badge tone={diff.scoreDelta >= 0 ? 'confirmed' : 'unclear'} mono>
                {diff.scoreDelta >= 0 ? `+${diff.scoreDelta}%` : `${diff.scoreDelta}%`} readiness
              </Badge>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Compare:
                <select
                  aria-label="Base version"
                  value={baseVer}
                  onChange={(e) => {
                    setBaseVer(e.target.value);
                    handleCompare(e.target.value, targetVer);
                  }}
                  style={{
                    marginLeft: 6,
                    height: 30,
                    padding: '0 8px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-default)',
                    background: 'var(--bg-surface-subtle)',
                  }}
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.versionNumber}>
                      v{v.versionNumber} ({v.clarityScore}%)
                    </option>
                  ))}
                </select>
              </label>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>vs</span>
              <select
                aria-label="Target version"
                value={targetVer}
                onChange={(e) => {
                  setTargetVer(e.target.value);
                  handleCompare(baseVer, e.target.value);
                }}
                style={{
                  height: 30,
                  padding: '0 8px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-default)',
                  background: 'var(--bg-surface-subtle)',
                }}
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.versionNumber}>
                    v{v.versionNumber} ({v.clarityScore}%)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 3-Stage Summary Cards */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 12,
              marginBottom: 16,
            }}
          >
            <div style={{ padding: 12, borderRadius: 'var(--radius-md)', border: '1px solid var(--border-default)', background: 'var(--bg-surface-subtle)' }}>
              <Badge tone="neutral" mono>1. ORIGINAL REQUEST (v{diff.stages?.original?.versionNumber})</Badge>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 8, maxHeight: 84, overflowY: 'auto' }}>
                {diff.originalRequest || 'No original request recorded.'}
              </p>
            </div>
            <div style={{ padding: 12, borderRadius: 'var(--radius-md)', border: '1px solid var(--border-default)', background: 'var(--bg-surface-subtle)' }}>
              <Badge tone="unclear" mono>2. BASELINE COMPARE (v{diff.stages?.clarified?.versionNumber})</Badge>
              <p style={{ fontSize: 13, marginTop: 8 }}>
                Confirmed: <strong>{diff.stages?.clarified?.confirmed?.length || 0}</strong> · Unclear:{' '}
                <strong>{diff.stages?.clarified?.unclear?.length || 0}</strong> · Missing:{' '}
                <strong>{diff.stages?.clarified?.missing?.length || 0}</strong>
              </p>
              <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                Readiness: {diff.previousScore}%
              </p>
            </div>
            <div style={{ padding: 12, borderRadius: 'var(--radius-md)', border: '1px solid var(--confirmed-border)', background: 'var(--confirmed-bg)' }}>
              <Badge tone="confirmed" mono>3. FINALIZED SCOPE (v{diff.stages?.finalized?.versionNumber})</Badge>
              <p style={{ fontSize: 13, marginTop: 8, color: 'var(--confirmed-text)' }}>
                Confirmed: <strong>{diff.stages?.finalized?.confirmed?.length || 0}</strong> · Unresolved:{' '}
                <strong>{diff.stillUnresolved?.length || 0}</strong>
              </p>
              <p style={{ fontSize: 12, color: 'var(--confirmed-text)', marginTop: 4 }}>
                Readiness: {diff.currentScore}%
              </p>
            </div>
          </div>

          {/* Highlighted Changes */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {diff.modifiedRequirements.map((m) => (
              <div
                key={m.dimension}
                style={{
                  padding: 10,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--confirmed-border)',
                  background: 'var(--confirmed-bg)',
                  fontSize: 13,
                }}
              >
                <strong style={{ color: 'var(--confirmed-text)' }}>[MODIFIED / CLARIFIED] {m.dimension}:</strong>{' '}
                <span style={{ textDecoration: 'line-through', color: 'var(--missing-text)', marginRight: 6 }}>
                  {m.beforeValue || m.beforeStatus}
                </span>
                → <strong style={{ color: 'var(--confirmed-text)' }}>{m.afterValue}</strong>
              </div>
            ))}
            {diff.addedRequirements.map((a) => (
              <div
                key={a.dimension}
                style={{
                  padding: 10,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--confirmed-border)',
                  background: 'var(--confirmed-bg)',
                  fontSize: 13,
                }}
              >
                <strong>[ADDED] {a.dimension}:</strong> {a.after}
              </div>
            ))}
            {diff.removedRequirements.map((r) => (
              <div
                key={r.dimension}
                style={{
                  padding: 10,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--missing-border)',
                  background: 'var(--missing-bg)',
                  fontSize: 13,
                }}
              >
                <strong>[REMOVED] {r.dimension}:</strong> {r.before}
              </div>
            ))}
            {diff.modifiedRequirements.length === 0 &&
              diff.addedRequirements.length === 0 &&
              diff.removedRequirements.length === 0 && (
                <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  No dimension status/value changes between v{diff.baseVersion} and v{diff.targetVersion}.
                </p>
              )}
          </div>
        </section>
      )}

      {/* Statement of Work (SOW) & Workflow Approval */}
      <section
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-default)',
          borderRadius: 'var(--radius-lg)',
          padding: 18,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            marginBottom: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <ShieldCheck size={18} style={{ color: 'var(--confirmed-accent)' }} />
            <h3 style={{ fontSize: 15.5, fontWeight: 700 }}>
              Statement of Work (SOW) &amp; Scope Approval
            </h3>
            <Badge
              tone={
                brief?.sowStatus === 'approved'
                  ? 'confirmed'
                  : brief?.sowStatus === 'rejected'
                  ? 'missing'
                  : 'unclear'
              }
              mono
            >
              {(brief?.sowStatus || latestApproval?.status || 'draft').toUpperCase().replace(/_/g, ' ')}
            </Badge>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button
              variant="secondary"
              size="sm"
              loading={submittingReview}
              onClick={handleSubmitForApproval}
            >
              Submit for Approval
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={Eye}
              onClick={() => setPreviewSowOpen((p) => !p)}
            >
              {previewSowOpen ? 'Hide SOW Preview' : 'Preview SOW'}
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={FileDown}
              onClick={() =>
                onExportSow?.(brief, {
                  approval: latestApproval,
                  latestVersion,
                })
              }
            >
              Export SOW PDF
            </Button>
          </div>
        </div>

        {previewSowOpen && (
          <div
            style={{
              marginBottom: 14,
              padding: 14,
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--orbit-500)',
              background: 'var(--bg-surface-subtle)',
              fontSize: 12.5,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Statement of Work Preview — {brief.title}</strong>
              <Badge tone="orbit" mono>v{latestVersion?.versionNumber || 1}</Badge>
            </div>
            <p><strong>Original Client Request:</strong> {(brief.rawText || '').slice(0, 280)}</p>
            <p><strong>Scope Summary:</strong> {brief.summary || 'To Be Confirmed'}</p>
            <p><strong>Deliverables:</strong> {(brief.deliverables || []).length} items · <strong>Confirmed Dimensions:</strong> {(brief.dimensions || []).filter((d) => d.status === 'confirmed').length}/{(brief.dimensions || []).length}</p>
            <p><strong>Exclusions:</strong> {exclusions || latestApproval?.exclusions || 'Standard exclusions apply'}</p>
            <p><strong>Assumptions:</strong> {assumptions || latestApproval?.assumptions || 'Standard assumptions apply'}</p>
          </div>
        )}

        <form onSubmit={handleApprove} style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            <input
              type="text"
              placeholder="Approver name *"
              value={approverName}
              onChange={(e) => setApproverName(e.target.value)}
              required
              style={{
                height: 36,
                padding: '0 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-surface-subtle)',
                fontSize: 13,
              }}
            />
            <input
              type="text"
              placeholder="Approver role (e.g. PM)"
              value={approverRole}
              onChange={(e) => setApproverRole(e.target.value)}
              style={{
                height: 36,
                padding: '0 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-surface-subtle)',
                fontSize: 13,
              }}
            />
            <input
              type="text"
              placeholder="Client name / organization"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              style={{
                height: 36,
                padding: '0 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-surface-subtle)',
                fontSize: 13,
              }}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
            <textarea
              rows={2}
              placeholder="Explicit out-of-scope exclusions for SOW..."
              value={exclusions}
              onChange={(e) => setExclusions(e.target.value)}
              style={{
                padding: 10,
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-surface-subtle)',
                fontSize: 13,
              }}
            />
            <textarea
              rows={2}
              placeholder="Project assumptions for SOW..."
              value={assumptions}
              onChange={(e) => setAssumptions(e.target.value)}
              style={{
                padding: 10,
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-surface-subtle)',
                fontSize: 13,
              }}
            />
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="text"
              placeholder="Optional sign-off note"
              value={approvalNotes}
              onChange={(e) => setApprovalNotes(e.target.value)}
              style={{
                flex: 1,
                minWidth: 220,
                height: 36,
                padding: '0 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-surface-subtle)',
                fontSize: 13,
              }}
            />
            <Button type="submit" variant="secondary" size="sm" icon={CheckCircle2} loading={approving}>
              Approve Current Scope
            </Button>
          </div>
        </form>

        <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="text"
            placeholder="Revision requested / rejection reason..."
            value={rejectionReason}
            onChange={(e) => setRejectionReason(e.target.value)}
            style={{
              flex: 1,
              minWidth: 220,
              height: 34,
              padding: '0 10px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-default)',
              background: 'var(--bg-surface-subtle)',
              fontSize: 12.5,
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            icon={XCircle}
            loading={rejecting}
            onClick={handleReject}
          >
            Request Revision
          </Button>
        </div>

        {approvals.length > 0 && (
          <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {approvals.map((ap) => (
              <div
                key={ap.id}
                style={{
                  fontSize: 12.5,
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--confirmed-bg)',
                  border: '1px solid var(--confirmed-border)',
                  color: 'var(--confirmed-text)',
                }}
              >
                <strong>
                  v{ap.versionNumber} {(ap.status || 'approved').toUpperCase()}
                </strong> by {ap.approverName} ({ap.approverRole})
                {ap.clientName ? ` for ${ap.clientName}` : ''} · {formatDateTime(ap.approvedAt)}
                {ap.rejectionReason ? ` — Reason: ${ap.rejectionReason}` : ''}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Immutable Version Timeline */}
      <section
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-default)',
          borderRadius: 'var(--radius-lg)',
          padding: 18,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <History size={18} style={{ color: 'var(--orbit-500)' }} />
          <h3 style={{ fontSize: 15.5, fontWeight: 700 }}>
            Immutable Version Snapshots ({versions.length}) &amp; Audit Trail ({auditLogs.length})
          </h3>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {versions.map((v) => (
            <div
              key={v.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
                padding: '10px 12px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-surface-subtle)',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Badge tone="orbit" mono>v{v.versionNumber}</Badge>
                  <Badge tone="neutral" mono>{v.changeSource}</Badge>
                  <strong style={{ fontSize: 13 }}>{v.changeReason || 'Brief updated'}</strong>
                </div>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                  Updated by {v.actorName} · {formatDateTime(v.createdAt)}
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Badge tone="confirmed" mono>{v.clarityScore}% clarity</Badge>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Eye}
                  onClick={() =>
                    setInspectVersion((prev) =>
                      prev?.id === v.id ? null : v
                    )
                  }
                >
                  {inspectVersion?.id === v.id ? 'Hide' : 'Inspect'}
                </Button>
              </div>
            </div>
          ))}
        </div>

        {inspectVersion && (
          <div
            style={{
              marginTop: 12,
              padding: 14,
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-default)',
              background: 'var(--bg-surface-subtle)',
              fontSize: 12.5,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <strong>Historical Snapshot v{inspectVersion.versionNumber} (Read-Only)</strong>
              <span style={{ color: 'var(--text-muted)' }}>
                {formatDateTime(inspectVersion.createdAt)}
              </span>
            </div>
            <p style={{ marginBottom: 6 }}>
              <strong>Summary:</strong> {inspectVersion.snapshot?.summary || 'Unavailable'}
            </p>
            <p>
              <strong>Confirmed Dimensions:</strong>{' '}
              {(inspectVersion.snapshot?.dimensions || [])
                .filter((d) => d.status === 'confirmed')
                .map((d) => `${d.name}: ${d.extractedValue}`)
                .join(' | ') || 'None'}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
