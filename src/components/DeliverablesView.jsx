import React, { useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import {
  CheckCircle2,
  CheckSquare,
  Circle,
  Copy,
  FileDown,
  Plus,
  Printer,
  Trash2,
} from 'lucide-react';
import Badge from './ui/Badge.jsx';
import Button from './ui/Button.jsx';
import EmptyState from './ui/EmptyState.jsx';
import ProgressBar from './ui/ProgressBar.jsx';
import styles from './DeliverablesView.module.css';

const CATEGORIES = ['Discovery', 'Design', 'Frontend', 'Backend', 'Integration', 'Content', 'QA', 'Launch'];

export default function DeliverablesView({
  brief,
  onUpdateBrief,
  onExportPdf,
  onPrint,
}) {
  const deliverables = brief?.deliverables || [];
  const [filter, setFilter] = useState('all'); // 'all' | 'pending' | 'done'
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('Frontend');
  const [newOwner, setNewOwner] = useState('Engineering');

  const doneCount = deliverables.filter((d) => d.done).length;
  const pct = deliverables.length
    ? Math.round((doneCount / deliverables.length) * 100)
    : 0;

  const filtered = useMemo(() => {
    if (filter === 'pending') return deliverables.filter((d) => !d.done);
    if (filter === 'done') return deliverables.filter((d) => d.done);
    return deliverables;
  }, [deliverables, filter]);

  const toggleItem = (id) => {
    onUpdateBrief?.(brief.id, (curr) => ({
      deliverables: (curr.deliverables || []).map((d) =>
        d.id === id ? { ...d, done: !d.done } : d
      ),
    }));
  };

  const handleAdd = (e) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (title.length < 3) {
      toast.warning('Enter a deliverable description (at least 3 characters).');
      return;
    }
    const item = {
      id: `del-${Date.now()}`,
      title,
      category: newCategory,
      owner: newOwner,
      done: false,
      sourceQuote: '',
    };
    onUpdateBrief?.(brief.id, (curr) => ({
      deliverables: [...(curr.deliverables || []), item],
    }));
    setNewTitle('');
    toast.success('Added deliverable to checklist.');
  };

  const handleDelete = (id) => {
    onUpdateBrief?.(brief.id, (curr) => ({
      deliverables: (curr.deliverables || []).filter((d) => d.id !== id),
    }));
    toast.info('Deliverable removed.');
  };

  const handleCopyChecklist = async () => {
    const md = deliverables
      .map((d) => `- [${d.done ? 'x' : ' '}] ${d.title} (${d.category} · ${d.owner})`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(`## ${brief.title} — Deliverables\n\n${md}`);
      toast.success('Checklist copied as Markdown!');
    } catch {
      toast.error('Clipboard access denied.');
    }
  };

  return (
    <div className={styles.wrapper}>
      <div className={styles.summaryGrid}>
        <div className={`${styles.progressCard} print-card`}>
          <div className={styles.statsRow}>
            <div>
              <p
                className="font-mono"
                style={{
                  fontSize: 10.5,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  color: 'var(--text-muted)',
                  marginBottom: 4,
                }}
              >
                Completion Status
              </p>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                <span className={styles.bigStat}>{pct}%</span>
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  {doneCount} of {deliverables.length} deliverables complete
                </span>
              </div>
            </div>
            <Badge tone={pct === 100 ? 'confirmed' : pct >= 50 ? 'orbit' : 'unclear'} mono dot>
              {pct === 100 ? 'READY' : 'IN PROGRESS'}
            </Badge>
          </div>
          <ProgressBar
            value={doneCount}
            max={Math.max(1, deliverables.length)}
            tone={pct === 100 ? 'confirmed' : 'orbit'}
            size="lg"
          />
        </div>

        <div className={`${styles.exportCard} no-print`}>
          <div>
            <h3 style={{ fontSize: 15, fontWeight: 600 }}>Export Deliverables</h3>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>
              Share this checklist directly with your client or sprint board in one click.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Button variant="primary" size="sm" icon={FileDown} onClick={() => onExportPdf?.(brief)}>
              Export PDF
            </Button>
            <Button variant="secondary" size="sm" icon={Printer} onClick={onPrint}>
              Print
            </Button>
            <Button variant="secondary" size="sm" icon={Copy} onClick={handleCopyChecklist}>
              Copy
            </Button>
          </div>
        </div>
      </div>

      <form onSubmit={handleAdd} className={`${styles.addForm} no-print`}>
        <input
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="Add a custom deliverable item…"
          className={styles.addInput}
          aria-label="New deliverable title"
        />
        <select
          value={newCategory}
          onChange={(e) => setNewCategory(e.target.value)}
          className={styles.addSelect}
          aria-label="Deliverable category"
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={newOwner}
          onChange={(e) => setNewOwner(e.target.value)}
          className={styles.addSelect}
          aria-label="Deliverable owner"
        >
          <option value="Engineering">Engineering</option>
          <option value="Design Team">Design Team</option>
          <option value="Client">Client</option>
          <option value="QA + Client">QA + Client</option>
          <option value="PM + Client">PM + Client</option>
        </select>
        <Button type="submit" variant="ink" size="sm" icon={Plus}>
          Add Item
        </Button>
      </form>

      <div className={`${styles.filterRow} no-print`}>
        <div className={styles.filterChips} role="tablist" aria-label="Filter deliverables">
          {[
            { id: 'all', label: `All (${deliverables.length})` },
            { id: 'pending', label: `Remaining (${deliverables.length - doneCount})` },
            { id: 'done', label: `Completed (${doneCount})` },
          ].map((chip) => (
            <button
              key={chip.id}
              type="button"
              role="tab"
              aria-selected={filter === chip.id}
              onClick={() => setFilter(chip.id)}
              className={`${styles.chip} ${filter === chip.id ? styles.chipActive : ''}`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={CheckSquare}
          title={deliverables.length === 0 ? 'No deliverables yet' : 'No items match this filter'}
          description={
            deliverables.length === 0
              ? 'Add project deliverables above to start tracking completion.'
              : 'Switch filters to view all checklist items.'
          }
          actionLabel={deliverables.length > 0 ? 'Show All Items' : undefined}
          onAction={deliverables.length > 0 ? () => setFilter('all') : undefined}
        />
      ) : (
        <div className={styles.list}>
          {filtered.map((item) => (
            <div
              key={item.id}
              className={`${styles.item} ${item.done ? styles.itemDone : ''} print-card`}
            >
              <button
                type="button"
                className={styles.checkBtn}
                onClick={() => toggleItem(item.id)}
                aria-pressed={item.done}
              >
                {item.done ? (
                  <CheckCircle2 size={20} className={styles.checkIcon} aria-hidden="true" />
                ) : (
                  <Circle size={20} className={styles.checkIcon} aria-hidden="true" />
                )}
                <div className={styles.itemBody}>
                  <span className={styles.itemTitle}>{item.title}</span>
                  <div className={styles.itemMeta}>
                    <Badge tone={item.done ? 'confirmed' : 'neutral'} mono>
                      {item.category}
                    </Badge>
                    <span>Owner: {item.owner}</span>
                    {item.sourceQuote && (
                      <span style={{ fontStyle: 'italic' }}>
                        · “{item.sourceQuote}”
                      </span>
                    )}
                  </div>
                </div>
              </button>

              <Button
                variant="ghost"
                size="icon"
                icon={Trash2}
                className="no-print"
                aria-label={`Remove ${item.title}`}
                onClick={() => handleDelete(item.id)}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
