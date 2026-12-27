import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  MessageSquareText,
  Send,
} from 'lucide-react';
import { PRIORITY_META } from '../data/constants.js';
import {
  fetchPublicClientPortal,
  submitPublicClientAnswer,
} from '../services/apiClient.js';
import { formatDateTime } from '../utils/formatters.js';
import { OrbitLogo } from '../components/Navbar.jsx';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import SkeletonLoader from '../components/ui/SkeletonLoader.jsx';

const QUICK_ANSWERS_BY_DIM = {
  'Budget Range': ['$3,000 – $5,000', '$5,000 – $10,000', '₹50,000 – ₹1,00,000'],
  Deadline: ['Within 4 weeks', 'End of next month', 'Fixed launch date TBD'],
  'Hosting & Domain': ['Vercel + existing domain', 'AWS / Cloud VM', 'Managed hosting needed'],
  Revisions: ['2 structured rounds', '3 structured rounds', 'Weekly sprint sign-offs'],
  'Content Provider': ['Client will supply copy & images', 'Agency to draft initial copy'],
  'Acceptance Criteria': ['Mobile + Desktop responsive & QA pass', 'Lighthouse 90+ & cross-browser QA'],
};

export default function ClientReplyPage() {
  const { token } = useParams();
  const [portal, setPortal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [submittingId, setSubmittingId] = useState(null);
  const [feedbackByQ, setFeedbackByQ] = useState({});

  const loadPortal = useCallback(async () => {
    if (!token) {
      setError('Missing clarification link token.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchPublicClientPortal(token);
      setPortal(data);
      const initialDrafts = {};
      (data.questions || []).forEach((q) => {
        if (q.answer) initialDrafts[q.id] = q.answer;
      });
      setDrafts(initialDrafts);
    } catch (err) {
      setError(err?.message || 'This clarification link is invalid or has expired.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  const handleSubmitAnswer = async (q) => {
    const answer = (drafts[q.id] || '').trim();
    if (answer.length < 2) {
      setFeedbackByQ((prev) => ({
        ...prev,
        [q.id]: { tone: 'error', text: 'Please enter a response (at least 2 characters).' },
      }));
      return;
    }

    setSubmittingId(q.id);
    setFeedbackByQ((prev) => ({ ...prev, [q.id]: null }));
    try {
      const res = await submitPublicClientAnswer(token, {
        questionId: q.id,
        answer,
      });

      if (res.question) {
        setPortal((prev) =>
          prev
            ? {
                ...prev,
                questions: (prev.questions || []).map((item) =>
                  item.id === q.id ? res.question : item
                ),
              }
            : prev
        );
      }

      setFeedbackByQ((prev) => ({
        ...prev,
        [q.id]: {
          tone:
            res.analysisStatus === 'needs_review' || res.analysisStatus === 'pending_ai'
              ? 'pending'
              : 'ok',
          text: res.duplicate
            ? 'Your identical response is already recorded.'
            : res.analysisStatus === 'needs_review'
            ? 'Your reply was saved, though it looks brief or ambiguous — the PM may follow up to confirm scope details.'
            : res.analysisStatus === 'pending_ai'
            ? 'Your reply was saved safely. Scope recalculation is pending AI availability.'
            : 'Thank you! Your clarification has been saved to the project brief.',
        },
      }));
    } catch (err) {
      setFeedbackByQ((prev) => ({
        ...prev,
        [q.id]: {
          tone: 'error',
          text: err?.message || 'Failed to submit answer. Please try again.',
        },
      }));
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div
      className="orbit-grid-bg"
      style={{
        minHeight: '100vh',
        background: 'var(--bg-page)',
        color: 'var(--text-primary)',
        paddingBottom: 56,
      }}
    >
      <header
        style={{
          height: 64,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 24px',
          background: 'var(--bg-header)',
          borderBottom: '1px solid var(--border-default)',
          backdropFilter: 'blur(12px)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <OrbitLogo className="w-8 h-8" style={{ width: 32, height: 32 }} />
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>ORBIT Client Portal</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              SCOPE CLARIFICATION REQUEST
            </div>
          </div>
        </div>
        <Badge tone="orbit" mono>NO ACCOUNT REQUIRED</Badge>
      </header>

      <main style={{ maxWidth: 780, margin: '32px auto 0', padding: '0 20px' }}>
        {loading ? (
          <SkeletonLoader variant="cards" count={3} />
        ) : error ? (
          <div
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--missing-border)',
              borderRadius: 'var(--radius-xl)',
              padding: 32,
              textAlign: 'center',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <AlertCircle size={32} style={{ color: 'var(--missing-accent)', margin: '0 auto 12px' }} />
            <h1 style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>
              Clarification Link Unavailable
            </h1>
            <p style={{ fontSize: 14, color: 'var(--text-muted)' }}>{error}</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <section
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-xl)',
                padding: 24,
                boxShadow: 'var(--shadow-card)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <Badge tone="orbit" mono>PROJECT BRIEF CLARIFICATION</Badge>
                  <h1 style={{ fontSize: 24, fontWeight: 700, marginTop: 10 }}>
                    {portal.projectName}
                  </h1>
                  {portal.clientLabel && (
                    <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
                      Prepared for: <strong>{portal.clientLabel}</strong>
                    </p>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Clock size={14} />
                  <span>Link valid until {formatDateTime(portal.expiresAt)}</span>
                </div>
              </div>

              {portal.briefContext && (
                <div
                  style={{
                    marginTop: 14,
                    padding: 14,
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-surface-subtle)',
                    border: '1px solid var(--border-default)',
                    fontSize: 13.5,
                    color: 'var(--text-secondary)',
                  }}
                >
                  {portal.briefContext}
                </div>
              )}
            </section>

            {(portal.questions || []).map((q, idx) => {
              const pMeta = PRIORITY_META[q.priority || 'medium'] || PRIORITY_META.medium;
              const chips = QUICK_ANSWERS_BY_DIM[q.dimension] || [];
              const fb = feedbackByQ[q.id];
              const isResolved = q.status === 'resolved' && q.answer;

              return (
                <section
                  key={q.id}
                  style={{
                    background: 'var(--bg-surface)',
                    border: `1px solid ${isResolved ? 'var(--confirmed-border)' : 'var(--border-default)'}`,
                    borderRadius: 'var(--radius-lg)',
                    padding: 20,
                    boxShadow: 'var(--shadow-card)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Badge tone={pMeta.tone} mono>{pMeta.code}</Badge>
                      <Badge tone="neutral" mono>{q.dimension || 'Scope'}</Badge>
                    </div>
                    {isResolved ? (
                      <Badge tone="confirmed" mono dot>ANSWERED</Badge>
                    ) : q.status === 'needs_review' ? (
                      <Badge tone="unclear" mono dot>NEEDS REVIEW</Badge>
                    ) : null}
                  </div>

                  <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
                    {idx + 1}. {q.text}
                  </h2>
                  {q.whyItMatters && (
                    <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>
                      <MessageSquareText size={13} style={{ display: 'inline', marginRight: 5 }} />
                      Why this matters: {q.whyItMatters}
                    </p>
                  )}

                  {chips.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                      {chips.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() =>
                            setDrafts((prev) => ({ ...prev, [q.id]: chip }))
                          }
                          style={{
                            padding: '5px 10px',
                            borderRadius: 9999,
                            border: '1px solid var(--border-default)',
                            background: 'var(--bg-surface-subtle)',
                            fontSize: 12,
                            color: 'var(--text-secondary)',
                            cursor: 'pointer',
                          }}
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  )}

                  <textarea
                    rows={3}
                    value={drafts[q.id] || ''}
                    onChange={(e) =>
                      setDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
                    }
                    placeholder="Type your clarification response here..."
                    aria-label={`Response for question ${idx + 1}`}
                    style={{
                      width: '100%',
                      padding: 12,
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-default)',
                      background: 'var(--bg-surface-subtle)',
                      fontSize: 13.5,
                      color: 'var(--text-primary)',
                      marginBottom: 10,
                    }}
                  />

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ flex: 1 }}>
                      {fb && (
                        <p
                          style={{
                            fontSize: 12.5,
                            color:
                              fb.tone === 'error'
                                ? 'var(--missing-text)'
                                : fb.tone === 'pending'
                                ? 'var(--unclear-text)'
                                : 'var(--confirmed-text)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          <CheckCircle2 size={14} />
                          <span>{fb.text}</span>
                        </p>
                      )}
                    </div>

                    <Button
                      variant="primary"
                      size="sm"
                      icon={Send}
                      loading={submittingId === q.id}
                      onClick={() => handleSubmitAnswer(q)}
                    >
                      {isResolved ? 'Update Reply' : 'Submit Reply'}
                    </Button>
                  </div>
                </section>
              );
            })}

            {(portal.questions || []).length > 1 && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  paddingTop: 4,
                }}
              >
                <Button
                  variant="primary"
                  size="md"
                  icon={Send}
                  loading={submittingId === '__batch__'}
                  onClick={async () => {
                    const targets = (portal.questions || []).filter(
                      (q) => (drafts[q.id] || '').trim().length >= 2 && q.answer !== (drafts[q.id] || '').trim()
                    );
                    if (targets.length === 0) {
                      setFeedbackByQ((prev) => ({ ...prev }));
                      return;
                    }
                    setSubmittingId('__batch__');
                    try {
                      for (const q of targets) {
                        await handleSubmitAnswer(q);
                      }
                    } finally {
                      setSubmittingId(null);
                    }
                  }}
                >
                  Submit All Drafted Replies
                </Button>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
