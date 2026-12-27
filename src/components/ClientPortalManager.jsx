import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { Copy, ExternalLink, Link2, RefreshCw, ShieldOff } from 'lucide-react';
import {
  createClientLinkApi,
  fetchClientLinksApi,
  revokeClientLinkApi,
} from '../services/apiClient.js';
import { formatDateTime } from '../utils/formatters.js';
import Badge from './ui/Badge.jsx';
import Button from './ui/Button.jsx';

export default function ClientPortalManager({ brief }) {
  const questions = brief?.questions || [];
  const [links, setLinks] = useState([]);
  const [selectedIds, setSelectedIds] = useState(() =>
    questions.filter((q) => q.status !== 'resolved').map((q) => q.id)
  );
  const [clientLabel, setClientLabel] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('7');
  const [trackOpens, setTrackOpens] = useState(true);
  const [creating, setCreating] = useState(false);
  const [latestUrl, setLatestUrl] = useState('');

  const loadLinks = useCallback(async () => {
    if (!brief?.id) return;
    try {
      const res = await fetchClientLinksApi(brief.id);
      setLinks(res.links || []);
    } catch {
      // Non-fatal
    }
  }, [brief?.id]);

  useEffect(() => {
    loadLinks();
    setSelectedIds(
      (brief?.questions || [])
        .filter((q) => q.status !== 'resolved')
        .map((q) => q.id)
    );
    setLatestUrl('');
  }, [brief?.id, loadLinks]);

  const toggleQuestion = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleGenerate = async (regenerate = false) => {
    if (selectedIds.length === 0) {
      toast.warning('Select at least one clarification question for the client.');
      return;
    }
    setCreating(true);
    try {
      const res = await createClientLinkApi(brief.id, {
        selectedQuestionIds: selectedIds,
        clientLabel: clientLabel.trim(),
        expiresInDays: Number(expiresInDays) || 7,
        trackOpens,
        regenerate,
      });
      const fullUrl = `${window.location.origin}${res.sharePath}`;
      setLatestUrl(fullUrl);
      await loadLinks();
      toast.success(
        regenerate
          ? 'Regenerated link and revoked previous active links.'
          : 'Secure Client Reply Link created.'
      );
    } catch (err) {
      toast.error(err?.message || 'Unable to generate client link.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (tokenId) => {
    try {
      await revokeClientLinkApi(brief.id, tokenId);
      toast.info('Clarification link revoked.');
      await loadLinks();
    } catch (err) {
      toast.error(err?.message || 'Could not revoke link.');
    }
  };

  const copyLatest = async () => {
    if (!latestUrl) return;
    try {
      await navigator.clipboard.writeText(latestUrl);
      toast.success('Copied shareable client link!');
    } catch {
      toast.error('Clipboard permission denied.');
    }
  };

  if (questions.length === 0) return null;

  return (
    <section
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-default)',
        borderRadius: 'var(--radius-lg)',
        padding: 18,
        marginBottom: 18,
      }}
      aria-label="Shareable Client Clarification Portal"
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          marginBottom: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Link2 size={18} style={{ color: 'var(--orbit-500)' }} />
          <div>
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>
              Interactive Client Reply Portal (No Client Account Needed)
            </h3>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              Share a secure, expiring link exposing only your chosen clarification questions.
            </p>
          </div>
        </div>
      </div>

      {/* Question selector chips */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        {questions.map((q, idx) => {
          const checked = selectedIds.includes(q.id);
          return (
            <label
              key={q.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 10px',
                borderRadius: 'var(--radius-md)',
                border: `1px solid ${checked ? 'var(--orbit-500)' : 'var(--border-default)'}`,
                background: checked ? 'var(--info-bg)' : 'var(--bg-surface-subtle)',
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggleQuestion(q.id)}
              />
              <span>
                Q{idx + 1}: {q.dimension || 'General'} ({q.status})
              </span>
            </label>
          );
        })}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <input
          type="text"
          placeholder="Client name / label (optional)"
          value={clientLabel}
          onChange={(e) => setClientLabel(e.target.value)}
          style={{
            flex: 1,
            minWidth: 180,
            height: 34,
            padding: '0 10px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-default)',
            background: 'var(--bg-surface-subtle)',
            fontSize: 12.5,
          }}
        />
        <select
          aria-label="Link expiration"
          value={expiresInDays}
          onChange={(e) => setExpiresInDays(e.target.value)}
          style={{
            height: 34,
            padding: '0 8px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-default)',
            background: 'var(--bg-surface-subtle)',
            fontSize: 12.5,
          }}
        >
          <option value="3">Expires in 3 days</option>
          <option value="7">Expires in 7 days</option>
          <option value="14">Expires in 14 days</option>
          <option value="30">Expires in 30 days</option>
        </select>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
          <input
            type="checkbox"
            checked={trackOpens}
            onChange={(e) => setTrackOpens(e.target.checked)}
          />
          Track opens
        </label>
        <Button
          size="sm"
          variant="primary"
          icon={Link2}
          loading={creating}
          onClick={() => handleGenerate(false)}
        >
          Generate Client Link
        </Button>
        {links.some((l) => l.status === 'active') && (
          <Button
            size="sm"
            variant="secondary"
            icon={RefreshCw}
            loading={creating}
            onClick={() => handleGenerate(true)}
          >
            Regenerate &amp; Revoke Old
          </Button>
        )}
      </div>

      {latestUrl && (
        <div
          style={{
            marginTop: 12,
            padding: 10,
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--confirmed-border)',
            background: 'var(--confirmed-bg)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <code style={{ fontSize: 12, color: 'var(--confirmed-text)', wordBreak: 'break-all' }}>
            {latestUrl}
          </code>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button size="sm" variant="secondary" icon={Copy} onClick={copyLatest}>
              Copy
            </Button>
            <a
              href={latestUrl}
              target="_blank"
              rel="noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 12,
                fontWeight: 600,
                padding: '6px 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                textDecoration: 'none',
              }}
            >
              <ExternalLink size={13} /> Preview
            </a>
          </div>
        </div>
      )}

      {links.length > 0 && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {links.slice(0, 5).map((lk) => (
            <div
              key={lk.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
                padding: '7px 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-surface-subtle)',
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Badge
                  tone={lk.status === 'active' ? 'confirmed' : lk.status === 'revoked' ? 'missing' : 'unclear'}
                  mono
                >
                  {lk.status.toUpperCase()}
                </Badge>
                <span>Token `{lk.tokenHint}…`</span>
                {lk.clientLabel && <span>· {lk.clientLabel}</span>}
                <span>· {lk.selectedQuestionIds.length} Qs</span>
                <span>· Opens: {lk.openedCount}</span>
                <span style={{ color: 'var(--text-muted)' }}>
                  · Expires {formatDateTime(lk.expiresAt)}
                </span>
              </div>
              {lk.status === 'active' && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={ShieldOff}
                  onClick={() => handleRevoke(lk.id)}
                >
                  Revoke
                </Button>
              )}
              {Array.isArray(lk.answers) && lk.answers.length > 0 && (
                <div
                  style={{
                    width: '100%',
                    marginTop: 4,
                    paddingTop: 6,
                    borderTop: '1px dashed var(--border-default)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  {lk.answers.map((ans) => (
                    <div
                      key={ans.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                        fontSize: 11.5,
                      }}
                    >
                      <span>
                        <strong>Reply:</strong> “{ans.answer}”
                      </span>
                      <Badge
                        tone={
                          ans.analysisStatus === 'applied'
                            ? 'confirmed'
                            : ans.analysisStatus === 'needs_review'
                            ? 'unclear'
                            : 'neutral'
                        }
                        mono
                      >
                        {ans.analysisStatus.toUpperCase()}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
