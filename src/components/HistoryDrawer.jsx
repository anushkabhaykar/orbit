import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  History,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import Badge from './ui/Badge.jsx';
import Button from './ui/Button.jsx';
import EmptyState from './ui/EmptyState.jsx';
import {
  formatClarityBand,
  formatRelativeTime,
  truncateText,
} from '../utils/formatters.js';
import styles from './HistoryDrawer.module.css';

export default function HistoryDrawer({
  open = false,
  items = [],
  activeBriefId = null,
  onClose,
  onRestore,
  onDelete,
  onNewRequest,
}) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        (item.title || '').toLowerCase().includes(q) ||
        (item.channel || '').toLowerCase().includes(q) ||
        (item.rawText || '').toLowerCase().includes(q) ||
        (item.summary || '').toLowerCase().includes(q)
    );
  }, [items, query]);

  if (!open) return null;

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label="Analysis history drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className={styles.drawer}>
        <div className={styles.header}>
          <div className={styles.titleWrap}>
            <h2 className={styles.title}>Analysis History</h2>
            <p className={styles.subtitle}>
              {items.length} saved brief{items.length === 1 ? '' : 's'} in LocalStorage
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            icon={X}
            onClick={onClose}
            aria-label="Close history drawer"
          />
        </div>

        <div className={styles.searchWrap}>
          <div className={styles.searchBox}>
            <Search size={15} className={styles.searchIcon} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by project, channel, or keyword…"
              className={styles.searchInput}
              aria-label="Search saved analyses"
              autoFocus
            />
            {query && (
              <button
                type="button"
                className={styles.clearBtn}
                onClick={() => setQuery('')}
                aria-label="Clear search query"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <div className={styles.list}>
          {items.length === 0 ? (
            <EmptyState
              icon={History}
              title="No saved analyses yet"
              description="Analyze your first client message to automatically save and restore it here anytime."
              actionLabel="Start New Analysis"
              onAction={() => {
                onClose?.();
                onNewRequest?.();
              }}
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={Search}
              title="No matching briefs"
              description={`No saved analysis matches "${query}". Try a different keyword or clear the search.`}
              actionLabel="Clear Search"
              onAction={() => setQuery('')}
            />
          ) : (
            filtered.map((item) => {
              const isActive = item.id === activeBriefId;
              const band = formatClarityBand(item.clarityScore);
              const openQ = (item.questions || []).filter((q) => q.status !== 'resolved').length;

              return (
                <article
                  key={item.id}
                  className={`${styles.item} ${isActive ? styles.itemActive : ''}`}
                >
                  <div className={styles.itemTop}>
                    <Badge tone="neutral" mono>
                      {item.channel || 'Intake'}
                    </Badge>
                    <Badge tone={band.tone} mono dot>
                      {item.clarityScore ?? 0}%
                    </Badge>
                  </div>

                  <button
                    type="button"
                    className={styles.itemTitle}
                    onClick={() => onRestore?.(item.id)}
                  >
                    {item.title || 'Untitled Project Brief'}
                  </button>

                  <p className={styles.itemSnippet}>
                    {truncateText(item.summary || item.rawText, 120)}
                  </p>

                  <div className={styles.itemMeta}>
                    <span className={styles.itemTime}>
                      <Clock size={11} aria-hidden="true" />
                      {formatRelativeTime(item.updatedAt)} · {openQ} open Q
                    </span>

                    <div className={styles.itemActions}>
                      <Button
                        variant={isActive ? 'primary' : 'secondary'}
                        size="sm"
                        icon={RotateCcw}
                        onClick={() => onRestore?.(item.id)}
                      >
                        {isActive ? 'Active' : 'Restore'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        icon={Trash2}
                        aria-label={`Delete ${item.title}`}
                        title="Delete saved analysis"
                        onClick={() => onDelete?.(item.id)}
                      />
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>

        <div className={styles.footer}>
          <span>Auto-persisted up to 30 briefs</span>
          <span className="font-mono">ESC to close</span>
        </div>
      </div>
    </div>
  );
}
