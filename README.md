# ORBIT — BriefReady

> **Zero-Assumption AI Requirement Clarification Engine** that converts unstructured client messages (WhatsApp, Email, Slack, Teams, Notes) into structured, evidence-linked, editable project briefs.

---

## 1. Project Overview

**ORBIT (BriefReady)** helps freelancers, agencies, and small product teams eliminate scope ambiguity before quoting or starting a project. Instead of guessing what a client meant by *"make it modern, simple, and affordable ASAP"*, ORBIT separates **confirmed facts**, **unclear wording**, and **missing decisions**—and backs every confirmed claim with a verbatim quotation from the original request.

---

## 2. Problem Statement

Freelancers and small teams routinely receive incomplete project requests over WhatsApp, email, Slack, Teams, and meeting notes. These messages often contain:

- Subjective buzzwords (*"modern"*, *"user-friendly"*, *"professional"*, *"quickly"*).
- Unbounded quantities (*"a few pages"*, *"several screens"*, *"etc."*).
- Missing commercial and delivery constraints (budget range, target launch date, content ownership, hosting, revision limits, acceptance criteria).
- Implicit assumptions made by AI assistants or developers that lead to scope creep, misaligned expectations, and costly rework.

---

## 3. Proposed Solution

ORBIT implements a **Zero-Assumption Clarification Pipeline**:

1. **Preserve Raw Source Text**: Normalizes whitespace and punctuation for analysis while retaining the exact original client message for verbatim quotation verification.
2. **Evaluate 10 Canonical Dimensions**: Classifies each dimension strictly as `CONFIRMED`, `UNCLEAR`, or `MISSING`.
3. **Enforce Verbatim Evidence**: Rejects any AI-claimed requirement whose source quotation does not exist verbatim in the original client input, downgrading unsupported claims to `UNCLEAR` or `MISSING`.
4. **Audit Vague Terminology**: Flags ambiguous phrases with risk levels (`HIGH`, `MEDIUM`, `LOW`) and actionable clarification questions.
5. **Compute Deterministic Readiness (0–100)**: Scores project readiness transparently using fixed dimension weights and bounded vague-term penalties.

---

## 4. Main Product Capabilities

- **Multi-Channel Intake**: Supports requests from `WhatsApp`, `Email`, `Slack`, `Teams`, and `Notes`, plus optional screenshot payloads (when Gemini is configured).
- **10-Dimension Scope Audit**: Evaluates Channel, Pages/Screens, Required Features, Design Expectations, Content Provider, Budget Range, Deadline & Timeline, Hosting & Domain, Number of Revisions, and Acceptance Criteria.
- **Zero-Assumption Evidence Guard**: Prevents fabricated or paraphrased AI quotes from being presented as confirmed requirements.
- **Vague-Term Risk Detector**: Identifies ambiguous phrases and recommends exact follow-up questions.
- **Insights Analytics Dashboard**: Interactive Chart.js visualizations for readiness breakdown, 10-dimension status, vague-term risk audit, and evidence verification logs.
- **Dual-Mode Persistence**: Works with MongoDB when `MONGODB_URI` is configured, or falls back seamlessly to server memory and browser `localStorage`.

---

## 5. Technology Stack

- **Frontend**: React 18, Vite 6, Tailwind CSS 3, Lucide React, Chart.js 4 (`react-chartjs-2`)
- **Backend**: Node.js (ESM, `>=20.0.0`), Express 4, CORS, dotenv
- **Validation & Contracts**: Zod (`^3.24.2`)
- **Database**: MongoDB (`^6.13.0`) with automatic in-memory fallback + `localStorage` client sync
- **Testing**: Node.js built-in test runner (`node --test`)
- **Deployment Target**: Vercel (`vercel.json` + `api/index.js`) or standalone Node server

---

## 6. System Architecture

