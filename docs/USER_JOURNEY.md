# ORBIT — Member 6 (Frontend Work/UI) User Journey & Page Architecture

## 1. End-to-End User Journey

```
[Intake / New Request]
   │  Paste WhatsApp/Email/Slack/Teams/Notes message OR upload screenshot
   │  OR click a 1-click sample request
   ▼
[Client Validation Banner]
   │  Checks empty / <5 chars / >15,000 chars / invalid image MIME type
   ▼
[PipelineLoader — 5-Stage Animated Analysis]
   │  01 Validate input & preserve raw source text
   │  02 Extract explicit requirements across 10 dimensions
   │  03 Flag vague terms & missing scope decisions
   │  04 Verify verbatim source quotes & confidence
   │  05 Draft brief, checklist & prioritized questions
   │  (Supports error recovery: retry, fallback to local engine, or return to intake)
   ▼
[WorkspaceView — Dashboard Shell]
   ├── Collapsible Sidebar (Desktop & Mobile Drawer)
   │     ├── Overview / Intake
   │     ├── Evidence Map
   │     ├── Brief Editor
   │     ├── Deliverables
   │     ├── Client Questions
   │     └── Quick Actions: Export PDF, Print, History Drawer, New Request
   ├── Persistent Header (Navbar)
   │     ├── Brand & Active Project Title
   │     ├── Clarity Score Badge & Engine Status Pill
   │     ├── One-Click PDF Export / Print
   │     ├── History Drawer Trigger (with count badge)
   │     └── Light / Dark Mode Toggle
   └── Active Tab View
         ├── EvidenceView: Interactive highlights, verbatim quotes, confidence meters, expand/collapse
         ├── BriefEditorView: Structured brief, inline editing, rich toolbar, Markdown mode, auto-save
         ├── DeliverablesView: Interactive checklist, completion indicators, add custom item, export
         └── QuestionsView: Priority groups (P0/P1/P2), copy single/all, edit text, resolveQuestionAnalysis()
```

## 2. Low-Fidelity Wireframe Structure

```
+--------------------------------------------------------------------------+
| [O] ORBIT  Brief Clarity Engine | Project Title | [RULE/LIVE] [PDF] [H] [D] |
+------------------+-------------------------------------------------------+
| SIDEBAR (260px)  | MAIN HEADER: Title · Channel · Clarity 62% · Export   |
|                  +-------------------------------------------------------+
| > New Request    | [Validation / Save Status / Offline Fallback Banner]  |
|                  +-------------------------------------------------------+
| WORKSPACE        |                                                       |
| * Evidence Map   |   Active Tab Content Area                             |
| * Brief Editor   |   (Evidence / Brief / Deliverables / Questions)       |
| * Deliverables   |                                                       |
| * Questions (6)  |   +-------------------------+ +--------------------+  |
|                  |   | Primary Interactive     | | Secondary Detail / |  |
| ACTIONS          |   | Pane (Source / Editor / | | Summary / Progress |  |
| * History (4)    |   | Checklist / Groups)     | | Sidebar Card       |  |
| * Export PDF     |   +-------------------------+ +--------------------+  |
| * Print View     |                                                       |
|                  |                                                       |
| 10 Dimensions    |                                                       |
| Progress Bar     |                                                       |
+------------------+-------------------------------------------------------+
```

## 3. Reusable UI Component Signatures

| Component | Key Props | Purpose |
|---|---|---|
| `Button` | `variant`, `size`, `icon`, `loading`, `disabled`, `onClick` | Unified accessible button |
| `Badge` | `tone` (`neutral`/`orbit`/`confirmed`/`unclear`/`missing`/`high`/`medium`/`low`), `mono`, `dot` | Status & priority chips |
| `Card` | `elevated`, `interactive`, `padding`, `className` | Surface container matching paper/dark tokens |
| `ProgressBar` | `value`, `max`, `tone`, `label`, `showPercent`, `size` | Animated completion/clarity bar |
| `ConfidenceMeter` | `score` (0–100), `status`, `compact` | Visual confidence indicator for evidence cards |
| `ValidationBanner` | `tone` (`error`/`warning`/`info`/`success`), `title`, `message`, `actionLabel`, `onAction`, `onDismiss` | Inline feedback & validation banners |
| `EmptyState` | `icon`, `title`, `description`, `actionLabel`, `onAction` | Consistent empty/zero-result states |
| `SkeletonLoader` | `variant` (`dashboard`/`cards`/`editor`/`list`), `count` | Animated loading placeholders |
| `Modal` | `open`, `title`, `subtitle`, `onClose`, `size`, `children` | Accessible dialog with Escape & focus trap |
| `ErrorBoundary` | `children`, `fallback` | Graceful runtime error recovery page |

## 4. Client Routes (React Router)

- `/` — Intake & Dashboard Workspace (redirects to active workspace if selected)
- `/workspace` — Active analysis (default tab: Evidence Map)
- `/workspace/:briefId/:tab` — Deep-linked brief & tab (`evidence`, `brief`, `deliverables`, `questions`)
- `/new` — Fresh intake view
- `*` — Branded 404 Not Found page with recovery actions
