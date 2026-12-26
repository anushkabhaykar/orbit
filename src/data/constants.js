/**
 * ORBIT Shared Constants & UI Metadata
 */

export const CHANNELS = ['WhatsApp', 'Email', 'Slack', 'Teams', 'Notes'];

export const TEN_DIMENSIONS = [
  'Channel',
  'Pages / Screens',
  'Required Features',
  'Design Expectations',
  'Content Provider',
  'Budget Range',
  'Deadline',
  'Hosting & Domain',
  'Revisions',
  'Acceptance Criteria',
];

export const PIPELINE_STAGES = [
  {
    id: 0,
    code: '01',
    title: 'Input Capture',
    label: 'Validating input & preserving raw source text',
  },
  {
    id: 1,
    code: '02',
    title: 'Requirement Extraction',
    label: 'Extracting explicit requirements across 10 dimensions',
  },
  {
    id: 2,
    code: '03',
    title: 'Ambiguity Scan',
    label: 'Flagging vague terms & missing scope decisions',
  },
  {
    id: 3,
    code: '04',
    title: 'Quote Verification',
    label: 'Verifying verbatim source quotes & confidence scores',
  },
  {
    id: 4,
    code: '05',
    title: 'Brief Synthesis',
    label: 'Drafting brief, checklist & prioritized client questions',
  },
];

export const WORKSPACE_TABS = [
  {
    id: 'evidence',
    label: 'Evidence Map',
    shortLabel: 'Evidence',
    description: '10 dimensions linked to verbatim client quotes',
  },
  {
    id: 'brief',
    label: 'Brief Editor',
    shortLabel: 'Brief',
    description: 'Editable structured project brief & Markdown view',
  },
  {
    id: 'deliverables',
    label: 'Deliverables',
    shortLabel: 'Checklist',
    description: 'Actionable checklist & scope completion tracker',
  },
  {
    id: 'questions',
    label: 'Client Questions',
    shortLabel: 'Questions',
    description: 'Prioritized questions with live resolution',
  },
];

export const PRIORITY_META = {
  high: {
    key: 'high',
    code: 'P0',
    label: 'Critical Blockers',
    subtitle: 'Resolve before quoting or starting development',
    tone: 'missing',
  },
  medium: {
    key: 'medium',
    code: 'P1',
    label: 'Important Clarifications',
    subtitle: 'Confirm before design lock or sprint 1',
    tone: 'unclear',
  },
  low: {
    key: 'low',
    code: 'P2',
    label: 'Nice-to-Know Details',
    subtitle: 'Can be aligned during kick-off call',
    tone: 'orbit',
  },
};

export const STATUS_META = {
  confirmed: {
    key: 'confirmed',
    label: 'Confirmed',
    tone: 'confirmed',
  },
  unclear: {
    key: 'unclear',
    label: 'Unclear',
    tone: 'unclear',
  },
  missing: {
    key: 'missing',
    label: 'To Be Confirmed',
    tone: 'missing',
  },
};

export const DEFAULT_THEME = 'light';

export const STORAGE_KEYS = {
  BRIEFS: 'orbit_saved_briefs_v1',
  THEME: 'orbit_theme_v1',
  ACTIVE_ID: 'orbit_active_brief_id_v1',
  SIDEBAR_COLLAPSED: 'orbit_sidebar_collapsed_v1',
};

export const MAX_REQUEST_CHARS = 15000;
export const MIN_REQUEST_CHARS = 5;
export const MAX_SAVED_BRIEFS = 30;
