# ORBIT — BriefReady

> **Zero-Assumption Requirement Clarification Engine** that turns unstructured client messages (WhatsApp, Email, Slack, Teams, Notes) into structured, evidence-linked, editable project briefs — powered by a **React + Vite** frontend, **Node.js (Express)** API & auth gateway, **Python (FastAPI)** NLP/AI engine, and **PostgreSQL**.

---

## 1. Architecture

```text
React + Vite (:5173)
  │  HttpOnly SameSite=Lax cookie (/api proxy in dev)
  ▼
Node.js Express Gateway (:3001)
  ├── Helmet headers, CORS allowlist, CSRF Origin check, rate limiting
  ├── scrypt password hashing + SHA-256 hashed server-side sessions
  ├── Parameterized SQL queries & transactions (single DB owner)
  │     └── PostgreSQL 19 (orbit database, least-privilege orbit_app role)
  └── X-Internal-API-Key (constant-time auth)
        ▼
Python FastAPI Analysis Engine (127.0.0.1:8001, internal only)
  ├── Deterministic Zero-Assumption Rule Engine across all 10 dimensions
  ├── Verbatim source quote verification & vague-term detection
  └── Optional Google Gemini AI + screenshot OCR (when GEMINI_API_KEY is set)
```

---

## 2. Security Highlights

- **Single database owner**: Only Node.js connects to PostgreSQL using a least-privilege role (`orbit_app`, no superuser privileges) and 100% parameterized SQL queries.
- **Strong authentication & session management**: Passwords hashed with `crypto.scrypt` + random 16-byte salt + `timingSafeEqual`; login timing equalization; opaque 256-bit session tokens stored only as SHA-256 hashes in PostgreSQL; `HttpOnly` + `SameSite=Lax` (+ `Secure` in production) cookies; immediate session revocation on logout.
- **Per-user data isolation**: Every brief query, update, question resolution, and delete enforces `WHERE user_id = $1`. Unauthorized IDs return `404`.
- **Internal service protection**: Python FastAPI binds to `127.0.0.1` only and enforces constant-time `X-Internal-API-Key` validation (`hmac.compare_digest`) on all `/internal/*` routes.
- **API hardening**: `helmet`, explicit `CORS_ORIGINS`, CSRF `Origin` validation on mutating requests, per-route rate limiters, strict Zod + Pydantic validation, and safe error messages (no stack traces or credentials leaked).

---

## 3. Prerequisites

- **Node.js `>=20.0.0`**
- **Python `>=3.12`**
- **PostgreSQL `>=13`** (running on `localhost:5432`)

---

## 4. Setup Guide

### Step 1: Create the least-privilege PostgreSQL database & user
Run with `psql` (replace `YOUR_STRONG_PASSWORD` with your own secret):

```powershell
psql -U postgres -h localhost -p 5432 -v orbit_app_password="YOUR_STRONG_PASSWORD" -f server/scripts/setup-db.sql
```

### Step 2: Install dependencies & initialize `.env`
```powershell
npm install
npm run env:init
```
Then open `.env` (gitignored) and replace `CHANGE_ME_STRONG_PASSWORD` in `DATABASE_URL` with the password you set in Step 1. `npm run env:init` automatically generates a random 256-bit `INTERNAL_API_KEY` shared between Node.js and Python.

### Step 3: Set up the Python virtual environment
```powershell
python -m venv python_service/.venv
.\python_service\.venv\Scripts\python.exe -m pip install -r python_service/requirements.txt
```

### Step 4: Run PostgreSQL schema migrations
```powershell
npm run db:migrate
```

---

## 5. Running All Services Locally

One command starts **PostgreSQL migrations + Python FastAPI (`127.0.0.1:8001`) + Node.js API (`127.0.0.1:3001`) + Vite frontend (`localhost:5173`)** and opens Chrome automatically:

```powershell
./s.bat
```

Press **Ctrl+C** once in that window to stop all three services cleanly. (Pass `--no-browser` if you don't want Chrome launched automatically, or run `npm run dev:all` directly.)

To run services individually in separate terminals instead:

```powershell
npm run dev:python   # Python FastAPI analysis engine (127.0.0.1:8001)
npm run dev:server   # Node.js Express API & DB gateway (127.0.0.1:3001)
npm run dev          # React + Vite frontend (localhost:5173)
```

Open `http://localhost:5173`, create an account, and verify the status pills show **Postgres OK** and **Python OK**.

---

## 6. Testing & Production Build

```powershell
npm test             # Frontend utility tests
npm run test:server  # Node.js API, auth, CSRF & isolation tests
npm run test:python  # Python FastAPI analyzer & quote verification tests
npm run build        # Production frontend build
```
