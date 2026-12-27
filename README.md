# ORBIT — Brief Clarity Engine

> **Zero-Assumption Requirement Clarification Engine** that turns unstructured client messages, multi-page PDFs, DOCX specs, `.eml` email threads, and chat screenshots into structured, evidence-linked project briefs, scope diffs, Statements of Work (SOW), and shareable Client Clarification Portals — powered by **React + Vite**, **Node.js (Express)**, **Python (FastAPI)**, and **PostgreSQL**.

---

## 1. Quick Start (Fresh Windows 10/11 PC)

1. Install **Git**, **Node.js 20+**, **Python 3.10+ (3.12 recommended)**, and **PostgreSQL 13+**.
2. Clone the repository and switch to your branch:
   ```powershell
   git clone https://github.com/anushkabhaykar/orbit.git
   cd orbit
   git checkout avnish
   ```
3. Run first-time setup once (or after pulling updates):
   ```powershell
   .\setup.bat
   ```
   *(Or: `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1`)*
4. Set up the least-privilege PostgreSQL `orbit_app` role, `orbit` database, `.env` `DATABASE_URL`, and schema migrations in one step:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\setup-db.ps1
   ```
   *(Prompts once for your `postgres` superuser password — hidden while typing, never saved — generates a strong random password for `orbit_app`, updates `.env`, and runs `npm run db:migrate`.)*
5. Start the full stack (**PostgreSQL check + Python FastAPI + Node.js API + Vite**):
   ```powershell
   ./s.bat
   ```

ORBIT opens **`http://localhost:5173`** in **Google Chrome** (falls back to your default browser if Chrome isn't installed), in **Light Mode**, on a fresh **New Request** screen. Press **Ctrl+C** once in the terminal (or run `.\scripts\stop.ps1`) to stop all services cleanly.

---

## 2. Installing System Prerequisites

| Tool | Minimum Version | Download & Install Notes |
|---|---|---|
| **Git for Windows** | Latest | https://git-scm.com/download/win |
| **Node.js (LTS)** | `>= 20.0.0` | https://nodejs.org/ (includes `npm`) |
| **Python** | `>= 3.10` (`3.12` recommended) | https://www.python.org/downloads/windows/ — **check `"Add python.exe to PATH"`** |
| **PostgreSQL** | `>= 13` (16/17/19 recommended) | https://www.postgresql.org/download/windows/ — remember your `postgres` password |

> **Optional Docker PostgreSQL:** Instead of native Windows PostgreSQL, you can run:
> ```powershell
> docker compose up -d
> ```
> Then point `DATABASE_URL` in `.env` at the container instance (`postgresql://orbit_app:OrbitLocalDev123@127.0.0.1:5432/orbit`).

---

## 3. App Modes: Workspace vs Admin Portal

| Mode / Route | Audience | Login Required? | Purpose |
|---|---|---|---|
| **New Request** (`/`, `/new`) | Regular users | No | Fresh intake screen: paste a client message, pick channel, attach documents/screenshots, and launch analysis. |
| **Workspace** (`/workspace/:briefId/:tab`) | Regular users | No | Opens automatically after submitting a request or clicking any saved brief in **History** (left sidebar or top navbar). Includes 6 tabs: **Evidence Map**, **Brief Editor**, **Deliverables**, **Questions**, **Sources & Conflicts**, and **Versions & SOW**, plus PDF/Print export and 10-Dimension Health summary. |
| **Client Clarification Portal** (`/client-reply/:token`) | External clients | Token link | Shareable portal where clients answer open questions directly and update readiness live. |
| **Admin Portal** (`/admin`) | Administrators | **Yes** (`role = 'admin'`) | Protected console for **Dashboard**, **Users**, **Briefs**, **AI Usage**, **Activity Logs**, **System Health**, and **Settings**. |

---

## 4. Demo Admin Credentials (Local Development Only)

> **Warning:** Demo admin login is **strictly disabled when `NODE_ENV=production`** (enforced in `server/config.js` and `server/routes/adminAuth.js`). Never use demo credentials on a public or production deployment — create a real admin with `npm run admin:create` instead.

- **Admin Portal URL:** `http://localhost:5173/admin` *(or click **Admin** in the top-right navbar)*
- **Email:** `admin@orbit.dev`
- **Password:** `OrbitAdmin#2026`
- **One-click shortcut:** With `DEMO_ADMIN_ENABLED=true` in `.env`, the **"Sign in as Demo Admin"** button appears on `/admin`.

To enable these credentials on a fresh local clone, add the following to your gitignored `.env` file (never commit `.env`), then restart `./s.bat`:

```env
NODE_ENV=development
DEMO_ADMIN_ENABLED=true
DEMO_ADMIN_EMAIL=admin@orbit.dev
DEMO_ADMIN_PASSWORD=OrbitAdmin#2026
```

ORBIT lazily creates the `ORBIT Demo Admin` row in PostgreSQL (`role = 'admin'`, `scrypt` hashed password) on first demo login without overwriting any existing admin password.

---

## 5. Architecture & Ports

```text
React + Vite (http://localhost:5173, FRONTEND_PORT — opens in Google Chrome)
  │  /api proxy -> HOST:PORT (same-origin cookies in dev)
  ▼
Node.js Express Gateway (http://127.0.0.1:3001)
  ├── Helmet, CORS allowlist, CSRF Origin check, Rate Limiters, SSE Streams
  ├── Async Analysis Job Runner (/api/jobs/analyze)
  ├── PostgreSQL 19 (DATABASE_URL, least-privilege orbit_app role, migrations 001..004)
  └── X-Internal-API-Key header (constant-time hmac.compare_digest)
        ▼
Python FastAPI Analysis Engine (http://127.0.0.1:8001, internal only)
  ├── /health
  ├── /internal/extract-sources   (PDF/DOCX/EML/TXT parsing, duplicate & conflict scan)
  ├── /internal/synthesize-brief  (10-dimension brief, quotes, checklist & questions)
  ├── /internal/ingest            (combined extract + synthesize flow)
  ├── /internal/analyze           (direct single-request analysis)
  └── /internal/resolve-question  (dynamic Q&A resolution & clarity score update)
```

