# Mariwasa Automated Resume Analysis & Recruitment System

Enterprise recruitment platform for **Mariwasa Siam Ceramics Inc.**, featuring a structured 8-step application wizard with optional AI resume auto-fill, privacy-preserving job recommendations, soft eligibility verification, Google Forms assessments, structured interview rubrics, weighted final performance evaluation, and formal job offers.

---

## Recruitment Pipeline Overview

```text
Application Form (optional resume auto-fill) -> Review & Correct
  -> AI Job Recommendations (general path) OR Direct Position Apply
  -> Follow-Up Questions -> Soft Eligibility Check -> Submit
  -> HR Screening & Shortlisting -> Initial Interview (Onsite / Online)
  -> Assessment (Google Form) -> Final Interview (Onsite / Online)
  -> HR Decision (Selected / Not Selected) -> Job Offer (Accept / Decline / Expired)
```

### Core Safeguards & Rules
- **Applicant Privacy & Zero-Score Policy**: Applicants never see match percentages, numeric scores, points, weights, or assessment answers anywhere in the UI or API responses. Explicit AI processing consent is recorded before any Gemini call.
- **Thesis Job-Match Formula (`40/30/15/10/5`)**: Skills `40%`, Experience `30%`, Education `15%` (Philippine education hierarchy), Certifications `10%`, Completeness `5%`, with `"None"` / `"Not required"` redistribution rules.
- **Final Performance Score (`25/35/10/30` default)**: Initial Interview `25%`, Assessment `35%`, Job Match `10%`, Final Interview `30%`. Configurable globally by Admin (audit-logged) or overridden per job by HR. Missing components default to `renormalize_na_pending_incomplete` (re-normalizes `"Not applicable"` components such as jobs without an assessment to `100%`, while marking incomplete stages `"Pending"`).
- **Role Boundaries**:
  - **HR**: Exclusive ownership of job lifecycle (`DRAFT` / `ACTIVE` / `CLOSED` / `ARCHIVED`, auto-close by duration or submission cap), screening, shortlisting, onsite/online interview scheduling (requiring valid meeting URLs for online interviews), interview scorecards, assessment review, final decisions, and job offers.
  - **Admin**: Read-only job oversight, user & role management, audit logs, interview rubric & final weight defaults, and data retention controls.
  - **Applicant**: Reusable profile & autosaved 8-step application wizard, up to **3 active applications** at a time, honesty reminder modals, HR-started application chat, embedded Google Form assessment taking, 8-stage application tracker, withdrawal, and job offer acceptance/decline.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | Next.js 15 (App Router), React, TypeScript, Redux Toolkit, Tailwind CSS |
| **Backend** | FastAPI, SQLAlchemy 2.0 (Async), Pydantic v2, spaCy + Deterministic Parsers, Google Gemini (`google-genai`), Google Forms API v1 |
| **Queue & Scheduler** | Celery Worker + Celery Beat, Redis 7 |
| **Database & Storage** | PostgreSQL 16 (`asyncpg`, SQLite test fallback), Supabase Storage / Local Uploads |

---

## Environment Setup

1. Copy `.env.example` to `.env` (and `backend/.env` for local non-Docker runs) and populate credentials:
   ```bash
   cp .env.example .env
   ```
2. **Gemini API Setup** (server-side only):
   - Set `GEMINI_API_KEYS` (comma-separated failover pool) or `GEMINI_API_KEY`, and `GEMINI_MODEL=gemini-2.5-flash`.
   - If Gemini is unavailable or rate-limited, resume extraction, recommendations, follow-up questions, and soft eligibility automatically fall back to deterministic local rules without blocking applicants.
3. **Google Forms Assessment Setup** (optional API sync + built-in fallbacks):
   - Enable the **Google Forms API** in Google Cloud Console and create a Service Account.
   - Set `GOOGLE_SERVICE_ACCOUNT_FILE=/path/to/service-account.json` (or `GOOGLE_FORMS_SERVICE_ACCOUNT_JSON`) and `GOOGLE_SERVICE_ACCOUNT_EMAIL`.
   - In Google Forms, enable **Make this a quiz**, add a Short Answer question containing **Application Code**, and share the Form (Viewer) with `GOOGLE_SERVICE_ACCOUNT_EMAIL`.
   - If API credentials are not configured, HR can still score assessments via **Google Forms CSV export upload** or **manual score entry**.

---

## Running the Stack

### Option A: Docker Compose / One-Click Script
```bash
./start.sh
```

### Option B: Local Development Processes
```bash
# 1. FastAPI Backend (port 8000)
cd backend
./.venv/bin/uvicorn main:app --host 0.0.0.0 --port 8000 --reload

# 2. Celery Worker & Beat Scheduler (auto-close jobs, Google Forms polling, offer expiry, retention)
cd backend
./.venv/bin/celery -A app.celery_app.celery_app worker --beat --loglevel=info

# 3. Next.js Frontend (port 3000)
cd frontend
npm run dev
```

### Health Check
`GET /health` returns non-sensitive readiness status for PostgreSQL/SQLite, Redis, Gemini key-pool configuration, and Google Forms integration without exposing any keys or credentials.

---

## Running Automated Tests

All external Gemini and Google Forms calls are mocked in the test suites:

```bash
# Backend unit & integration tests (Phases 1–8 + core lifecycle & hierarchy rules)
PYTHONPATH=backend backend/.venv/bin/pytest -q -o asyncio_mode=auto \
  backend/tests/services/test_phase1_gemini_service.py \
  backend/tests/services/test_phase2_application_form.py \
  backend/tests/services/test_phase3_soft_eligibility.py \
  backend/tests/services/test_phase4_general_application.py \
  backend/tests/services/test_phase5_job_management_autoclose.py \
  backend/tests/services/test_phase6_google_forms_assessment.py \
  backend/tests/services/test_phase7_scores_decision_offer.py \
  backend/tests/services/test_phase8_health_and_privacy_audit.py \
  backend/tests/services/test_matching_hierarchy_and_novalue.py \
  backend/tests/test_tracking_shortlist_withdrawn_fixes.py \
  backend/tests/test_recruitment_lifecycle_rules.py

# Frontend unit tests & TypeScript typecheck
node --test frontend/tests/*.test.mjs
frontend/node_modules/.bin/tsc -p frontend/tsconfig.json --noEmit
```