```text
Client Request (Text / Channel / Screenshot)
        │
        ▼
[ POST /api/analyze ]  ── Zod Request Validation (AnalysisRequestSchema)
        │
        ├──▶ Gemini AI Engine (when GEMINI_API_KEY is set)
        │       └── falls back cleanly on error to Rule Engine
        └──▶ Zero-Assumption Rule Engine (offline / deterministic fallback)
                │
                ▼
[ Evidence Verification Engine (server/lib/evidence.js) ]
  ├── normalizeTextInput()         -> preserves originalText + normalizedText
  ├── detectVagueTerms()           -> flags ambiguous phrases + risk levels
  ├── enforceEvidenceVerification()-> verifies verbatim quotes; downgrades fakes
  └── computeReadinessScore()      -> deterministic 0–100 score + breakdown
                │
                ▼
[ Persistence (server/lib/db.js) ]
  ├── MongoDB (`briefs` collection) when MONGODB_URI is set
  └── In-memory Map fallback + browser localStorage (src/lib/api.js)
                │
                ▼
[ Frontend Workspace & InsightsView (src/components/InsightsView.jsx) ]
```

---

## 7. Ten Requirement Dimensions

Every request is evaluated across 10 canonical dimensions defined in `server/lib/schemas.js` (`CORE_DIMENSIONS`), whose weights sum to `100`:

| # | Key | Label | Weight | Focus |
|---|-----|-------|--------|-------|
| 1 | `channel` | Channel | 5 | Originating communication medium |
| 2 | `pagesScreens` | Pages / Screens | 12 | Specific pages, views, or screens |
| 3 | `requiredFeatures` | Required Features | 18 | Functional capabilities & integrations |
| 4 | `designExpectations` | Design Expectations | 10 | Visual style, Figma/brand references |
| 5 | `contentProvider` | Content Provider | 10 | Copy, photos, and media ownership |
| 6 | `budgetRange` | Budget Range | 13 | Approved budget or commercial ceiling |
| 7 | `deadlineTimeline` | Deadline and Timeline | 12 | Target launch date and milestones |
| 8 | `hostingDomain` | Hosting and Domain | 7 | Deployment platform & domain setup |
| 9 | `revisions` | Number of Revisions | 6 | Included feedback rounds |
| 10 | `acceptanceCriteria` | Acceptance Criteria | 7 | QA targets, browser support, sign-off |

---

## 8. Evidence Verification Methodology

Implemented in `server/lib/evidence.js` (`enforceEvidenceVerification`):

1. **Verbatim Substring Check (`verifyVerbatimQuote`)**: Checks whether each claimed quotation exists verbatim in `originalText` (with a secondary whitespace-only normalization check for line-wrapped text). Paraphrases and invented quotes are rejected.
2. **CONFIRMED Protection**: A `CONFIRMED` dimension without a verified verbatim quote is automatically downgraded (`UNCLEAR` if a claim summary exists, or `MISSING` if no grounded claim exists) and marked `evidenceVerified: false` with `downgradedFrom: 'CONFIRMED'`.
3. **UNCLEAR Protection**: An `UNCLEAR` dimension with a fabricated quote has the invalid quote stripped while retaining its `UNCLEAR` status.
4. **Audit Trail**: Every dimension produces an entry in `verificationLog` (`VERIFIED`, `DOWNGRADED`, or `UNCHANGED_MISSING`).

---

## 9. Readiness Scoring Methodology

Implemented in `server/lib/evidence.js` (`computeReadinessScore`):

- **`CONFIRMED` dimension**: `100%` of its dimension weight.
- **`UNCLEAR` dimension**: `35%` of its dimension weight.
- **`MISSING` dimension**: `0%` of its dimension weight.
- **Vague-term risk penalty**: `HIGH` = `-2`, `MEDIUM` = `-1`, `LOW` = `-0.5` (capped at `-15` points total).
- **Bounds**: Clamped to `0–100` and rounded to the nearest integer.
- **Readiness Tiers**:
  - `75–100`: **Ready to Quote**
  - `45–74`: **Needs Clarification**
  - `0–44`: **High Risk / Incomplete**

---

## 10. Analytics Dashboard (`src/components/InsightsView.jsx`)

`InsightsView` renders live analytics directly from the active `analysis` object (with loading, error, and empty states):

- **KPI Summary Cards**: Readiness score and tier, 10-dimension status counts, vague-term risk count, and verified vs. downgraded evidence count.
- **Readiness Doughnut Chart**: Proportions of `Confirmed`, `Unclear`, and `Missing` dimensions with a central readiness percentage readout.
- **10-Dimension Scope Audit Bar Chart**: Horizontal bar chart plotting clarity across all 10 dimensions with status-coded tooltips.
- **Vague-Term Risk Audit**: Lists detected ambiguous phrases, risk badges, explanations, and suggested client clarifications.
- **Evidence Verification Log**: Displays verbatim verified quotes alongside any downgraded/rejected claims.

