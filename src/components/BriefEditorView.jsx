import React, { useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import {
  Bold,
  CheckCircle2,
  Code,
  Copy,
  Edit3,
  Eye,
  FileCode2,
  Italic,
  List,
  ListOrdered,
  Loader2,
  Plus,
  Quote,
  Trash2,
} from 'lucide-react';
import { buildBriefMarkdown, countWords } from '../utils/formatters.js';
import Button from './ui/Button.jsx';
import EmptyState from './ui/EmptyState.jsx';
import styles from './BriefEditorView.module.css';

/**
 * Lightweight, safe Markdown renderer (avoids dangerous HTML injection).
 */
function renderInline(text = '') {
  const tokens = text.split(/(\*\*.*?\*\*|\*.*?\*|`.*?`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**')) {
      return <strong key={i}>{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      return <em key={i}>{tok.slice(1, -1)}</em>;
    }
    if (tok.startsWith('`') && tok.endsWith('`')) {
      return (
        <code
          key={i}
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '0.9em',
            background: 'var(--bg-inset)',
            padding: '1px 5px',
            borderRadius: 4,
          }}
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

function SafeMarkdown({ content = '' }) {
  const lines = String(content).split('\n');
  const blocks = [];
  let listItems = [];
  let listType = null;

  const flushList = () => {
    if (!listItems.length) return;
    if (listType === 'ol') {
      blocks.push(
        <ol key={`ol-${blocks.length}`}>
          {listItems.map((it, idx) => (
            <li key={idx}>{renderInline(it)}</li>
          ))}
        </ol>
      );
    } else {
      blocks.push(
        <ul key={`ul-${blocks.length}`}>
          {listItems.map((it, idx) => (
            <li key={idx}>{renderInline(it)}</li>
          ))}
        </ul>
      );
    }
    listItems = [];
    listType = null;
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      return;
    }
    if (/^[-*]\s+/.test(line)) {
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(line.replace(/^[-*]\s+/, ''));
      return;
    }
    if (/^\d+\.\s+/.test(line)) {
      if (listType && listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(line.replace(/^\d+\.\s+/, ''));
      return;
    }
    flushList();
    if (line.startsWith('>')) {
      blocks.push(
        <blockquote key={idx}>{renderInline(line.replace(/^>\s*/, ''))}</blockquote>
      );
    } else if (line.startsWith('#')) {
      blocks.push(
        <h3 key={idx}>{renderInline(line.replace(/^#+\s*/, ''))}</h3>
      );
    } else {
      blocks.push(
        <p key={idx} style={{ marginBottom: 6 }}>
          {renderInline(line)}
        </p>
      );
    }
  });
  flushList();

  return <div className={styles.previewArea}>{blocks}</div>;
}

export default function BriefEditorView({ brief, saveState = 'idle', onUpdateBrief }) {
  const [viewMode, setViewMode] = useState('edit'); // 'edit' | 'preview' | 'markdown'
  const sections = brief?.briefSections || [];
  const textareaRefs = useRef({});

  const fullMarkdown = useMemo(() => buildBriefMarkdown(brief), [brief]);
  const totalWords = useMemo(
    () =>
      countWords(brief?.summary) +
      sections.reduce((acc, s) => acc + countWords(s.content), 0),
    [brief?.summary, sections]
  );

  const updateSection = (id, patch) => {
    onUpdateBrief?.(brief.id, (curr) => ({
      briefSections: (curr.briefSections || []).map((s) =>
        s.id === id ? { ...s, ...patch } : s
      ),
    }));
  };

  const addSection = () => {
    const newSec = {
      id: `sec-${Date.now()}`,
      title: 'New Brief Section',
      content: '- Add key confirmed scope details here.',
    };
    onUpdateBrief?.(brief.id, (curr) => ({
      briefSections: [...(curr.briefSections || []), newSec],
    }));
    toast.success('Added new brief section.');
  };

  const removeSection = (id) => {
    onUpdateBrief?.(brief.id, (curr) => ({
      briefSections: (curr.briefSections || []).filter((s) => s.id !== id),
    }));
    toast.info('Section removed.');
  };

  const applyFormat = (section, token) => {
    const el = textareaRefs.current[section.id];
    const value = section.content || '';
    if (!el) return;

    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || 'text';

    let replacement = selected;
    if (token === 'bold') replacement = `**${selected}**`;
    if (token === 'italic') replacement = `*${selected}*`;
    if (token === 'code') replacement = `\`${selected}\``;
    if (token === 'bullet') replacement = `\n- ${selected}`;
    if (token === 'ordered') replacement = `\n1. ${selected}`;
    if (token === 'quote') replacement = `\n> ${selected}`;

    const next = value.slice(0, start) + replacement + value.slice(end);
    updateSection(section.id, { content: next });
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start, start + replacement.length);
    }, 0);
  };

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(fullMarkdown);
      toast.success('Copied full Markdown brief to clipboard!');
    } catch {
      toast.error('Clipboard access denied. Select text manually.');
    }
  };

  return (
    <div className={styles.wrapper}>
      <div className={`${styles.topBar} no-print`}>
        <div className={styles.modeSwitch} role="tablist" aria-label="Brief editor mode">
          {[
            { id: 'edit', label: 'Edit', icon: Edit3 },
            { id: 'preview', label: 'Preview', icon: Eye },
            { id: 'markdown', label: 'Markdown', icon: FileCode2 },
          ].map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={viewMode === m.id}
                onClick={() => setViewMode(m.id)}
                className={`${styles.modeBtn} ${viewMode === m.id ? styles.modeActive : ''}`}
              >
                <Icon size={14} aria-hidden="true" />
                {m.label}
              </button>
            );
          })}
        </div>

        <div className={styles.topRight}>
          <span className={styles.saveIndicator} aria-live="polite">
            {saveState === 'saving' ? (
              <>
                <Loader2 size={13} className="animate-spin" /> Saving…
              </>
            ) : saveState === 'saved' ? (
              <>
                <CheckCircle2 size={13} style={{ color: 'var(--confirmed-accent)' }} /> Saved
              </>
            ) : (
              `${totalWords} words · Auto-save on`
            )}
          </span>

          <Button variant="secondary" size="sm" icon={Copy} onClick={handleCopyMarkdown}>
            Copy Markdown
          </Button>
          <Button variant="primary" size="sm" icon={Plus} onClick={addSection}>
            Add Section
          </Button>
        </div>
      </div>

      {viewMode === 'markdown' ? (
        <div className={`${styles.markdownBox} print-card`}>
          <pre className={styles.markdownPre}>{fullMarkdown}</pre>
        </div>
      ) : (
        <>
          <div className={`${styles.summaryCard} print-card`}>
            <label htmlFor="brief-title-input" className={styles.inlineLabel}>
              Project Title (Click to edit inline)
            </label>
            <input
              id="brief-title-input"
              type="text"
              value={brief?.title || ''}
              onChange={(e) => onUpdateBrief?.(brief.id, { title: e.target.value })}
              className={styles.titleInput}
              placeholder="Project brief title"
            />
            <label htmlFor="brief-summary-input" className={styles.inlineLabel}>
              Executive Summary
            </label>
            {viewMode === 'preview' ? (
              <SafeMarkdown content={brief?.summary || ''} />
            ) : (
              <textarea
                id="brief-summary-input"
                value={brief?.summary || ''}
                onChange={(e) => onUpdateBrief?.(brief.id, { summary: e.target.value })}
                className={styles.summaryTextarea}
                placeholder="Write a crisp executive summary…"
              />
            )}
          </div>

          {sections.length === 0 ? (
            <EmptyState
              icon={Edit3}
              title="No brief sections yet"
              description="Add structured sections for scope, budget, milestones, or acceptance criteria."
              actionLabel="Add First Section"
              onAction={addSection}
            />
          ) : (
            <div className={styles.sectionsList}>
              {sections.map((section) => (
                <article key={section.id} className={`${styles.sectionCard} print-card`}>
                  <div className={styles.sectionHead}>
                    <input
                      type="text"
                      value={section.title}
                      aria-label={`Section title: ${section.title}`}
                      onChange={(e) => updateSection(section.id, { title: e.target.value })}
                      className={styles.secTitleInput}
                    />

                    {viewMode === 'edit' && (
                      <div className={`${styles.formatToolbar} no-print`}>
                        {[
                          { key: 'bold', icon: Bold, title: 'Bold (**text**)' },
                          { key: 'italic', icon: Italic, title: 'Italic (*text*)' },
                          { key: 'code', icon: Code, title: 'Inline code' },
                          { key: 'bullet', icon: List, title: 'Bullet list' },
                          { key: 'ordered', icon: ListOrdered, title: 'Numbered list' },
                          { key: 'quote', icon: Quote, title: 'Blockquote' },
                        ].map((tool) => {
                          const Icon = tool.icon;
                          return (
                            <button
                              key={tool.key}
                              type="button"
                              title={tool.title}
                              aria-label={tool.title}
                              className={styles.fmtBtn}
                              onClick={() => applyFormat(section, tool.key)}
                            >
                              <Icon size={14} />
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          title="Delete section"
                          aria-label={`Delete section ${section.title}`}
                          className={styles.fmtBtn}
                          style={{ color: 'var(--missing-accent)' }}
                          onClick={() => removeSection(section.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>

                  {viewMode === 'preview' ? (
                    <SafeMarkdown content={section.content} />
                  ) : (
                    <textarea
                      ref={(el) => {
                        textareaRefs.current[section.id] = el;
                      }}
                      value={section.content}
                      onChange={(e) => updateSection(section.id, { content: e.target.value })}
                      aria-label={`Content for ${section.title}`}
                      className={`${styles.editorArea} ${styles.editorMono}`}
                      placeholder="Supports Markdown: **bold**, *italic*, - bullets, > quotes…"
                    />
                  )}
                </article>
              ))}
            </div>
          )}

          {viewMode === 'edit' && (
            <Button
              variant="secondary"
              size="sm"
              icon={Plus}
              onClick={addSection}
              className={`${styles.addSectionBtn} no-print`}
            >
              Add Another Section
            </Button>
          )}
        </>
      )}
    </div>
  );
}