- **8 Python packages** (`python_service/requirements.txt`): `fastapi`, `uvicorn[standard]`, `pydantic`, `httpx`, `python-dotenv`, `pytest`, `pypdf`, `python-docx`.
- **`GEMINI_API_KEY` is optional.** Leave it blank to run the deterministic Zero-Assumption Rule Engine. Add a key in `.env` to enable live Google Gemini extraction and screenshot/scanned-PDF OCR.
- **Security hygiene:** Never commit `.env`, `python_service/.venv/`, `__pycache__/`, or `node_modules/`. All are excluded in `.gitignore`.

---

## 6. Portable Scripts & `npm` Commands

| Command | What It Does |
|---|---|
| `.\setup.bat` | Detects Node & Python, installs `node_modules` (`npm ci`), creates/repairs `python_service\.venv`, verifies all 8 Python imports, initializes `.env` safely (never overwrites existing secrets), and checks PostgreSQL. |
| `./s.bat` *(or `.\scripts\start.ps1`)* | Verifies Python env, checks PostgreSQL & runs pending migrations, starts Python (`:8001`), Node (`:3001`), and Vite (`:5173`), waits for health checks, and opens **Google Chrome**. Pass `--no-browser` to skip opening Chrome. |
| `.\scripts\stop.ps1` | Cleanly stops running ORBIT services. |
| `.\doctor.bat` *(or `npm run doctor`)* | Prints a `PASS / FAIL / WARN` diagnostic report (Node, Python, `.venv`, all 8 imports, redacted `.env` keys, PostgreSQL connectivity, migrations, ports, and live `/health`). |
| `npm run env:init` | Creates `.env` from `.env.example` with a random 256-bit `INTERNAL_API_KEY` (never overwrites existing `.env`). |
| `npm run db:migrate` | Runs pending SQL migrations inside `server/migrations/`. |
| `npm run admin:create` | Creates a custom administrator account interactively. |
| `npm run dev:all` | Starts Python + Node + Vite together with prefixed logs. |
| `npm run dev:python` / `dev:server` / `dev` | Runs each service individually in its own terminal. |
| `npm run verify:python` | Checks all 8 required Python imports inside `python_service/.venv`. |

If PowerShell blocks script execution, run:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1
```

---

## 7. Database Setup & Inspecting Your Data

### Setup
- **Guided (recommended):**
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\setup-db.ps1
  ```
- **Manual:**
  ```powershell
  psql -U postgres -d postgres -h 127.0.0.1 -p 5432 -v orbit_app_password="YOUR_STRONG_PASSWORD" -f server/scripts/setup-db.sql
  ```
  Then update `DATABASE_URL` in `.env` and run `npm run db:migrate`.

### Viewing data in pgAdmin 4
1. Open **pgAdmin 4** from the Windows Start menu (e.g., `D:\postgre\pgAdmin 4\runtime\pgAdmin4.exe`).
2. Expand **Servers → PostgreSQL 19 → Databases → `orbit` → Schemas → `public` → Tables**.
3. Right-click any table (e.g., `briefs`, `brief_dimensions`, `brief_questions`, `brief_deliverables`, `users`, `sessions`) → **View/Edit Data → All Rows**.

### Viewing data in `psql`
```powershell
psql -U postgres -d orbit -h 127.0.0.1 -p 5432
```
```sql
\dt
SELECT id, name, email, role, is_active, created_at FROM users;
SELECT id, title, channel, engine_mode, clarity_score, updated_at FROM briefs ORDER BY updated_at DESC;
SELECT brief_id, name, status, confidence FROM brief_dimensions;
SELECT brief_id, priority, dimension, status, answer FROM brief_questions;
\q
```

---

## 8. Testing & Production Build

```powershell
npm test               # Frontend utility, theme & open-workspace tests
npm run test:server    # Node.js API, scrypt, CSRF, cookie & isolation tests
npm run test:admin     # Admin Portal RBAC, demo-admin guard & migration tests
npm run test:prod      # Ingestion, Client Portal, Versioning & SOW tests
npm run test:python    # Python pytest suite (analyzer, quote check, pipeline, ingestion)
npm run build          # Production Vite bundle build
```

---

## 9. Troubleshooting

### `psql` is not recognized in PowerShell
Add your PostgreSQL `bin` folder (e.g., `D:\postgre\bin` or `C:\Program Files\PostgreSQL\<version>\bin`) to your Windows User `PATH`, then restart your IDE/terminal (or reload `PATH` in the current tab):
```powershell
$env:Path = [Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User")
psql --version
```

### `28P01` invalid password / `database "orbit" does not exist`
Re-run the guided setup script once (it creates the database if missing, resets `orbit_app` to a fresh random alphanumeric password, syncs `.env`, and runs migrations):
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\setup-db.ps1
```

### Missing Python packages (`ModuleNotFoundError`)
Run `.\setup.bat` and verify with `npm run verify:python` (all 8 modules checked inside `python_service\.venv`).

### Port already in use (`5173`, `3001`, or `8001`)
Run `.\scripts\stop.ps1` (or change `FRONTEND_PORT`, `PORT`, or `PYTHON_SERVICE_PORT` in `.env` and update `CORS_ORIGINS` accordingly).
