# Automated Resume Analysis System

<p align="left">
  <a href="https://skillicons.dev">
    <img src="https://skillicons.dev/icons?i=tailwind,typescript,nextjs,redux,py,fastapi,redis,postgres,supabase,nginx,cloudflare,docker,linux" />
  </a>
</p>

The **Automated Resume Analysis System** is an enterprise-grade recruitment ecosystem designed to streamline the hiring lifecycle for **Mariwasa Siam Ceramics Inc.** Leveraging Natural Language Processing (NLP), asynchronous task processing, and real-time synchronization, the system transforms unstructured resume documents into structured insights—enabling HR teams to screen talent with speed and precision.

---

## Core Ecosystem: The Three Portals

### 1. Candidate Portal
- **8-Step Structured Application Form (Optional Resume Auto-Fill)**: Fill out a reusable structured profile (Personal & Contact, Education, Work Experience, Skills, Certifications & Trainings, Languages & Availability, Documents, Review & Confirm) with autosave draft. Uploading a resume is optional — when uploaded with recorded consent, Gemini extracts fields marked `"Filled from your resume"`, leaves unclear fields blank and highlighted, never overwrites typed entries without asking, and keeps the login email intact.
- **Accessible Modal Reminders**: Multi-page keyboard-accessible, focus-trapped reminder modals before upload/consent, follow-up questions, and final submission (with `"Don't show again"` for tips and a reopenable tips icon).
- **General Application (Find Matching Jobs)**: Complete your profile once to see suitable Active positions ordered by fit with 1–2 plain-language reasons (zero percentages), save jobs for later, opt into new-opening alerts, and jump straight to follow-up questions without re-uploading.
- **Specific Job Flow & Server Eligibility Gate**: Checks Active status and 3-active-application limit -> form -> grouped follow-up questions -> deterministic eligibility check (default `>= 80%`, configurable, with re-check allowance and neutral feedback — applicants never see percentages, scores, or weights). If Gemini is transiently unavailable, applications are queued as `"Eligibility check pending"` and retried by Celery.
- **Full 8-Stage Application Tracking**: Submitted, Under Review, Shortlisted, Initial Interview, Assessment (with one-attempt timed autosave assessment taking), Final Interview, Decision, and Offer (Accept / Decline / Expired; contract signing and onboarding happen outside the system).
- **HR-Started Messaging**: Direct messaging channel initiated by HR recruiters.

### 2. HR Screening Portal
- **Recruitment Dashboard**: Real-time analytics on total applicant volume, hiring funnels, and department distribution.
- **Candidate Screening & Ranking**: Full deterministic match scores (40% Skills / 30% Experience / 15% Education / 10% Certifications / 5% Completeness, with per-job overrides) and per-criterion explanations retained for HR/Admin.
- **Job Posting & Assessment Management**: Full lifecycle (`Draft` / `Active` / `Closed` / `Archived`), per-job eligibility threshold (default 80) and required documents, plus Gemini-drafted job-specific assessments (edit, reorder, add/delete, preview, answer keys kept on server, HR approval required before Active).
- **Assessment Review, Final Interview, Decision & Offers**: Send assessments (or auto-send after Passed Initial Interview), review MCQ auto-scores and confirm Gemini-suggested open-answer scores (no automatic rejection), schedule onsite/online Initial and Final Interviews (meeting link required for online + Google Calendar sync), record Selected / Not Selected decisions, and send formal Job Offers.
- **Real-Time Alerts**: Instant WebSocket alerts for incoming applications and candidate messages.

### 3. Admin Control Center
- **User & Role Management**: Centralized oversight of accounts, credentials, and role permissions (Admin, HR, Candidate).
- **AI Service Check & Gate Defaults**: One-click Gemini health check (key present, model valid, status/error category, latency — zero secrets), configurable global eligibility threshold and max re-checks, and Not-Eligible Attempts audit log.
- **Audit Logging & Data Retention**: Activity audit trail, retention anonymization scheduler, and soft-delete / withdrawal rules.

---

## AI & Deterministic Scoring Architecture

### Unified Gemini Service Layer (`backend/app/services/gemini_service.py`)
All Gemini calls pass through a single backend service module supporting single-key (`GEMINI_API_KEY`) or rotating multi-key pools (`GEMINI_API_KEYS`), Pydantic-validated JSON schemas, temperature `0.0`, timeouts, retry with backoff, SHA-256 input-hash caching, versioned prompts (`backend/app/prompts/v1/`), recorded AI consent, and PII-free structured logging. Gemini handles:
1. Resume -> structured form extraction (including PyMuPDF page-image vision fallback for scanned PDFs)
2. Plain-language job recommendation reasons (percentages strictly stripped)
3. Grouped follow-up questions for unconfirmed requirements
4. Canonical normalization of skills, education levels, and certifications
5. Job-specific assessment drafting (~10 job-relevant MCQ + short scenario questions)
6. Suggested scores for open-ended assessment answers (HR always confirms)

### Deterministic Rule-Based Match Scoring (`use_ai=False`)
Final numeric match scores and eligibility pass/fail decisions are computed 100% deterministically on structured/normalized fields (same inputs always produce the exact same score) using the thesis weights **40% Skills / 30% Experience / 15% Education / 10% Certifications / 5% Completeness** (with per-job overrides), Philippine 1–8 education hierarchy, and `"None"`/empty requirements treated as `"Not required"`.

---

## Technical Architecture

