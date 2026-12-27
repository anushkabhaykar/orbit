import React, { useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import {
  Check,
  CheckCircle2,
  Copy,
  Edit2,
  HelpCircle,
  RotateCcw,
  Save,
  Send,
  X,
} from 'lucide-react';
import { PRIORITY_META } from '../data/constants.js';
import { formatQuestionsForCopy } from '../utils/formatters.js';
import { validateQuestionText } from '../utils/validators.js';
import Badge from './ui/Badge.jsx';
import Button from './ui/Button.jsx';
import ClientPortalManager from './ClientPortalManager.jsx';
import EmptyState from './ui/EmptyState.jsx';
import ProgressBar from './ui/ProgressBar.jsx';
import styles from './QuestionsView.module.css';

const PRIORITY_ORDER = ['high', 'medium', 'low'];

export default function QuestionsView({
  brief,
  onUpdateBrief,
  onResolveQuestion,
}) {
  const questions = brief?.questions || [];

  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [answerDrafts, setAnswerDrafts] = useState({});
  const [copiedId, setCopiedId] = useState(null);

  const grouped = useMemo(
    () =>
      PRIORITY_ORDER.map((key) => ({
        meta: PRIORITY_META[key],
        items: questions.filter((q) => (q.priority || 'medium') === key),
      })).filter((g) => g.items.length > 0),
    [questions]
  );

  const resolvedCount = questions.filter((q) => q.status === 'resolved').length;
  const openQuestions = questions.filter((q) => q.status !== 'resolved');

  const handleCopyText = async (text, id = 'all') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success(id === 'all' ? 'Copied all open questions!' : 'Question copied!');
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      toast.error('Clipboard access denied.');
    }
  };

  const startEdit = (q) => {
    setEditingId(q.id);
    setEditDraft(q.text);
  };

  const saveEdit = (qId) => {
    const err = validateQuestionText(editDraft);
    if (err) {
      toast.warning(err);
      return;
    }
    onUpdateBrief?.(brief.id, (curr) => ({
      questions: (curr.questions || []).map((q) =>
        q.id === qId ? { ...q, text: editDraft.trim() } : q
      ),
    }));
    setEditingId(null);
    toast.success('Updated question text.');
  };

  const handleResolveSubmit = (q) => {
    const reply = (answerDrafts[q.id] || '').trim();
    if (!reply) {
      toast.warning('Enter the client reply before resolving.');
      return;
    }
    onResolveQuestion?.(brief.id, q.id, { answer: reply, status: 'resolved' });
    setAnswerDrafts((prev) => ({ ...prev, [q.id]: '' }));
  };

  const handleReopen = (q) => {
    onResolveQuestion?.(brief.id, q.id, { answer: '', status: 'open' });
  };

  if (questions.length === 0) {
    return (
      <EmptyState
        icon={HelpCircle}
        title="No open client questions"
        description="Every requirement dimension looks solid — this brief is ready to quote and build."
      />
    );
  }

  return (
    <div className={styles.wrapper}>
      <ClientPortalManager brief={brief} />

      <div className={styles.topBar}>
        <div className={styles.summaryLeft}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 className={styles.summaryTitle}>
              Client Clarification Queue ({resolvedCount}/{questions.length} resolved)
            </h2>
            <Badge tone={openQuestions.length === 0 ? 'confirmed' : 'unclear'} mono dot>
              {openQuestions.length === 0 ? 'ALL CLEAR' : `${openQuestions.length} OPEN`}
            </Badge>
          </div>
          <p className={styles.summarySub}>
            Log a client’s reply below to run <code>resolveQuestionAnalysis()</code> and dynamically boost the brief clarity score.
          </p>
          <ProgressBar
            value={resolvedCount}
            max={questions.length}
            tone={openQuestions.length === 0 ? 'confirmed' : 'orbit'}
            size="sm"
          />
        </div>

        <Button
          variant="primary"
          size="sm"
          icon={copiedId === 'all' ? Check : Copy}
          disabled={openQuestions.length === 0}
          className="no-print"
          onClick={() =>
            handleCopyText(
              formatQuestionsForCopy(brief.title, openQuestions),
              'all'
            )
          }
        >
          {copiedId === 'all' ? 'Copied!' : `Copy All Open (${openQuestions.length})`}
        </Button>
      </div>

      {grouped.map(({ meta, items }) => (
        <section key={meta.key} className={styles.group}>
          <div className={styles.groupHeader}>
            <div className={styles.groupTitleWrap}>
              <Badge tone={meta.tone} mono>
                {meta.code}
              </Badge>
              <h3 className={styles.groupTitle}>{meta.label}</h3>
            </div>
            <span className={styles.groupSub}>{meta.subtitle}</span>
          </div>

          {items.map((q) => {
            const isResolved = q.status === 'resolved';
            const isEditing = editingId === q.id;

            return (
              <article
                key={q.id}
                className={`${styles.qCard} ${isResolved ? styles.qResolved : ''} print-card`}
              >
                <div className={styles.qTop}>
                  <div className={styles.qBadges}>
                    <Badge tone="neutral" mono>
                      {q.dimension}
                    </Badge>
                    {isResolved && (
                      <Badge tone="confirmed" mono dot>
                        Resolved
                      </Badge>
                    )}
                  </div>

                  <div className={`${styles.qActions} no-print`}>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={copiedId === q.id ? Check : Copy}
                      onClick={() => handleCopyText(q.text, q.id)}
                      aria-label="Copy question"
                    >
                      {copiedId === q.id ? 'Copied' : 'Copy'}
                    </Button>
                    {!isEditing && (
                      <Button
                        variant="ghost"
                        size="icon"
                        icon={Edit2}
                        onClick={() => startEdit(q)}
                        aria-label="Edit question text"
                        title="Edit question"
                      />
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <textarea
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      rows={2}
                      className={styles.editInput}
                      aria-label="Edit question text"
                      autoFocus
                    />
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={X}
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        icon={Save}
                        onClick={() => saveEdit(q.id)}
                      >
                        Save Question
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className={styles.qText}>{q.text}</p>
                )}

                {q.whyItMatters && (
                  <p className={styles.qWhy}>Why it matters: {q.whyItMatters}</p>
                )}

                <div className={styles.answerBox}>
                  {isResolved ? (
                    <div className={styles.resolvedReply}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                        <CheckCircle2
                          size={16}
                          style={{ color: 'var(--confirmed-accent)', flexShrink: 0, marginTop: 2 }}
                        />
                        <div>
                          <span
                            className="font-mono"
                            style={{ fontSize: 10, color: 'var(--confirmed-text)', display: 'block' }}
                          >
                            CONFIRMED CLIENT REPLY
                          </span>
                          <span>{q.answer}</span>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={RotateCcw}
                        className="no-print"
                        onClick={() => handleReopen(q)}
                      >
                        Reopen
                      </Button>
                    </div>
                  ) : (
                    <div className="no-print" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <input
                        type="text"
                        value={answerDrafts[q.id] || ''}
                        onChange={(e) =>
                          setAnswerDrafts((prev) => ({
                            ...prev,
                            [q.id]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleResolveSubmit(q);
                        }}
                        placeholder="Paste client reply to resolve dynamically…"
                        className={styles.answerInput}
                        style={{ flex: 1, minWidth: 220 }}
                        aria-label={`Client reply for ${q.dimension}`}
                      />
                      <Button
                        variant="primary"
                        size="sm"
                        icon={Send}
                        onClick={() => handleResolveSubmit(q)}
                      >
                        Resolve
                      </Button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      ))}
    </div>
  );
}
