import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  Quote,
  Sparkles,
} from 'lucide-react';
import { STATUS_META } from '../data/constants.js';
import { fetchBriefSourcesApi } from '../services/apiClient.js';
import Badge from './ui/Badge.jsx';
import Button from './ui/Button.jsx';
import ConfidenceMeter from './ui/ConfidenceMeter.jsx';
import EmptyState from './ui/EmptyState.jsx';
import styles from './EvidenceView.module.css';

/**
 * Splits rawText into plain segments and interactive highlighted quote spans.
 */
function buildHighlightedSegments(rawText = '', dimensions = []) {
  if (!rawText) return [{ type: 'text', value: '' }];

  const matches = [];
  dimensions.forEach((dim) => {
    const q = (dim.quote || '').trim();
    if (q.length < 4) return;
    const idx = rawText.toLowerCase().indexOf(q.toLowerCase());
    if (idx === -1) return;
    matches.push({
      start: idx,
      end: idx + q.length,
      dimId: dim.id,
      dimName: dim.name,
      status: dim.status,
    });
  });

  // Sort & drop overlapping segments keeping first match
  matches.sort((a, b) => a.start - b.start);
  const nonOverlapping = [];
  let cursor = 0;
  for (const m of matches) {
    if (m.start >= cursor) {
      nonOverlapping.push(m);
      cursor = m.end;
    }
  }

  const segments = [];
  let pos = 0;
  nonOverlapping.forEach((m) => {
    if (m.start > pos) {
      segments.push({ type: 'text', value: rawText.slice(pos, m.start) });
    }
    segments.push({
      type: 'mark',
      value: rawText.slice(m.start, m.end),
      dimId: m.dimId,
      dimName: m.dimName,
      status: m.status,
    });
    pos = m.end;
  });

  if (pos < rawText.length) {
    segments.push({ type: 'text', value: rawText.slice(pos) });
  }
  return segments;
}

