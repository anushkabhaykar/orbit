# ORBIT — Brief Clarity Engine

> **Turn unclear client requirements into clear, structured, evidence-backed project briefs.**

ORBIT is an AI-powered requirement clarification platform that converts unstructured client communications into structured and actionable project documentation.

Clients often communicate project requirements through WhatsApp messages, emails, meeting notes, PDFs, DOCX files, screenshots, and other informal channels. These communications frequently contain vague statements, missing information, assumptions, and conflicting requirements.

ORBIT analyzes these inputs, identifies uncertainties, extracts evidence, and generates a structured project brief to help teams understand exactly what needs to be built.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Key Features](#2-key-features)
3. [How ORBIT Works](#3-how-orbit-works)
4. [Technology Stack](#4-technology-stack)
5. [System Architecture](#5-system-architecture)
6. [Project Structure](#6-project-structure)
7. [Prerequisites](#7-prerequisites)
8. [Installation and Setup](#8-installation-and-setup)
9. [Environment Configuration](#9-environment-configuration)
10. [Running the Application](#10-running-the-application)
11. [Application Modules](#11-application-modules)
12. [Database Setup](#12-database-setup)
13. [AI Engine and OCR](#13-ai-engine-and-ocr)
14. [API Overview](#14-api-overview)
15. [Admin Portal](#15-admin-portal)
16. [Testing](#16-testing)
17. [Production Build](#17-production-build)
18. [Deployment Guide](#18-deployment-guide)
19. [Troubleshooting](#19-troubleshooting)
20. [Security Considerations](#20-security-considerations)
21. [Future Scope](#21-future-scope)
22. [Contributing](#22-contributing)
23. [License](#23-license)

---

## 1. Project Overview

### Problem Statement

Client requirements are frequently shared through informal and unstructured communication channels. These communications may contain:

- Ambiguous or vague statements.
- Missing technical specifications.
- Unclear project scope.
- Conflicting requirements.
- Unconfirmed assumptions.
- Undefined deliverables.
- Incomplete deadlines and budget information.

Manually reviewing these communications is time-consuming and increases the possibility of misunderstandings, rework, and project delays.

### Proposed Solution

ORBIT provides an AI-powered requirement clarification workflow that:

1. Accepts unstructured client communications.
2. Extracts requirements from text and supported documents.
3. Identifies confirmed, unclear, and missing information.
4. Detects vague terms and potential project risks.
5. Preserves source evidence and supporting quotations.
6. Generates an editable project brief.
7. Creates a deliverables checklist.
8. Generates prioritized clarification questions.
9. Allows clients to answer questions through a shareable portal.
10. Tracks project readiness and requirement changes.

### Project Goal

To reduce requirement misunderstandings by converting informal client communications into structured, traceable, and actionable project documentation.

---

## 2. Key Features

### 2.1 Requirement Extraction

Extracts project requirements from client-provided text and supported documents.

Supported input types include:

- Plain text.
- PDF documents.
- DOCX documents.
- Email files (`.eml`).
- TXT files.
- Screenshots and images.

### 2.2 Ten-Dimension Requirement Classification

Organizes project requirements into ten requirement dimensions.

Each dimension is evaluated and classified according to its available information.

The classification includes:

- **CONFIRMED:** Information explicitly supported by the source.
- **UNCLEAR:** Information is present but requires clarification.
- **MISSING:** Required information has not been provided.

### 2.3 Vague-Term Detection

Identifies ambiguous expressions such as:

- Modern.
- User-friendly.
- Affordable.
- Fast.
- Secure.
- High quality.
- ASAP.

These expressions are flagged because they may have different interpretations for different stakeholders.

### 2.4 Evidence Mapping

Maintains links between extracted requirements and their original source information.

Evidence helps users understand why a requirement was classified in a particular way.

### 2.5 Project Brief Generation

Generates an editable project brief containing structured requirement information.

### 2.6 Deliverables Checklist

Creates a checklist of expected project deliverables based on extracted requirements.

### 2.7 Clarification Questions

Generates questions to resolve missing or ambiguous requirements.

Questions are prioritized using:

- P0 — Critical.
- P1 — Important.
- P2 — Lower priority.

### 2.8 Client Clarification Portal

Provides a shareable token-based portal where external clients can respond to clarification questions.

Client responses can update the requirement analysis and project readiness.

### 2.9 Version History and Scope Changes

Supports tracking of project brief versions and scope changes.

### 2.10 Admin Portal

Provides administrative functionality for monitoring:

- Dashboard information.
- Users.
- Briefs.
- AI usage.
- Activity logs.
- System health.
- Settings.

---

## 3. How ORBIT Works

The application follows this workflow:

```text
Client Communication
        |
        v
Input Collection
        |
        v
Frontend Validation
        |
        v
Node.js Backend API
        |
        v
Python Analysis Engine
        |
        v
Document Extraction / OCR
        |
        v
AI Requirement Extraction
        |
        v
10-Dimension Classification
        |
        v
Vague-Term and Risk Detection
        |
        v
Evidence and Conflict Validation
        |
        v
Project Brief Generation
        |
        v
Deliverables Checklist
        |
        v
Prioritized Clarification Questions
        |
        v
Client Clarification Portal
        |
        v
Updated Requirements and Readiness
```

### Processing Explanation

**Step 1 — Input Collection**

The user submits a client message or uploads supported documents.

**Step 2 — Frontend Validation**

The frontend validates the request and prepares the input for backend processing.

**Step 3 — Backend Processing**

The Node.js Express server receives the request and coordinates the analysis workflow.

**Step 4 — Document Extraction**

The Python service extracts text from supported document formats and processes images using OCR when required.

**Step 5 — AI Requirement Extraction**

The analysis engine identifies requirements and extracts relevant information.

**Step 6 — Requirement Classification**

Extracted requirements are organized into ten dimensions and classified as confirmed, unclear, or missing.

**Step 7 — Risk and Ambiguity Detection**

The engine identifies vague statements, missing information, and potential conflicts.

**Step 8 — Evidence Validation**

Extracted information is associated with supporting source evidence.

**Step 9 — Project Documentation**

ORBIT generates the project brief, checklist, and clarification questions.

**Step 10 — Client Clarification**

External clients can answer questions through a secure shareable link.

---

## 4. Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| Frontend | React.js | User interface |
| Frontend tooling | Vite | Development server and build |
| Styling | CSS / Tailwind CSS | User interface styling |
| Backend | Node.js | Server runtime |
| API framework | Express.js | REST API |
| AI service | Python | Analysis and document processing |
| Python framework | FastAPI | AI service API |
| AI integration | Google Gemini API | AI-powered extraction |
| OCR | RapidOCR | Text extraction from images |
| Image processing | OpenCV, Pillow, NumPy | Image preprocessing |
| PDF processing | PyMuPDF, pypdf | PDF extraction |
| DOCX processing | python-docx | Word document extraction |
| Database | PostgreSQL | Persistent application data |
| Authentication | Secure password hashing and sessions | Admin authentication |
| Testing | Node.js Test Runner, pytest | Application testing |
| Deployment | Vercel and Render | Hosting options |

---

## 5. System Architecture

ORBIT follows a modular architecture with three major application layers.

### Frontend Layer

React and Vite provide the user interface.

Responsibilities:

- Input collection.
- File uploads.
- Frontend validation.
- Displaying requirement analysis.
- Editing project briefs.
- Viewing evidence and questions.
- Client clarification interface.
- Admin dashboard.

### Backend Layer

Node.js and Express act as the main application gateway.

Responsibilities:

- API request handling.
- PostgreSQL connectivity.
- Session and authentication management.
- Brief management.
- Client portal management.
- Job processing.
- Version management.
- Communication with the Python service.

### AI Processing Layer

Python and FastAPI handle document processing and requirement analysis.

Responsibilities:

- Text extraction.
- PDF and DOCX processing.
- OCR.
- AI-powered requirement analysis.
- Rule-based analysis.
- Clarification question resolution.
- Evidence and conflict processing.

### Database Layer

PostgreSQL stores application information, including:

- Users.
- Briefs.
- Requirement dimensions.
- Clarification questions.
- Deliverables.
- Sessions.
- Document information.
- Version history.
- Administrative records.

### Architecture Diagram

```text
                USER
                 |
                 v
        REACT + VITE FRONTEND
                 |
                 | /api requests
                 v
          NODE.JS + EXPRESS
                 |
          +------+------+
          |             |
          v             v
      POSTGRESQL     PYTHON FASTAPI
      DATABASE            |
                          v
                  DOCUMENT PROCESSING
                          |
                    OCR / EXTRACTION
                          |
                          v
                    AI ANALYSIS
                          |
                          v
                 STRUCTURED RESULTS
                          |
                          v
                 NODE.JS BACKEND
                          |
                          v
                   REACT FRONTEND
```

### Internal Communication

The Node.js backend communicates with the Python service using HTTP requests.

Internal Python endpoints are protected by a shared `INTERNAL_API_KEY`.

The frontend does not receive this internal secret.

---

## 6. Project Structure

```text
orbit/
│
├── public/
│
├── src/
│   ├── components/
│   ├── pages/
│   ├── services/
│   │   └── apiClient.js
│   ├── styles/
│   ├── App.jsx
│   └── main.jsx
│
├── server/
│   ├── controllers/
│   ├── lib/
│   │   ├── db.js
│   │   ├── migrate.js
│   │   ├── pythonClient.js
│   │   ├── jobRunner.js
│   │   ├── briefRepository.js
│   │   └── versionRepository.js
│   │
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── scripts/
│   ├── migrations/
│   │   ├── 001_init.sql
│   │   ├── 002_admin_portal.sql
│   │   ├── 003_production_features.sql
│   │   └── 004_round3_workflows.sql
│   │
│   ├── app.js
│   ├── config.js
│   └── index.js
│
├── python_service/
│   ├── app/
│   │   ├── analyzer.py
│   │   ├── config.py
│   │   ├── gemini.py
│   │   ├── ingestion.py
│   │   ├── main.py
│   │   ├── ocr_engine.py
│   │   ├── schemas.py
│   │   └── security.py
│   │
│   └── requirements.txt
│
├── scripts/
│
├── tests/
│
├── .env.example
├── .gitignore
├── docker-compose.yml
├── index.html
├── package.json
├── package-lock.json
├── setup.bat
├── s.bat
├── doctor.bat
├── vercel.json
├── vite.config.js
└── README.md
```

**Note:** Some folders contain additional modules and files not expanded in this overview.

---

## 7. Prerequisites

Install the following software before running ORBIT.

| Software | Minimum Version | Download |
|---|---|---|
| Git | Latest | https://git-scm.com/downloads |
| Node.js | 20+ | https://nodejs.org/ |
| npm | Included with Node.js | https://nodejs.org/ |
| Python | 3.10+ | https://www.python.org/downloads/ |
| PostgreSQL | 13+ | https://www.postgresql.org/download/ |
| VS Code | Recommended | https://code.visualstudio.com/ |

Recommended development environment:

- Windows 10 or Windows 11.
- Node.js 20 or newer.
- Python 3.12.
- PostgreSQL 16 or newer.
- Visual Studio Code.

### Verify Installations

Open PowerShell or the VS Code terminal.

```powershell
git --version
node --version
npm --version
python --version
psql --version
```

If a command is not recognized, install the required software or configure its PATH.

---

## 8. Installation and Setup

Follow these instructions on a fresh computer.

### Step 1 — Clone the Repository

Open PowerShell:

```powershell
git clone https://github.com/anushkabhaykar/orbit.git
```

Navigate into the project:

```powershell
cd orbit
```

Switch to the `main` branch:

```powershell
git checkout main
```

Get the latest changes:

```powershell
git pull origin main
```

### Step 2 — Install Node.js Dependencies

```powershell
npm ci
```

This installs the exact dependency versions specified by `package-lock.json`.

### Step 3 — Initialize Python Environment

Run the setup script:

```powershell
.\setup.bat
```

The setup process is designed to:

- Check Node.js and Python installations.
- Install Node.js dependencies.
- Create the Python virtual environment.
- Install Python requirements.
- Verify Python dependencies.
- Initialize the local environment configuration.
- Check PostgreSQL availability.

If PowerShell blocks script execution, use:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1
```

### Step 4 — Configure PostgreSQL

Make sure PostgreSQL is installed and its database service is running.

Run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\setup-db.ps1
```

This guided setup:

1. Locates the PostgreSQL command-line tool.
2. Creates `.env` if it does not exist.
3. Requests the PostgreSQL superuser password.
4. Creates the application database and role.
5. Generates a strong application database password.
6. Updates `DATABASE_URL`.
7. Executes database migrations.

The PostgreSQL superuser password is not stored in the application configuration.

### Step 5 — Verify the Setup

```powershell
npm run doctor
```

The diagnostic script checks the local development environment and reports detected problems.

### Step 6 — Start ORBIT

```powershell
.\s.bat
```

Open the application:

```text
http://localhost:5173
```

The application should start with the frontend, backend, and Python service.

---

## 9. Environment Configuration

ORBIT uses environment variables to configure database access, service ports, authentication, and AI integration.

The repository includes:

```text
.env.example
```

Create your local environment file using:

```powershell
npm run env:init
```

This creates a `.env` file and generates a random internal API key if `.env` does not already exist.

**Never commit `.env` to GitHub.**

### Environment Variables

| Variable | Description |
|---|---|
| `NODE_ENV` | Application environment |
| `HOST` | Node.js server host |
| `PORT` | Node.js server port |
| `FRONTEND_PORT` | Vite development port |
| `DATABASE_URL` | PostgreSQL connection string |
| `DATABASE_SSL` | Enables PostgreSQL SSL |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | Controls SSL certificate verification |
| `CORS_ORIGINS` | Allowed frontend origins |
| `PYTHON_SERVICE_URL` | Python service URL |
| `PYTHON_SERVICE_HOST` | Python service host |
| `PYTHON_SERVICE_PORT` | Python service port |
| `INTERNAL_API_KEY` | Shared internal authentication key |
| `GEMINI_API_KEY` | Google Gemini API key |
| `GEMINI_MODEL` | Gemini model name |
| `TRUST_PROXY` | Enables trusted proxy configuration |
| `SESSION_COOKIE_SECURE` | Secure session cookie setting |
| `SESSION_TTL_DAYS` | Session lifetime |

### Example Local Configuration

The following is an example. Use your own database password and generated internal key.

```env
NODE_ENV=development

HOST=127.0.0.1
PORT=3001
FRONTEND_PORT=5173

TRUST_PROXY=false

CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173

DATABASE_URL=postgresql://orbit_app:YOUR_PASSWORD@127.0.0.1:5432/orbit
DATABASE_SSL=false
DATABASE_SSL_REJECT_UNAUTHORIZED=true

PYTHON_SERVICE_HOST=127.0.0.1
PYTHON_SERVICE_PORT=8001
PYTHON_SERVICE_URL=http://127.0.0.1:8001

INTERNAL_API_KEY=YOUR_GENERATED_INTERNAL_KEY

GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash

DEMO_ADMIN_ENABLED=false
DEMO_ADMIN_EMAIL=
DEMO_ADMIN_PASSWORD=
```

Do not copy the example placeholders as actual credentials.

### Gemini Configuration

Gemini is optional for basic rule-based text analysis.

To enable Gemini:

1. Obtain an API key from Google AI Studio.
2. Open `.env`.
3. Set `GEMINI_API_KEY`.
4. Restart ORBIT.

```env
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
GEMINI_MODEL=gemini-2.5-flash
```

Keep the key on the server. Never expose it through frontend variables.

---

## 10. Running the Application

### Recommended: Start the Full Application

```powershell
.\s.bat
```

### Start Services Individually

Frontend:

```powershell
npm run dev
```

Node.js backend:

```powershell
npm run dev:server
```

Python FastAPI service:

```powershell
npm run dev:python
```

### Service URLs

| Service | Local URL |
|---|---|
| React + Vite | http://localhost:5173 |
| Node.js API | http://127.0.0.1:3001 |
| Python FastAPI | http://127.0.0.1:8001 |
| Python health check | http://127.0.0.1:8001/health |

The Python API documentation endpoints are disabled in the current application configuration.

### Stop the Application

Use `Ctrl + C` in the running terminal or:

```powershell
.\scripts\stop.ps1
```

---

## 11. Application Modules

### 11.1 New Request

The main intake screen allows users to submit project information.

Users can:

- Paste client messages.
- Select the communication channel.
- Add project context.
- Upload supported documents.
- Start requirement analysis.

### 11.2 Workspace

The workspace contains the generated project information.

Its major sections include:

**Evidence Map**

Shows source evidence supporting extracted requirements.

**Brief Editor**

Allows users to review and edit the generated brief.

**Deliverables**

Displays the generated project deliverables checklist.

**Questions**

Displays clarification questions and their priorities.

**Sources and Conflicts**

Helps users inspect source documents and conflicting information.

**Versions and SOW**

Supports version history and Statement of Work-related functionality.

### 11.3 Client Clarification Portal

External clients can access a shareable token-based link.

The portal allows clients to answer open questions without needing a regular workspace login.

### 11.4 Admin Portal

The admin portal is available at:

```text
http://localhost:5173/admin
```

Administrative access requires an authorized admin account.

---

## 12. Database Setup

ORBIT uses PostgreSQL for persistent storage.

### Database Details

Default local database:

```text
Database: orbit
Application role: orbit_app
Host: 127.0.0.1
Port: 5432
```

The application uses SQL migrations to create and update the database schema.

### Available Migrations

```text
server/migrations/
    001_init.sql
    002_admin_portal.sql
    003_production_features.sql
    004_round3_workflows.sql
```

### Run Migrations

```powershell
npm run db:migrate
```

The Node.js server also runs pending migrations during startup.

### Connect to PostgreSQL

```powershell
psql -U orbit_app -d orbit -h 127.0.0.1 -p 5432
```

### View Tables

Inside the PostgreSQL terminal:

```sql
\dt
```

### Exit PostgreSQL

```sql
\q
```

### Optional: PostgreSQL with Docker

If Docker Desktop is installed, the repository includes a PostgreSQL Compose configuration.

Start the database:

```powershell
docker compose up -d
```

Stop the database:

```powershell
docker compose down
```

The default Docker configuration uses:

```text
Database: orbit
Username: orbit_app
Password: OrbitLocalDev123
Port: 5432
```

This default is intended only for local development. Change the credentials before using the database in any shared environment.

If using Docker, configure `DATABASE_URL` in `.env` to match the Compose credentials.

---

## 13. AI Engine and OCR

The Python service handles AI analysis and document processing.

### Python Dependencies

The required packages are declared in:

```text
python_service/requirements.txt
```

Major dependencies include:

| Package | Purpose |
|---|---|
| FastAPI | Python API framework |
| Uvicorn | ASGI server |
| Pydantic | Request and response validation |
| HTTPX | HTTP communication |
| python-dotenv | Environment configuration |
| pytest | Python testing |
| pypdf | PDF processing |
| python-docx | DOCX processing |
| NumPy | Numerical processing |
| OpenCV Headless | Image processing |
| PyMuPDF | PDF and page processing |
| Pillow | Image handling |
| RapidOCR ONNX Runtime | OCR processing |

### Install Python Dependencies Manually

From the repository root:

```powershell
cd python_service
```

Create a virtual environment:

```powershell
python -m venv .venv
```

Activate it:

```powershell
.\.venv\Scripts\Activate.ps1
```

Install dependencies:

```powershell
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

Return to the repository root:

```powershell
cd ..
```

### Verify OCR Dependencies

```powershell
cd python_service
python -c "import cv2, numpy, pymupdf, PIL; from rapidocr_onnxruntime import RapidOCR; print('OCR dependencies OK')"
cd ..
```

### Analysis Modes

**Rule-Based Analysis**

ORBIT can perform deterministic rule-based analysis without a Gemini API key for supported text workflows.

**Gemini-Powered Analysis**

When a valid Gemini API key is configured, the Python service can use Gemini for AI-powered requirement analysis and supported image analysis.

**OCR Processing**

The OCR engine extracts text from supported image and scanned-document inputs.

OCR availability depends on successful installation of its Python dependencies and the resources available to the hosting environment.

---

## 14. API Overview

The Node.js Express service exposes the frontend-facing API.

### Health

```http
GET /api/health
```

Checks application service health.

### Analysis and Brief Management

The application provides API functionality for:

- Creating and analyzing briefs.
- Retrieving saved briefs.
- Updating project information.
- Managing deliverables.
- Managing clarification questions.
- Handling document ingestion.
- Exporting project documentation.

### Job Processing

```http
/api/jobs
```

The job routes handle asynchronous analysis workflows.

### Client Portal

```http
/api/client-reply
/api/client/reply
```

These route prefixes support client clarification workflows.

### Admin Authentication

```http
/api/admin/auth
```

Handles administrator authentication.

### Admin Operations

```http
/api/admin
```

Provides protected administrative operations.

### Internal Python Endpoints

The Python FastAPI service exposes internal endpoints.

| Endpoint | Purpose |
|---|---|
| `GET /health` | Python service health |
| `POST /internal/analyze` | Requirement analysis |
| `POST /internal/resolve-question` | Resolve clarification questions |
| `POST /internal/extract-sources` | Extract document sources |
| `POST /internal/synthesize-brief` | Generate structured briefs |
| `POST /internal/ingest` | Document ingestion workflow |

Internal endpoints require the `X-Internal-API-Key` header.

The Python service should not be treated as a public frontend API.

---

## 15. Admin Portal

The Admin Portal is accessible at:

```text
/admin
```

It is protected by administrator authentication.

### Main Sections

- Dashboard.
- Users.
- Briefs.
- AI Usage.
- Activity Logs.
- System Health.
- Settings.

### Create an Administrator

Run:

```powershell
npm run admin:create
```

Follow the interactive prompts to create an administrator account.

Use a strong password.

### Demo Administrator

Demo administrator credentials are intended for local development only.

Example local configuration:

```env
NODE_ENV=development
DEMO_ADMIN_ENABLED=true
DEMO_ADMIN_EMAIL=admin@orbit.dev
DEMO_ADMIN_PASSWORD=OrbitAdmin#2026
```

Demo administrator authentication is disabled in production.

Never use demo credentials on a public deployment.

---

## 16. Testing

ORBIT includes frontend, backend, administrative, production-feature, and Python tests.

Run the following commands from the repository root.

### Frontend Tests

```powershell
npm test
```

### Backend API Tests

```powershell
npm run test:server
```

### Admin Portal Tests

```powershell
npm run test:admin
```

### Production Feature Tests

```powershell
npm run test:prod
```

### Python Tests

```powershell
npm run test:python
```

### Complete Test Sequence

```powershell
npm ci
npm test
npm run test:server
npm run test:admin
npm run test:prod
npm run test:python
npm run build
```

Resolve any failures before deploying.

---

## 17. Production Build

To generate the production frontend build:

```powershell
npm run build
```

Vite generates the optimized frontend files inside:

```text
dist/
```

To preview the production frontend locally:

```powershell
npm run preview
```

The frontend production build does not automatically deploy the Node.js or Python services. They must be hosted separately or configured through an appropriate full-stack hosting architecture.

---

## 18. Deployment Guide

A possible low-cost deployment architecture is:

| Component | Hosting |
|---|---|
| React + Vite frontend | Vercel |
| Node.js + Express backend | Render |
| Python + FastAPI service | Render |
| PostgreSQL database | Supabase |
| AI provider | Google Gemini API |

Free-tier availability, quotas, sleep behavior, and storage limits can change. Review the hosting provider's current terms before deployment.

### 18.1 Deploy Frontend to Vercel

1. Open https://vercel.com/
2. Sign in with GitHub.
3. Import the ORBIT repository.
4. Select the `main` branch.
5. Set the root directory to:

```text
./
```

6. Framework preset:

```text
Vite
```

7. Build command:

```text
npm run build
```

8. Output directory:

```text
dist
```

9. Install command:

```text
npm ci
```

10. Deploy the project.

### 18.2 Configure Vercel API Rewrites

The repository contains a `vercel.json` configuration.

The API rewrite must forward `/api/*` requests to the deployed Node.js backend before the frontend fallback rule.

Example:

```json
{
  "version": 2,
  "buildCommand": "npm run build",
  "outputDirectory": "dist",
  "rewrites": [
    {
      "source": "/api/(.*)",
      "destination": "https://YOUR-NODE-SERVICE.onrender.com/api/$1"
    },
    {
      "source": "/(.*)",
      "destination": "/index.html"
    }
  ]
}
```

Replace:

```text
YOUR-NODE-SERVICE
```

with the actual Render Node.js service hostname.

Do not leave the placeholder in the production configuration.

### 18.3 Deploy Node.js Backend to Render

1. Open https://render.com/
2. Create a new Web Service.
3. Connect the ORBIT GitHub repository.
4. Select the `main` branch.
5. Set the root directory to the repository root.

Configure:

**Build Command**

```bash
npm ci
```

**Start Command**

```bash
node server/index.js
```

Configure the required environment variables:

```env
NODE_ENV=production
HOST=0.0.0.0
DATABASE_URL=YOUR_POSTGRESQL_CONNECTION_STRING
DATABASE_SSL=true
INTERNAL_API_KEY=YOUR_SHARED_INTERNAL_API_KEY
PYTHON_SERVICE_URL=https://YOUR-PYTHON-SERVICE.onrender.com
TRUST_PROXY=true
SESSION_COOKIE_SECURE=true
CORS_ORIGINS=https://YOUR-VERCEL-DOMAIN.vercel.app
```

Use the actual deployed service URLs.

`INTERNAL_API_KEY` must be the same secret configured in the Python service.

The application validates required production configuration during startup.

Use the database provider's recommended SSL configuration.

### 18.4 Deploy Python FastAPI Service to Render

1. Create another Web Service in Render.
2. Connect the same ORBIT repository.
3. Select the `main` branch.
4. Set the root directory to:

```text
python_service
```

**Build Command**

```bash
pip install -r requirements.txt
```

**Start Command**

```bash
uvicorn app.main:app --host 0.0.0.0 --port $PORT
```

Configure:

```env
INTERNAL_API_KEY=YOUR_SHARED_INTERNAL_API_KEY
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
GEMINI_MODEL=gemini-2.5-flash
```

The `INTERNAL_API_KEY` must match the value configured in the Node.js service.

### 18.5 Configure PostgreSQL

1. Open https://supabase.com/
2. Create a PostgreSQL project.
3. Open the database connection settings.
4. Copy the PostgreSQL connection string.
5. Add it to the Node.js Render service as:

```env
DATABASE_URL=YOUR_POSTGRESQL_CONNECTION_STRING
```

6. Configure the appropriate SSL settings.
7. Restart or redeploy the Node.js service.

The Node.js application executes pending migrations during startup.

Ensure the database role has sufficient permissions to create and update the application schema.

### 18.6 Configure Gemini

Create an API key through:

https://aistudio.google.com/

Add it to the Python service environment:

```env
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
GEMINI_MODEL=gemini-2.5-flash
```

### 18.7 Verify Deployment

After deploying all services, verify:

**Frontend**

```text
https://YOUR-VERCEL-DOMAIN.vercel.app
```

**Node.js API**

```text
https://YOUR-NODE-SERVICE.onrender.com/api/health
```

**Python Service**

```text
https://YOUR-PYTHON-SERVICE.onrender.com/health
```

Check that:

- Frontend loads correctly.
- API requests reach the Node.js backend.
- Node.js connects to PostgreSQL.
- Python health check succeeds.
- Node.js can communicate with Python.
- Internal authentication works.
- Analysis completes successfully.
- Document uploads and OCR work.
- Admin authentication works.

**Deployment limitations:** Free hosting tiers may sleep after inactivity, impose usage quotas, or have memory constraints. OCR dependencies can be resource-intensive. This setup is suitable for evaluation and demonstrations subject to provider limits; it is not a guarantee of always-on production availability.

---

## 19. Troubleshooting

### Problem 1 — `npm` is not recognized

Install Node.js and restart PowerShell.

Verify:

```powershell
node --version
npm --version
```

### Problem 2 — `python` is not recognized

Install Python and enable the option to add Python to PATH.

Verify:

```powershell
python --version
```

### Problem 3 — PostgreSQL connection refused

Check that the PostgreSQL service is running.

Verify:

```powershell
psql --version
```

Check your `.env` database connection string.

### Problem 4 — Database does not exist

Run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\setup-db.ps1
```

### Problem 5 — Missing Python package

Activate the Python environment and reinstall requirements:

```powershell
cd python_service
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

### Problem 6 — `ModuleNotFoundError: No module named 'docx'`

Install the package:

```powershell
python -m pip install python-docx
```

The Python import name is `docx`, while the package name is `python-docx`.

### Problem 7 — Python service unavailable

Check that the Python service is running.

Test:

```text
http://127.0.0.1:8001/health
```

Verify `PYTHON_SERVICE_URL` and `INTERNAL_API_KEY`.

### Problem 8 — API returns frontend HTML

Check the Vercel rewrite configuration.

Ensure:

- `/api/(.*)` appears before the SPA fallback.
- The Render backend URL is correct.
- The Node.js backend is running.
- The API path is forwarded correctly.

### Problem 9 — CORS errors

Check `CORS_ORIGINS` in the Node.js environment.

It must contain the actual frontend origin, for example:

```env
CORS_ORIGINS=https://your-app.vercel.app
```

Do not add unnecessary trailing slashes or wildcard origins.

### Problem 10 — Port already in use

Default local ports:

```text
5173 — Frontend
3001 — Node.js
8001 — Python
5432 — PostgreSQL
```

Stop existing services or configure different ports.

### Problem 11 — Gemini API errors

Check:

- API key validity.
- Gemini model configuration.
- API quota.
- Network connectivity.

The application may use rule-based analysis for supported workflows when Gemini is unavailable.

---

## 20. Security Considerations

ORBIT handles client requirements and project information. Security must be considered during development and deployment.

Follow these practices:

1. Never commit `.env` files.
2. Never expose API keys in frontend code.
3. Use strong PostgreSQL credentials.
4. Use a unique `INTERNAL_API_KEY`.
5. Keep internal Python endpoints protected.
6. Use HTTPS in production.
7. Keep production demo-admin authentication disabled.
8. Use secure session cookie settings.
9. Configure trusted proxy settings correctly.
10. Restrict CORS to trusted frontend origins.
11. Keep dependencies updated.
12. Avoid logging passwords, tokens, and confidential client information.

---

## 21. Future Scope

Potential improvements include:

- Additional document formats.
- Improved multilingual OCR.
- Advanced requirement conflict detection.
- More sophisticated confidence scoring.
- Project management tool integrations.
- Team collaboration.
- Advanced audit and compliance reporting.
- More AI model options.
- Improved analytics and reporting.
- Automated project scope comparison.

---

## 22. Contributing

Contributions and improvements are welcome.

### Development Workflow

1. Fork the repository.
2. Clone your fork.
3. Create a feature branch.
4. Install dependencies.
5. Implement your changes.
6. Run relevant tests.
7. Create a pull request.

Example:

```bash
git clone https://github.com/anushkabhaykar/orbit.git
cd orbit
git checkout main
git pull origin main
git checkout -b feature/your-feature-name
```

Before submitting changes:

```bash
npm ci
npm test
npm run test:server
npm run test:admin
npm run test:prod
npm run test:python
npm run build
```

Do not commit secrets, generated builds, virtual environments, or dependency folders.

---

## 23. License

Add the project's chosen license before distributing ORBIT under an open-source license.

Until a license is added, do not assume that the source code is licensed for unrestricted reuse.

---

## Project Information

**Project Name:** ORBIT — Brief Clarity Engine

**Category:** AI-powered Requirement Clarification Platform

**Architecture:** React + Node.js + Python + PostgreSQL

**Repository:** https://github.com/anushkabhaykar/orbit

**Primary Branch:** `main`

**Purpose:** Convert unstructured client communications into clear, structured, evidence-linked project briefs.

---

*ORBIT — From unclear conversations to clear project requirements.*