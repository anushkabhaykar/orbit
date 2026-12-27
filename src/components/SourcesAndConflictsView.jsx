import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import {
  AlertTriangle,
  CopyCheck,
  FileText,
  FolderOpen,
  Upload,
} from 'lucide-react';
import {
  fetchBriefSourcesApi,
  ingestDocumentsApi,
  resolveContradictionApi,
} from '../services/apiClient.js';
import { validateDocumentFile } from '../utils/validators.js';
import Badge from './ui/Badge.jsx';
import Button from './ui/Button.jsx';
import EmptyState from './ui/EmptyState.jsx';
import SkeletonLoader from './ui/SkeletonLoader.jsx';
import ValidationBanner from './ui/ValidationBanner.jsx';

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function formatSourceLoc(src = {}) {
  const parts = [];
  if (src.filename) parts.push(src.filename);
  if (src.pageNumber) parts.push(`Page ${src.pageNumber}`);
  if (src.screenshotId) parts.push(`Screenshot ${src.screenshotId}`);
  if (src.lineReference) parts.push(src.lineReference);
  return parts.length ? parts.join(' · ') : 'Source unavailable';
}

export default function SourcesAndConflictsView({
  brief,
  onBriefUpdated,
}) {
  const [data, setData] = useState({ files: [], evidence: [], contradictions: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [customDrafts, setCustomDrafts] = useState({});
  const [resolvingId, setResolvingId] = useState(null);
  const [expandedTextFileId, setExpandedTextFileId] = useState(null);
  const fileInputRef = useRef(null);

  const loadSources = useCallback(async () => {
    if (!brief?.id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchBriefSourcesApi(brief.id);
      setData({
        files: res.files || [],
        evidence: res.evidence || [],
        contradictions: res.contradictions || [],
      });
    } catch (err) {
      setError(err?.message || 'Unable to load source documents.');
    } finally {
      setLoading(false);
    }
  }, [brief?.id]);

  useEffect(() => {
    loadSources();
  }, [loadSources]);

  const handleAttachFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length || !brief?.id) return;

    for (const f of files) {
      const err = validateDocumentFile(f);
      if (err) {
        toast.warning(err);
        return;
      }
    }

    setUploading(true);
    try {
      const encoded = await Promise.all(
        files.map(async (f) => ({
          filename: f.name,
          mimeType: f.type || '',
          size: f.size,
          contentBase64: await readFileAsBase64(f),
        }))
      );

      const res = await ingestDocumentsApi({
        briefId: brief.id,
        channel: brief.channel || 'Email',
        projectHint: brief.title,
        files: encoded,
      });

      setData({
        files: res.files || [],
        evidence: res.evidence || [],
        contradictions: res.contradictions || [],
      });
      if (res.brief) {
        onBriefUpdated?.(res.brief);
      }
      const ctrOpen = (res.contradictions || []).filter(
        (c) => c.resolutionStatus === 'unresolved'
      ).length;
      toast.success(
        ctrOpen
          ? `Ingested ${files.length} file(s). ${ctrOpen} contradiction(s) flagged for review.`
          : `Ingested ${files.length} file(s) cleanly.`
      );
    } catch (err) {
      toast.error(err?.message || 'Failed to process uploaded documents.');
    } finally {
      setUploading(false);
    }
  };

  const handleResolveContradiction = async (ctr, resolutionStatus) => {
    const customClarification = (customDrafts[ctr.id] || '').trim();
    if (resolutionStatus === 'custom_clarification' && customClarification.length < 2) {
      toast.warning('Enter a clarified decision before saving.');
      return;
    }

    setResolvingId(ctr.id);
    try {
      const res = await resolveContradictionApi(brief.id, ctr.id, {
        resolutionStatus,
        customClarification,
      });
      setData((prev) => ({
        ...prev,
        contradictions: prev.contradictions.map((c) =>
          c.id === ctr.id ? res.contradiction : c
        ),
      }));
      if (res.brief) {
        onBriefUpdated?.(res.brief);
      }
      toast.success(
        resolutionStatus === 'unresolved'
          ? 'Contradiction marked unresolved.'
          : 'Contradiction resolved and recorded in brief history.'
      );
    } catch (err) {
      toast.error(err?.message || 'Could not update contradiction.');
    } finally {
      setResolvingId(null);
    }
  };

  if (loading) return <SkeletonLoader variant="cards" count={3} />;
  if (error) {
    return (
      <ValidationBanner
        tone="error"
        title="Unable to load document sources"
        message={error}
        actionLabel="Retry"
        onAction={loadSources}
      />
    );
  }

  const unresolvedCount = data.contradictions.filter(
    (c) => c.resolutionStatus === 'unresolved'
  ).length;
  const duplicateCount = data.evidence.filter((e) => e.duplicateOfId).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-default)',
          borderRadius: 'var(--radius-lg)',
          padding: 18,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div>
          <h2 style={{ fontSize: 17, fontWeight: 700 }}>
            Multi-Modal Sources, Provenance &amp; Contradictions
          </h2>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
            Upload multi-page PDFs, DOCX specs, `.eml` emails, text notes, or WhatsApp/Slack screenshots to extract traceable evidence and flag conflicts.
          </p>
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.eml,.txt,.md,.png,.jpg,.jpeg,.webp,.gif"
            onChange={(e) => {
              handleAttachFiles(e.target.files);
              e.target.value = '';
            }}
            style={{ display: 'none' }}
          />
          <Button
            variant="primary"
            size="sm"
            icon={Upload}
            loading={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            Add Documents / Screenshots
          </Button>
        </div>
      </div>

      {unresolvedCount > 0 && (
        <ValidationBanner
          tone="warning"
          title={`${unresolvedCount} Unresolved Contradiction(s) Detected`}
          message="Conflicting budget, deadline, or scope statements were preserved side-by-side below. Review and select or clarify the authoritative statement."
        />
      )}

      {/* Contradictions Section */}
      <section
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-default)',
          borderRadius: 'var(--radius-lg)',
          padding: 18,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <AlertTriangle size={18} style={{ color: 'var(--unclear-accent)' }} />
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>
            Contradiction Review ({data.contradictions.length})
          </h3>
        </div>

        {data.contradictions.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            No contradictory statements detected across the ingested sources for this brief.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {data.contradictions.map((ctr) => (
              <div
                key={ctr.id}
                style={{
                  border: '1px solid var(--border-default)',
                  borderRadius: 'var(--radius-md)',
                  padding: 14,
                  background: 'var(--bg-surface-subtle)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                    marginBottom: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Badge tone="orbit" mono>{ctr.dimensionName}</Badge>
                    <Badge
                      tone={ctr.resolutionStatus === 'unresolved' ? 'missing' : 'confirmed'}
                      mono
                    >
                      {ctr.resolutionStatus.replace('_', ' ').toUpperCase()}
                    </Badge>
                  </div>
                </div>

                <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>
                  {ctr.explanation}
                </p>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                    gap: 12,
                    marginBottom: 12,
                  }}
                >
                  <div
                    style={{
                      padding: 12,
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-default)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                      STATEMENT A · {formatSourceLoc(ctr.sourceA)}
                    </span>
                    <p style={{ fontSize: 13, marginTop: 6 }}>{ctr.statementA}</p>
                  </div>
                  <div
                    style={{
                      padding: 12,
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-default)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                      STATEMENT B · {formatSourceLoc(ctr.sourceB)}
                    </span>
                    <p style={{ fontSize: 13, marginTop: 6 }}>{ctr.statementB}</p>
                  </div>
                </div>

                {ctr.resolvedValue && (
                  <p style={{ fontSize: 12.5, color: 'var(--confirmed-text)', marginBottom: 10 }}>
                    <strong>Accepted clarification:</strong> {ctr.resolvedValue}
                  </p>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <Button
                    size="sm"
                    variant={ctr.resolutionStatus === 'accepted_first' ? 'primary' : 'secondary'}
                    loading={resolvingId === ctr.id}
                    onClick={() => handleResolveContradiction(ctr, 'accepted_first')}
                  >
                    Accept Statement A
                  </Button>
                  <Button
                    size="sm"
                    variant={ctr.resolutionStatus === 'accepted_second' ? 'primary' : 'secondary'}
                    loading={resolvingId === ctr.id}
                    onClick={() => handleResolveContradiction(ctr, 'accepted_second')}
                  >
                    Accept Statement B
                  </Button>
                  <input
                    type="text"
                    placeholder="Or enter custom clarification..."
                    value={customDrafts[ctr.id] || ''}
                    onChange={(e) =>
                      setCustomDrafts((prev) => ({ ...prev, [ctr.id]: e.target.value }))
                    }
                    style={{
                      flex: 1,
                      minWidth: 200,
                      height: 32,
                      padding: '0 10px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-default)',
                      background: 'var(--bg-surface)',
                      fontSize: 12.5,
                    }}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={resolvingId === ctr.id}
                    onClick={() => handleResolveContradiction(ctr, 'custom_clarification')}
                  >
                    Save Custom
                  </Button>
                  {ctr.resolutionStatus !== 'unresolved' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={resolvingId === ctr.id}
                      onClick={() => handleResolveContradiction(ctr, 'unresolved')}
                    >
                      Reopen
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Uploaded Source Files */}
      <section
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-default)',
          borderRadius: 'var(--radius-lg)',
          padding: 18,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <FolderOpen size={18} style={{ color: 'var(--orbit-500)' }} />
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>
            Uploaded Source Files ({data.files.length})
          </h3>
        </div>

        {data.files.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No multi-modal files attached yet"
            description="Upload PDFs, DOCX documents, .eml emails, or screenshots above to trace page-level evidence."
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {data.files.map((f) => (
              <div
                key={f.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  padding: 12,
                  border: '1px solid var(--border-default)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-surface-subtle)',
                }}
              >
                <div>
                  <strong style={{ fontSize: 13.5 }}>{f.filename}</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                    Type: {f.sourceType.toUpperCase()} · Pages:{' '}
                    {f.pageCount ?? 'Unavailable'} · Size: {Math.max(1, Math.round(f.fileSize / 1024))} KB
                  </div>
                  {f.extractionError && (
                    <p style={{ fontSize: 12, color: 'var(--missing-text)', marginTop: 4 }}>
                      {f.extractionError}
                    </p>
                  )}
                  {f.extractedText && (
                    <div style={{ marginTop: 6 }}>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTextFileId((prev) => (prev === f.id ? null : f.id))
                        }
                        style={{
                          fontSize: 11.5,
                          color: 'var(--orbit-500)',
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          cursor: 'pointer',
                          textDecoration: 'underline',
                        }}
                      >
                        {expandedTextFileId === f.id
                          ? 'Hide extracted text preview'
                          : 'View extracted text'}
                      </button>
                      {expandedTextFileId === f.id && (
                        <pre
                          style={{
                            marginTop: 6,
                            padding: 8,
                            maxHeight: 140,
                            overflow: 'auto',
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--border-default)',
                            background: 'var(--bg-surface)',
                            fontSize: 11.5,
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          {f.extractedText.slice(0, 1500)}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {f.extractionStatus !== 'extracted' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Re-upload File
                    </Button>
                  )}
                  <Badge
                    tone={
                      f.extractionStatus === 'extracted'
                        ? 'confirmed'
                        : f.extractionStatus === 'partial' || f.extractionStatus === 'ocr_required'
                        ? 'unclear'
                        : 'missing'
                    }
                    mono
                  >
                    {f.extractionStatus.toUpperCase()}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Extracted Evidence & Duplicate Provenance */}
      {data.evidence.length > 0 && (
        <section
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            borderRadius: 'var(--radius-lg)',
            padding: 18,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CopyCheck size={18} style={{ color: 'var(--orbit-500)' }} />
              <h3 style={{ fontSize: 15, fontWeight: 700 }}>
                Source-Linked Evidence Statements ({data.evidence.length})
              </h3>
            </div>
            {duplicateCount > 0 && (
              <Badge tone="unclear" mono>
                {duplicateCount} Duplicate(s) Preserved
              </Badge>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {data.evidence.map((ev) => (
              <div
                key={ev.id}
                style={{
                  padding: 12,
                  border: '1px solid var(--border-default)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-surface-subtle)',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                  <Badge tone="orbit" mono>{ev.dimensionName || 'General'}</Badge>
                  <Badge tone="neutral" mono>
                    {ev.filename}
                    {ev.pageNumber ? ` · Page ${ev.pageNumber}` : ''}
                    {ev.screenshotId ? ` · ${ev.screenshotId}` : ''}
                    {ev.lineReference ? ` · ${ev.lineReference}` : ''}
                  </Badge>
                  <Badge tone="neutral" mono>
                    BBox: {ev.boundingBox ? 'Available' : 'Unavailable'}
                  </Badge>
                  {ev.extractionMethod && (
                    <Badge tone="neutral" mono>
                      {ev.extractionMethod.toUpperCase()}
                    </Badge>
                  )}
                  {ev.ocrConfidence !== null && ev.ocrConfidence !== undefined && (
                    <Badge
                      tone={ev.ocrConfidence < 65 ? 'unclear' : 'confirmed'}
                      mono
                    >
                      OCR {ev.ocrConfidence}%{ev.ocrConfidence < 65 ? ' · Review' : ''}
                    </Badge>
                  )}
                  {ev.similarityType !== 'unique' && (
                    <Badge tone="unclear" mono>
                      {ev.similarityType === 'exact_duplicate'
                        ? 'EXACT DUPLICATE'
                        : 'NEAR DUPLICATE'}
                    </Badge>
                  )}
                </div>
                <p style={{ fontSize: 13 }}>{ev.sourceQuote || ev.requirementText}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