export default function EvidenceView({ brief }) {
  const dimensions = brief?.dimensions || [];
  const vagueTerms = brief?.vagueTerms || [];

  const [filter, setFilter] = useState('all');
  const [activeDimId, setActiveDimId] = useState(null);
  const [expandedIds, setExpandedIds] = useState(() =>
    dimensions.slice(0, 3).map((d) => d.id)
  );
  const [sourceEvidence, setSourceEvidence] = useState([]);

  useEffect(() => {
    let active = true;
    if (!brief?.id) {
      setSourceEvidence([]);
      return undefined;
    }
    fetchBriefSourcesApi(brief.id)
      .then((res) => {
        if (active) setSourceEvidence(res.evidence || []);
      })
      .catch(() => {
        if (active) setSourceEvidence([]);
      });
    return () => {
      active = false;
    };
  }, [brief?.id]);

  const filtered = useMemo(() => {
    if (filter === 'all') return dimensions;
    return dimensions.filter((d) => d.status === filter);
  }, [dimensions, filter]);

  const highlightedSegments = useMemo(
    () => buildHighlightedSegments(brief?.rawText, dimensions),
    [brief?.rawText, dimensions]
  );

  const toggleExpand = (id) => {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    setActiveDimId(id);
  };

  const focusDimension = (dimId) => {
    setFilter('all');
    setActiveDimId(dimId);
    setExpandedIds((prev) => (prev.includes(dimId) ? prev : [...prev, dimId]));
    const el = document.getElementById(`evidence-card-${dimId}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const allExpanded =
    filtered.length > 0 && filtered.every((d) => expandedIds.includes(d.id));

  const toggleAll = () => {
    if (allExpanded) {
      setExpandedIds([]);
    } else {
      setExpandedIds(dimensions.map((d) => d.id));
    }
  };

  const counts = {
    all: dimensions.length,
    confirmed: dimensions.filter((d) => d.status === 'confirmed').length,
    unclear: dimensions.filter((d) => d.status === 'unclear').length,
    missing: dimensions.filter((d) => d.status === 'missing').length,
  };

  return (
    <div className={styles.layout}>
      {/* Left: Interactive 10-Dimension Evidence Cards */}
      <div>
        <div className={styles.toolbar}>
          <div className={styles.filterGroup} role="tablist" aria-label="Filter dimensions">
            {[
              { id: 'all', label: `All (${counts.all})` },
              { id: 'confirmed', label: `Confirmed (${counts.confirmed})` },
              { id: 'unclear', label: `Unclear (${counts.unclear})` },
              { id: 'missing', label: `Missing (${counts.missing})` },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={filter === chip.id}
                onClick={() => setFilter(chip.id)}
                className={`${styles.filterBtn} ${
                  filter === chip.id ? styles.filterActive : ''
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <Button
            variant="ghost"
            size="sm"
            icon={allExpanded ? ChevronsDownUp : ChevronsUpDown}
            onClick={toggleAll}
          >
            {allExpanded ? 'Collapse All' : 'Expand All'}
          </Button>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={Sparkles}
            title="No dimensions match this filter"
            description="Great news — or switch back to All to inspect all 10 ORBIT dimensions."
            actionLabel="Show All Dimensions"
            onAction={() => setFilter('all')}
          />
        ) : (
          <div className={styles.cardsList}>
            {filtered.map((dim) => {
              const meta = STATUS_META[dim.status] || STATUS_META.unclear;
              const isExpanded = expandedIds.includes(dim.id);
              const isActive = activeDimId === dim.id;

              return (
                <article
                  id={`evidence-card-${dim.id}`}
                  key={dim.id}
                  className={`${styles.dimCard} ${isActive ? styles.dimCardActive : ''} print-card`}
                >
                  <button
                    type="button"
                    className={styles.dimHeader}
                    onClick={() => toggleExpand(dim.id)}
                    aria-expanded={isExpanded}
                  >
                    <div className={styles.dimHeaderLeft}>
                      <div className={styles.dimTitleRow}>
                        <span className={styles.dimName}>{dim.name}</span>
                        <Badge tone={meta.tone} mono dot>
                          {meta.label}
                        </Badge>
                      </div>
                      <span className={styles.dimPreview}>
                        {dim.extractedValue || 'To Be Confirmed'}
                      </span>
                    </div>

                    <div className={styles.dimHeaderRight}>
                      <ConfidenceMeter
                        score={dim.confidence ?? 0}
                        status={dim.status}
                        compact
                      />
                      {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className={styles.dimBody}>
                      <div>
                        <p
                          className="font-mono"
                          style={{
                            fontSize: 10,
                            letterSpacing: '0.1em',
                            textTransform: 'uppercase',
                            color: 'var(--text-subtle)',
                            marginBottom: 6,
                          }}
                        >
                          Verbatim Supporting Text
                        </p>
                        <div
                          className={`${styles.quoteBox} ${
                            !dim.quote ? styles.quoteEmpty : ''
                          }`}
                        >
                          {dim.quote ? (
                            <>
                              <Quote
                                size={12}
                                style={{ marginRight: 6, verticalAlign: '-2px', opacity: 0.6 }}
                                aria-hidden="true"
                              />
                              “{dim.quote}”
                            </>
                          ) : (
                            'No verbatim quote found in source message — marked "To Be Confirmed" under Zero-Assumption rules.'
                          )}
                        </div>
                      </div>

                      <div>
                        <p
                          className="font-mono"
                          style={{
                            fontSize: 10,
                            letterSpacing: '0.1em',
                            textTransform: 'uppercase',
                            color: 'var(--text-subtle)',
                            marginBottom: 4,
                          }}
                        >
                          Analysis & Confidence
                        </p>
                        <p className={styles.reasonText}>{dim.reasoning}</p>
                        <div style={{ marginTop: 8 }}>
                          <ConfidenceMeter
                            score={dim.confidence ?? 0}
                            status={dim.status}
                          />
                        </div>

                        {(() => {
                          const linked = sourceEvidence.filter(
                            (ev) =>
                              ev.dimensionName.toLowerCase() === dim.name.toLowerCase()
                          );
                          if (linked.length === 0) return null;
                          return (
                            <div style={{ marginTop: 10 }}>
                              <p
                                className="font-mono"
                                style={{
                                  fontSize: 10,
                                  letterSpacing: '0.1em',
                                  textTransform: 'uppercase',
                                  color: 'var(--text-subtle)',
                                  marginBottom: 4,
                                }}
                              >
                                Traced Document / Screenshot Provenance ({linked.length})
                              </p>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                {linked.slice(0, 4).map((ev) => (
                                  <div
                                    key={ev.id}
                                    style={{
                                      fontSize: 12,
                                      padding: '5px 8px',
                                      borderRadius: 'var(--radius-sm)',
                                      background: 'var(--bg-surface-subtle)',
                                      border: '1px solid var(--border-default)',
                                    }}
                                  >
                                    <strong>
                                      {ev.filename}
                                      {ev.pageNumber ? ` · Page ${ev.pageNumber}` : ''}
                                      {ev.screenshotId ? ` · ${ev.screenshotId}` : ''}
                                      {ev.lineReference ? ` · ${ev.lineReference}` : ''}
                                    </strong>
                                    : “{ev.sourceQuote}”
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Highlighted Source Message & Vague Terms */}
      <aside className={styles.sidePane}>
        <div className={`${styles.sourceCard} print-card`}>
          <div className={styles.sourceHead}>
            <span className={styles.sourceTitle}>Original Client Message</span>
            <Badge tone="neutral" mono>
              {brief?.channel || 'Intake'}
            </Badge>
          </div>
          <div className={styles.sourceText}>
            {highlightedSegments.map((seg, idx) =>
              seg.type === 'text' ? (
                <React.Fragment key={idx}>{seg.value}</React.Fragment>
              ) : (
                <button
                  key={idx}
                  type="button"
                  onClick={() => focusDimension(seg.dimId)}
                  title={`Click to highlight "${seg.dimName}"`}
                  className={`evidence-mark ${
                    seg.status === 'confirmed'
                      ? 'evidence-mark-confirmed'
                      : seg.status === 'unclear'
                      ? 'evidence-mark-unclear'
                      : 'evidence-mark-missing'
                  } ${activeDimId === seg.dimId ? 'evidence-mark-active' : ''}`}
                >
                  {seg.value}
                </button>
              )
            )}
          </div>
          <div className={styles.legend}>
            <span className={styles.legendItem}>
              <span
                className={styles.legendSwatch}
                style={{ background: 'var(--confirmed-accent)' }}
              />
              Confirmed quote
            </span>
            <span className={styles.legendItem}>
              <span
                className={styles.legendSwatch}
                style={{ background: 'var(--unclear-accent)' }}
              />
              Unclear phrase
            </span>
            <span className={styles.legendItem}>Click any highlight to focus card</span>
          </div>
        </div>

        <div className={`${styles.sourceCard} print-card`}>
          <div className={styles.sourceHead}>
            <span className={styles.sourceTitle} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={13} style={{ color: 'var(--unclear-accent)' }} />
              Flagged Vague Language ({vagueTerms.length})
            </span>
          </div>
          {vagueTerms.length === 0 ? (
            <div style={{ padding: 16, fontSize: 13, color: 'var(--confirmed-text)' }}>
              Zero vague buzzwords flagged — message wording is crisp and concrete.
            </div>
          ) : (
            <div className={styles.vagueList}>
              {vagueTerms.map((term, i) => (
                <div key={i} className={styles.vagueItem}>
                  <p className={styles.vaguePhrase}>“{term.phrase}”</p>
                  <p className={styles.vagueReason}>{term.reason}</p>
                  {term.suggestion && (
                    <p className={styles.vagueTip}>Fix: {term.suggestion}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {(brief?.pipelineTrace || []).length > 0 && (
          <div className={`${styles.sourceCard} print-card`}>
            <div className={styles.sourceHead}>
              <span className={styles.sourceTitle}>Pipeline Verification Trace</span>
              <Badge tone="confirmed" mono>
                VERIFIED
              </Badge>
            </div>
            <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {brief.pipelineTrace.map((entry, idx) => (
                <div
                  key={idx}
                  style={{
                    fontSize: 12,
                    lineHeight: 1.45,
                    paddingBottom: idx < brief.pipelineTrace.length - 1 ? 8 : 0,
                    borderBottom:
                      idx < brief.pipelineTrace.length - 1
                        ? '1px dashed var(--border-default)'
                        : 'none',
                  }}
                >
                  <span
                    className="font-mono"
                    style={{
                      fontSize: 10.5,
                      fontWeight: 600,
                      color:
                        entry.status === 'adjusted'
                          ? 'var(--unclear-accent)'
                          : 'var(--confirmed-accent)',
                      display: 'block',
                    }}
                  >
                    {entry.step}
                  </span>
                  <span style={{ color: 'var(--text-secondary)' }}>{entry.detail}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