---

## 11. Installation Instructions

```bash
npm install
```

Requires **Node.js `>=20.0.0`**.

---

## 12. Environment Variables

Copy `.env.example` to `.env` if you want to enable optional live Gemini AI or MongoDB persistence:

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GEMINI_API_KEY` | No | `""` | Enables live Google Gemini AI & screenshot extraction |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Gemini model identifier |
| `MONGODB_URI` | No | `""` | MongoDB connection string (falls back to memory store if unset) |
| `MONGODB_DB_NAME` | No | `orbit` | MongoDB database name |
| `PORT` | No | `3001` | Local Express API port |

---

## 13. Local Development Instructions

Run both the Express API (`localhost:3001`) and Vite dev server (`localhost:5173`):

```bash
npm run dev
```

Or run them separately:

```bash
npm run dev:api
npm run dev:web
```

---

## 14. Testing Instructions

Run the automated test suite using Node's built-in test runner (no Gemini API key or MongoDB connection required):

```bash
npm test
```

---

## 15. Production Build Instructions

Build the Vite frontend bundle into `dist/`:

```bash
npm run build
```

Start the production server:

```bash
npm start
```

---

## 16. API Overview (`server/app.js`)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/health` | Returns service status, Gemini availability, model, and storage mode (`mongodb` or `memory`) |
| `POST` | `/api/analyze` | Validates payload with `AnalysisRequestSchema`, runs Gemini or fallback engine, and saves the brief |
| `GET` | `/api/briefs` | Lists up to 40 saved briefs sorted by `updatedAt` descending |
| `GET` | `/api/briefs/:id` | Retrieves a single saved brief by ID |
| `PATCH` | `/api/briefs/:id` | Validates partial updates with `BriefPatchSchema` and updates the brief |
| `DELETE` | `/api/briefs/:id` | Deletes a brief by ID |

---

## 17. Team Roles & Contributions

- **Anushka (Team Leader)**: Project coordination, product direction, and integration oversight.
- **M1 — Utkarsh**: Frontend intake UI, navigation, pipeline loader, sample requests, and Tailwind design system.
- **M2 — Aditya**: Express backend API (`server/app.js`, `server/index.js`), Vercel serverless entry (`api/index.js`), and deployment configuration.
- **M3 — Gemini AI & Fallback Engine**: `server/lib/geminiAnalyzer.js` and `server/lib/fallbackAnalyzer.js`.
- **M4 — Yash (Technical Systems Lead & Analytics Engineer)**:
  - `server/lib/schemas.js`: Complete Zod validation contracts and 10-dimension definitions.
  - `server/lib/evidence.js`: Text normalization, vague-term detection, verbatim quotation verification, and deterministic readiness scoring.
  - `src/components/InsightsView.jsx`: React + Chart.js analytics dashboard, vague-term risk audit, and verification log.
  - `tests/pipeline.test.js`: Automated test suite covering schemas, evidence verification, scoring, edge cases, and CRUD persistence.
  - `README.md`: Technical documentation.
- **M5 — Database & Client Sync**: `server/lib/db.js` (MongoDB + in-memory store) and `src/lib/api.js` (frontend API + `localStorage` sync).
- **M6 — Workspace & Brief Editing**: Interactive workspace interface and brief editing components.

---

## 18. Privacy & Responsible AI Considerations

- **No Silent Assumptions**: ORBIT never upgrades an unverified or inferred requirement to `CONFIRMED` without a verbatim quote from the client's message.
- **Data Minimization**: Without `MONGODB_URI`, briefs are stored only in transient server memory (bounded to 100 items) and browser `localStorage`.
- **Offline Determinism**: Core validation, vague-term auditing, evidence verification, and readiness scoring operate deterministically without external AI calls.

---

## 19. Known Limitations

- Verbatim quotation verification relies on exact substring or whitespace-normalized matching; heavily paraphrased AI quotes are intentionally rejected and downgraded.
- Screenshot OCR requires `GEMINI_API_KEY` to be configured on the server.
- In-memory storage is non-persistent across server restarts when `MONGODB_URI` is not set.

---

## 20. Future Improvements

- Multi-language vague-term catalogs and localized clarification templates.
- Exportable PDF/Markdown audit reports directly from `InsightsView`.
- Side-by-side diff view comparing raw client messages with edited brief versions.
