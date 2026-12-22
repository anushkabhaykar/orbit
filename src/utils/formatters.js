/**
 * ORBIT Formatter Utilities
 * Pure, reusable formatting helpers for dates, clarity scores, text, and exports.
 */

export function formatDate(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatRelativeTime(isoString) {
  if (!isoString) return 'Just now';
  const now = Date.now();
  const then = new Date(isoString).getTime();
  if (Number.isNaN(then)) return 'Just now';
  const diffSec = Math.round((now - then) / 1000);
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return formatDate(isoString);
}

export function formatPercent(value) {
  const num = Number(value);
  if (Number.isNaN(num)) return '0%';
  return `${Math.max(0, Math.min(100, Math.round(num)))}%`;
}

export function formatConfidenceLabel(score) {
  const n = Number(score) || 0;
  if (n >= 80) return 'High';
  if (n >= 45) return 'Medium';
  return 'Low';
}

export function formatClarityBand(score) {
  const n = Number(score) || 0;
  if (n >= 80) return { label: 'Ready to Build', tone: 'confirmed' };
  if (n >= 55) return { label: 'Needs Clarification', tone: 'unclear' };
  return { label: 'High Risk / Vague', tone: 'missing' };
}

export function truncateText(str, max = 90) {
  const clean = String(str || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function countWords(str) {
  const clean = String(str || '').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).length;
}

export function slugify(str) {
  return String(str || 'orbit-brief')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 60) || 'orbit-brief';
}

/**
 * Converts minimal markdown syntax to plain text for previews / PDF exports.
 */
export function stripMarkdown(md = '') {
  return String(md)
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`(.*?)`/g, '$1')
    .replace(/^#+\s*/gm, '')
    .replace(/^>\s*/gm, 'Note: ')
    .trim();
}

/**
 * Builds a shareable plain-text email/message block from a list of questions.
 */
export function formatQuestionsForCopy(briefTitle, questions = []) {
  if (!questions.length) return '';
  const header = `Hi team,\n\nBefore we finalize the scope for "${briefTitle || 'your project'}", could you please clarify the following?\n`;
  const lines = questions.map((q, i) => {
    const tag = q.priority === 'high' ? '[P0]' : q.priority === 'medium' ? '[P1]' : '[P2]';
    return `${i + 1}. ${tag} ${q.text}`;
  });
  return `${header}\n${lines.join('\n')}\n\nThank you!\nSent via ORBIT Brief Clarity Engine`;
}

/**
 * Converts structured brief sections into a single Markdown document.
 */
export function buildBriefMarkdown(brief) {
  if (!brief) return '';
  const header = [
    `# ${brief.title || 'Project Brief'}`,
    '',
    `- **Channel:** ${brief.channel || 'Unknown'}`,
    `- **Clarity Score:** ${brief.clarityScore ?? 0}%`,
    `- **Updated:** ${formatDate(brief.updatedAt)}`,
    '',
    `## Executive Summary`,
    brief.summary || 'No summary provided.',
    '',
  ];

  const sections = (brief.briefSections || []).flatMap((s) => [
    `## ${s.title}`,
    s.content || '',
    '',
  ]);

  const checklist = (brief.deliverables || []).length
    ? [
        '## Deliverables Checklist',
        ...brief.deliverables.map(
          (d) => `- [${d.done ? 'x' : ' '}] ${d.title} *(${d.category} · ${d.owner})*`
        ),
        '',
      ]
    : [];

  return [...header, ...sections, ...checklist].join('\n');
}
