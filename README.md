# ORBIT — BriefReady

> **Zero-Assumption Requirement Clarification Engine** that turns unstructured client messages (WhatsApp, Email, Slack, Teams, Notes) into structured, evidence-linked, editable project briefs directly in the browser.

---

## 1. Project Overview

**ORBIT (BriefReady)** helps freelancers, agencies, and small product teams eliminate scope ambiguity before quoting or starting a project. Instead of guessing what a client meant by *"make it modern, simple, and affordable ASAP"*, ORBIT separates **confirmed facts**, **unclear wording**, and **missing decisions**—and backs every confirmed claim with a source quotation from the original request.

---

## 2. Technology Stack

- **Frontend**: React 18, Vite 6, Tailwind CSS 3, Lucide React, Chart.js 4 (`react-chartjs-2`), React Router 7, React Toastify, jsPDF
- **Analysis & Scoring**: Client-side Zero-Assumption Rule Engine (`src/utils/mockAnalyzer.js`, `src/utils/questionResolver.js`)
- **Persistence**: Browser `localStorage` (`src/services/apiClient.js`)
- **Testing**: Node.js built-in test runner (`node --test tests/frontend-utils.test.js`)
- **Deployment Target**: Vercel (`vercel.json`) or any static SPA host

---

## 3. Local Development

Requires **Node.js `>=20.0.0`**.

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

---

## 4. Testing & Build

```bash
npm test
npm run build
```