| Layer | Technologies |
|---|---|
| **Frontend** | Next.js 15 (App Router), TypeScript, Tailwind CSS v4, Redux Toolkit, Nginx |
| **Backend** | FastAPI (Python 3.12), SQLAlchemy 2.0 (Async), Pydantic v2, spaCy NLP |
| **Worker Queue** | Celery, Redis 7 (Alpine) |
| **Database** | PostgreSQL 16 (Alpine) with asyncpg connection pooling |
| **Storage & Network** | Supabase Storage (Resumes, Profile Images & Resume Photos), Cloudflare Quick Tunnel |

---

## Architecture & Project Structure

```
automated_resume_analysis/
├── start.sh                    # Orchestration script for containers & Cloudflare tunnel
├── docker-compose.yml          # Container configuration for full application stack
├── .env                        # Central environment configuration
├── backend/                    # FastAPI & Celery backend application
│   ├── main.py                 # Single unified FastAPI application & startup runner
│   ├── Dockerfile              # Python 3.12 production container
│   ├── requirements.txt        # Backend dependencies
│   ├── reset-db.sh             # Database migration and seed script
│   └── app/
│       ├── celery_app.py       # Celery task queue initialization
│       ├── tasks.py            # Celery background workers (AI processing)
│       ├── controllers/        # Thin HTTP routers (Admin, Auth, HR, Candidate, Jobs)
│       ├── services/           # Core domain business logic & third-party integrations
│       ├── repositories/       # Asynchronous database access layer (SQLAlchemy 2.0)
│       ├── models/             # Relational ORM models (PostgreSQL)
│       ├── schemas/            # Pydantic v2 validation models & response DTOs
│       ├── extractors/         # Deterministic resume parsing & spaCy NLP engine
│       │   ├── content/        # Section parsers (skills, experience, education, contact)
│       │   ├── file/           # File format readers (PDF, DOCX, TXT)
│       │   └── nlp/            # spaCy singleton engine & PhraseMatcher pipeline
│       └── utils/              # Infrastructure helpers (auth, DB session, cache, WebSockets)
└── frontend/                   # Next.js 15 TypeScript frontend application
    ├── dev.mjs                 # Dev server runner with port and host flag handling
    ├── next.config.mjs         # Standalone configuration & reverse proxy API rewrites
    ├── postcss.config.mjs      # Tailwind CSS PostCSS plugin configuration
    ├── package.json            # Scripts & dependencies
    ├── tsconfig.json           # TypeScript configuration with path aliases (@/*)
    ├── public/                 # Static branding assets and illustrations
    └── src/
        ├── app/                # Next.js App Router route segments
        │   ├── layout.tsx      # Root application layout
        │   ├── providers.tsx   # Redux Toolkit, Toast, and Navigation providers
        │   ├── globals.css     # Global styles & Tailwind imports
        │   ├── (public)/       # Public routes (Landing, Careers, Smart Upload)
        │   ├── (auth)/         # Authentication routes (Login, Register, Password Reset)
        │   ├── admin/          # Admin portal routes
        │   ├── hr/             # HR screening and management portal routes
        │   └── candidate/      # Candidate portal routes
        ├── views/              # Page view implementations
        ├── components/         # Reusable UI component library
        ├── redux/              # Redux Toolkit state store & RTK Query slices
        ├── services/           # Axios HTTP clients and API services
        ├── types/              # TypeScript interfaces and type definitions
        └── utils/              # Navigation adapter, formatting, and file export helpers
```

---

## Quick Start: One-Click Application & Cloudflare Tunnel

To start the complete application ecosystem (PostgreSQL, Redis, FastAPI Backend, Celery AI Worker, Next.js Frontend, and Cloudflare Tunnel) with automatic environment synchronization:

```bash
./start.sh
```

### CLI Command Options

| Command | Description |
|---|---|
| `./start.sh` | Build & start all services, generate a live Cloudflare tunnel, and configure CORS |
| `./start.sh -q` or `--quick` | Fast start without rebuilding container images |
| `./start.sh -b` or `--rebuild` | Force a clean rebuild of all containers (`--no-cache`) |
| `./start.sh -r` or `--restart` | Restart all services and regenerate a fresh Cloudflare tunnel |
| `./start.sh -s` or `--stop` | Stop all running services gracefully |
| `./start.sh --status` | Check container health and verify live Cloudflare tunnel status |
| `./start.sh --logs [service]` | Stream service logs (e.g. `./start.sh --logs backend` or all) |
| `./start.sh --seed` | Seed default Mariwasa job openings and HR staff accounts |

### Development Data Reset & Job Seeding
- **Reset test data**: `python backend/scripts/reset_dev_data.py` (backs up database, purges test applicants/applications/activity, flushes Redis, keeps staff accounts).
- **Seed test jobs**: `python backend/scripts/seed_test_jobs.py` (creates 5 standardized test positions J1-J4 Active, J5 Archived, and per-job question templates).
- **Restart services**: run `powershell .\start_services.ps1` to cleanly reload backend, redis, and frontend behind your active Cloudflare tunnel.

---

## Environment Variables

Key parameters defined in `.env`:

- `DATABASE_URL`: Asynchronous PostgreSQL connection string.
- `REDIS_URL`: Redis broker and caching URI.
- `SECRET_KEY`: Cryptographic signing secret for JWT tokens.
- `FRONTEND_URL`: Permitted origins for backend CORS middleware.
- `GEMINI_API_KEYS`: Comma-separated API keys for LLM candidate evaluation rotation pool.
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`: Google Calendar OAuth 2.0 credentials for interview booking.
- `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`: Supabase Storage credentials for resumes, profile images (`profile_images`), and resume images (`resume_images`).
- `NEXT_PUBLIC_API_URL`: Frontend API base path (defaults to `/api` in production).

---

© 2026 Mariwasa Siam Ceramics Inc. — STI CS Thesis Academic Project.
