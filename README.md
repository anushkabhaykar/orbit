# ORBIT — Brief Clarity Engine

> **Zero-Assumption Requirement Clarification Engine** that turns unstructured client messages, multi-page PDFs, DOCX specs, `.eml` email threads, and chat screenshots into structured, evidence-linked project briefs, scope diffs, Statements of Work (SOW), and shareable Client Clarification Portals — powered by **React + Vite**, **Node.js (Express)**, **Python (FastAPI)**, and **PostgreSQL**.

---

## 1. Quick Start on Any Fresh Windows 10/11 PC

1. Install **Git**, **Node.js 20+**, **Python 3.10+ (3.12 recommended)**, and **PostgreSQL 13+**.
2. Clone or download the repository into any folder:
   ```powershell
   git clone https://github.com/anushkabhaykar/orbit.git
   cd orbit
   git checkout pratik
   ```
   *(Remember: `git clone` downloads source code only; local dependencies live inside `node_modules/` and `python_service/.venv/` and are installed automatically by Setup.)*
3. Run first-time setup once (or after pulling updates):
   ```powershell
   .\setup.bat
   ```
   *(Or directly with PowerShell: `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1`)*
4. Initialize your PostgreSQL `orbit_app` role & `orbit` database (first time only):
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\setup-db.ps1
   ```
5. Start ORBIT (Python FastAPI + Node.js API + Vite Frontend):
   ```powershell
   .\s.bat
   ```
   *(Or `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1`)*

Open **`http://localhost:5173`** in your browser. Light Mode opens by default.

---

## 2. Installing System Prerequisites (Fresh PC)

| Tool | Minimum Version | Download & Important Install Notes |
|---|---|---|
| **Git for Windows** | Latest | https://git-scm.com/download/win |
| **Node.js (LTS)** | `>= 20.0.0` | https://nodejs.org/ (includes `npm`) |
| **Python** | `>= 3.10` (`3.12` recommended) | https://www.python.org/downloads/windows/ — **Check `"Add python.exe to PATH"`** |
| **PostgreSQL** | `>= 13` (16/17/19 recommended) | https://www.postgresql.org/download/windows/ — remember the `postgres` superuser password |

> **Optional Docker PostgreSQL:** If you already use Docker Desktop instead of native Windows PostgreSQL, start PostgreSQL with:
> ```powershell
> docker compose up -d
> ```
> Then set `DATABASE_URL=postgresql://orbit_app:OrbitLocalDev123@127.0.0.1:5432/orbit` in `.env`.

---

## 3. Portable Automation Scripts

| Command | What It Does |
|---|---|
| `.\setup.bat` or `.\scripts\setup.ps1` | Detects Node & Python, installs `node_modules`, creates/repairs `python_service\.venv` (`requirements.txt`), verifies all 12 critical Python imports (including `python-docx`, `pymupdf`, `opencv-python`, `rapidocr-onnxruntime`), creates `.env` cleanly without overwriting existing secrets, and checks PostgreSQL/migrations. Safe to run repeatedly. |
| `.\s.bat` or `.\scripts\start.ps1` | Auto-repairs missing packages if needed, checks PostgreSQL & pending migrations, verifies port availability, starts Python (`:8001`), Node (`:3001`), and Vite (`:5173`) in order after health checks, and opens ORBIT in your browser. |
| `.\scripts\stop.ps1` | Safely stops running ORBIT services cleanly without touching unrelated apps. |
| `.\doctor.bat` or `.\scripts\check.ps1` | Prints a `PASS / FAIL / WARN` diagnostic report covering Node, Python, `.venv`, all Python imports, `.env` keys (redacted), PostgreSQL reachability, migrations, ports, and live `/health` endpoints. |

If Windows PowerShell blocks scripts with a strict execution policy, run with `-ExecutionPolicy Bypass`:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1
```

---

## 4. Database Setup & Migrations

ORBIT uses PostgreSQL as its single authoritative database. Only Node.js connects to PostgreSQL using a least-privilege role (`orbit_app`, no superuser rights).

**Guided setup (auto-discovers `psql.exe` across PATH and standard install folders):**
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\setup-db.ps1
```

**Manual setup (if preferred):**
```powershell
psql -U postgres -h 127.0.0.1 -p 5432 -v orbit_app_password="YOUR_STRONG_PASSWORD" -f server/scripts/setup-db.sql
```
Then set `DATABASE_URL=postgresql://orbit_app:YOUR_STRONG_PASSWORD@127.0.0.1:5432/orbit` inside `.env` and run:
```powershell
npm run db:migrate
```

---

## 5. Architecture & Ports

```text
React + Vite (http://localhost:5173, FRONTEND_PORT)
  │  /api proxy -> HOST:PORT
  ▼
Node.js Express Gateway (http://127.0.0.1:3001)
  ├── Helmet, CORS, CSRF Origin check, Rate Limiters, SSE Streams
  ├── PostgreSQL (DATABASE_URL, schema migrations 001..004)
  └── X-Internal-API-Key header
        ▼
Python FastAPI Analysis & OCR Engine (http://127.0.0.1:8001)
  ├── Hybrid OCR: PyMuPDF + OpenCV + Pillow + RapidOCR (no external Tesseract binary needed)
  ├── Document Parsers: python-docx, pypdf, EML thread parser
  └── Deterministic Zero-Assumption Rule Engine + Optional Gemini API (GEMINI_API_KEY)
```

- **`GEMINI_API_KEY` is optional.** If left blank in `.env`, ORBIT automatically uses the Deterministic Rule Engine + local RapidOCR/PyMuPDF engine.
- **Never commit `.env`, `python_service/.venv/`, or `node_modules/`.** All are excluded in `.gitignore`.

---

## 6. Running Services Individually & Tests

```powershell
npm run dev:python     # Start Python FastAPI (:8001 via .venv automatically)
npm run dev:server     # Start Node.js API (:3001)
npm run dev            # Start Vite Frontend (:5173)
npm run verify:python  # Verify all 12 Python imports inside .venv

npm test               # Frontend utility tests
npm run test:server    # Node.js API, security, isolation & job pipeline tests
npm run test:admin     # Admin Portal RBAC & session tests
npm run test:prod      # Round 3 Client Portal, Ingestion, Versioning & SOW tests
npm run test:python    # Python pytest suite (OCR, DOCX, PDF, Gemini, Rule Engine)
npm run build          # Production Vite bundle build
```

Updating dependencies after `git pull`:
```powershell
.\setup.bat
```

---

## 7. Troubleshooting

### `ModuleNotFoundError: No module named 'docx'` (or `fitz`, `cv2`, `rapidocr_onnxruntime`)
Cause: running Python outside `python_service/.venv`, or an incomplete virtual environment created before `requirements.txt` was updated.  
Fix:
```powershell
.\setup.bat
```
Verify all 12 Python packages are installed inside `.venv`:
```powershell
npm run verify:python
```

### PostgreSQL connection failed / `ECONNREFUSED 127.0.0.1:5432`
1. Open **Windows Services** (`Win+R` -> `services.msc`) and start `postgresql-x64-*`.
2. Ensure `DATABASE_URL` in `.env` uses your `orbit_app` password (not `CHANGE_ME_STRONG_PASSWORD`).
3. Run `.\doctor.bat` to verify connection and migrations.

### Port already in use (`5173`, `3001`, or `8001`)
1. Run `.\scripts\stop.ps1` to stop any lingering ORBIT background process.
2. Or change `FRONTEND_PORT`, `PORT`, or `PYTHON_SERVICE_PORT` in `.env` (and update `CORS_ORIGINS` accordingly).
