import os
import sys
import logging
from contextlib import asynccontextmanager

# Ensure the backend directory is in sys.path so app.* modules resolve cleanly
backend_dir = os.path.dirname(os.path.abspath(__file__))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

import uvicorn
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.utils.limiter import limiter
from app.utils.database import engine, Base, get_db
from app.models import *
from app.controllers.auth_controller import router as auth_router
from app.controllers.admin_controller import router as admin_router
from app.controllers.hr_controller import router as hr_router
from app.controllers.candidate_controller import router as candidate_router
from app.controllers.resume_controller import router as resume_router
from app.controllers.job_application_controller import router as job_application_router
from app.controllers.notification_controller import router as notification_router
from app.controllers.job_matching_controller import router as job_matching_router
from app.controllers.chat_controller import router as chat_router
from app.controllers.interview_controller import router as interview_router
from app.controllers.system_config_controller import router as system_config_router
from app.controllers.physical_resume_controller import router as physical_resume_router
from app.controllers.applicant_flow_controller import router as applicant_flow_router
from app.controllers.job_controller import router as job_router
from app.controllers.assessment_controller import router as assessment_router
from app.controllers.phase7_evaluation_controller import router as phase7_evaluation_router
from app.controllers.guest_controller import router as guest_router
from app.utils.guest_middleware import GuestPermissionMiddleware

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

origins = [
    "http://localhost",
    "http://localhost:80",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://192.168.1.15:5173",
]

frontend_url = os.getenv("FRONTEND_URL")
if frontend_url:
    origins.append(frontend_url)
    for url in frontend_url.split(","):
        cleaned = url.strip().rstrip("/")
        if cleaned and cleaned not in origins:
            origins.append(cleaned)

for env_name in ("PUBLIC_BASE_URL", "APP_PUBLIC_URL", "FRONTEND_PUBLIC_URL"):
    configured_origin = os.getenv(env_name)
    if configured_origin:
        cleaned = configured_origin.strip().rstrip("/")
        if cleaned and cleaned not in origins:
            origins.append(cleaned)


async def ensure_application_analysis_columns(conn):
    """
    Existing deployments already have job_applications, and create_all() will not
    add new columns. Keep this narrow so the HR applications view does not 500
    before the manual migration has been run.
    """
    columns = {
        "skills_score": "DOUBLE PRECISION",
        "experience_score": "DOUBLE PRECISION",
        "education_score": "DOUBLE PRECISION",
        "resume_url": "VARCHAR",
        "skills_reason": "VARCHAR",
        "experience_reason": "VARCHAR",
        "education_reason": "VARCHAR",
        "matched_skills": "JSON",
        "missing_skills": "JSON",
        "relevant_experience": "VARCHAR",
        "experience_gaps": "VARCHAR",
        "required_degree": "VARCHAR",
        "candidate_degree": "VARCHAR",
        "recommendations": "JSON",
        "ai_summary": "VARCHAR",
        "strengths": "JSON",
        "weaknesses": "JSON",
        "ai_powered": "BOOLEAN DEFAULT FALSE",
        "hr_shortlist_notes": "TEXT",
        "is_flagged_for_review": "BOOLEAN DEFAULT FALSE",
        "review_flag_reason": "VARCHAR",
        "source": "VARCHAR DEFAULT 'Online'",
        "certifications": "VARCHAR",
        "certifications_score": "DOUBLE PRECISION",
        "certifications_reason": "VARCHAR",
        "required_certifications": "VARCHAR",
        "candidate_certifications": "VARCHAR",
        "work_experiences": "JSON",
        "total_experience_months": "INTEGER",
        "education_entries": "JSON",
        "highest_educational_attainment": "VARCHAR",
        "completeness_score": "DOUBLE PRECISION",
        "completeness_status": "VARCHAR",
        "missing_sections": "JSON",
        "applied_weights": "JSON",
        "import_origin": "VARCHAR",
        "imported_by": "VARCHAR",
        "user_id": "INTEGER REFERENCES users(id) ON DELETE SET NULL",
        "resume_email": "VARCHAR",
        "contact_email": "VARCHAR",
        "clarification_responses": "JSON",
        "requirement_evaluations": "JSON",
    }

    dialect = conn.dialect.name
    for column_name, column_type in columns.items():
        try:
            if dialect == "sqlite":
                existing = await conn.execute(text("PRAGMA table_info(job_applications)"))
                existing_names = {row[1] for row in existing.fetchall()}
                if column_name not in existing_names:
                    sqlite_type = "TEXT" if column_type in ("VARCHAR", "JSON") else column_type
                    await conn.execute(text(f"ALTER TABLE job_applications ADD COLUMN {column_name} {sqlite_type}"))
            else:
                await conn.execute(text(
                    f"ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS {column_name} {column_type}"
                ))
        except Exception as e:
            logger.warning(f"Could not ensure job_applications.{column_name}: {e}")

    # Ensure per-job scoring weights column in job_descriptions table
    try:
        if dialect == "sqlite":
            existing = await conn.execute(text("PRAGMA table_info(job_descriptions)"))
            if "scoring_weights" not in {row[1] for row in existing.fetchall()}:
                await conn.execute(text("ALTER TABLE job_descriptions ADD COLUMN scoring_weights TEXT"))
        else:
            await conn.execute(text("ALTER TABLE job_descriptions ADD COLUMN IF NOT EXISTS scoring_weights JSON"))
    except Exception as e:
        logger.warning(f"Could not ensure job_descriptions.scoring_weights: {e}")

    # Ensure google_credentials and related fields in users table
    user_columns = {
        "google_credentials": "TEXT",
        "google_access_token": "VARCHAR",
        "google_refresh_token": "VARCHAR",
        "google_token_expiry": "TIMESTAMP",
        "google_linked": "BOOLEAN DEFAULT FALSE",
        "is_online": "BOOLEAN DEFAULT FALSE",
        "last_active": "TIMESTAMP",
    }
    for col_name, col_type in user_columns.items():
        try:
            if dialect == "sqlite":
                existing = await conn.execute(text("PRAGMA table_info(users)"))
                existing_names = {row[1] for row in existing.fetchall()}
                if col_name not in existing_names:
                    sqlite_type = "TEXT" if col_type in ("VARCHAR", "TIMESTAMP") else col_type
                    await conn.execute(text(f"ALTER TABLE users ADD COLUMN {col_name} {sqlite_type}"))
            else:
                await conn.execute(text(f"ALTER TABLE users ADD COLUMN IF NOT EXISTS {col_name} {col_type}"))
        except Exception as e:
            logger.warning(f"Could not ensure users.{col_name}: {e}")


async def ensure_archived_conversations_table(conn):
    """
    Ensure the archived_conversations table exists in PostgreSQL or SQLite.
    """
    try:
        dialect = conn.dialect.name
        if dialect == "sqlite":
            await conn.execute(text("""
                CREATE TABLE IF NOT EXISTS archived_conversations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    contact_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    archived_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    CONSTRAINT uq_user_contact_archive UNIQUE (user_id, contact_id)
                )
            """))
        else:
            await conn.execute(text("""
                CREATE TABLE IF NOT EXISTS archived_conversations (
                    id SERIAL PRIMARY KEY,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    contact_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    archived_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
                    CONSTRAINT uq_user_contact_archive UNIQUE (user_id, contact_id)
                )
            """))
    except Exception as e:
        logger.warning(f"Could not ensure archived_conversations table: {e}")


async def ensure_interview_voice_columns(conn):
    """
    Ensure voice notification columns in interviews table exist.
    """
    columns = {
        "call_status": "VARCHAR DEFAULT 'PENDING'",
        "call_attempts": "INTEGER DEFAULT 0",
        "last_call_at": "TIMESTAMP",
        "next_retry_at": "TIMESTAMP",
        "candidate_response": "VARCHAR",
        "call_language": "VARCHAR DEFAULT 'bilingual'",
        "verbal_notes": "TEXT",
        "sms_backup_sent": "BOOLEAN DEFAULT FALSE",
        "is_combined": "BOOLEAN DEFAULT FALSE",
        "combined_application_ids": "JSON",
        "location": "VARCHAR",
        "interview_type": "VARCHAR DEFAULT 'Not specified'",
        "instructions": "TEXT",
        "platform": "VARCHAR",
    }
    dialect = conn.dialect.name
    for column_name, column_type in columns.items():
        try:
            if dialect == "sqlite":
                existing = await conn.execute(text("PRAGMA table_info(interviews)"))
                existing_names = {row[1] for row in existing.fetchall()}
                if column_name not in existing_names:
                    sqlite_type = "TEXT" if ("VARCHAR" in column_type or "TEXT" in column_type or "TIMESTAMP" in column_type or "JSON" in column_type) else ("INTEGER" if "INTEGER" in column_type else "BOOLEAN")
                    await conn.execute(text(f"ALTER TABLE interviews ADD COLUMN {column_name} {sqlite_type}"))
            else:
                await conn.execute(text(
                    f"ALTER TABLE interviews ADD COLUMN IF NOT EXISTS {column_name} {column_type}"
                ))
        except Exception as e:
            logger.warning(f"Could not ensure interviews.{column_name}: {e}")

    # Ensure message extensions (REQ059-REQ063)
    msg_columns = {
        "application_id": "INTEGER",
        "message_type": "VARCHAR DEFAULT 'general'",
        "read_at": "TIMESTAMP",
    }
    for col_name, col_type in msg_columns.items():
        try:
            if dialect == "sqlite":
                existing = await conn.execute(text("PRAGMA table_info(messages)"))
                existing_names = {row[1] for row in existing.fetchall()}
                if col_name not in existing_names:
                    sqlite_type = "TEXT" if "VARCHAR" in col_type or "TIMESTAMP" in col_type else "INTEGER"
                    await conn.execute(text(f"ALTER TABLE messages ADD COLUMN {col_name} {sqlite_type}"))
            else:
                await conn.execute(text(f"ALTER TABLE messages ADD COLUMN IF NOT EXISTS {col_name} {col_type}"))
        except Exception as e:
            logger.warning(f"Could not ensure messages.{col_name}: {e}")


async def ensure_physical_resumes_table(conn):
    """
    Ensure the physical_resumes table exists in PostgreSQL or SQLite.
    """
    try:
        dialect = conn.dialect.name
        if dialect == "sqlite":
            await conn.execute(text("""
                CREATE TABLE IF NOT EXISTS physical_resumes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    hr_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                    candidate_name TEXT NOT NULL,
                    candidate_email TEXT,
                    candidate_phone TEXT,
                    target_job_id INTEGER REFERENCES job_descriptions(id) ON DELETE SET NULL,
                    target_job_title TEXT,
                    physical_location TEXT,
                    submission_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    filename TEXT NOT NULL,
                    file_url TEXT NOT NULL,
                    storage_path TEXT,
                    file_size INTEGER,
                    file_type TEXT,
                    status TEXT DEFAULT 'RECEIVED',
                    notes TEXT,
                    parsed_data JSON,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """))
        else:
            await conn.execute(text("""
                CREATE TABLE IF NOT EXISTS physical_resumes (
                    id SERIAL PRIMARY KEY,
                    hr_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                    candidate_name VARCHAR NOT NULL,
                    candidate_email VARCHAR,
                    candidate_phone VARCHAR,
                    target_job_id INTEGER REFERENCES job_descriptions(id) ON DELETE SET NULL,
                    target_job_title VARCHAR,
                    physical_location VARCHAR,
                    submission_date TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
                    filename VARCHAR NOT NULL,
                    file_url VARCHAR NOT NULL,
                    storage_path VARCHAR,
                    file_size INTEGER,
                    file_type VARCHAR,
                    status VARCHAR DEFAULT 'RECEIVED',
                    notes TEXT,
                    parsed_data JSON,
                    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
                    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
                )
            """))
    except Exception as e:
        logger.warning(f"Could not ensure physical_resumes table: {e}")


async def ensure_cascade_delete_constraints(conn):
    """
    Ensure foreign key constraints referencing users have appropriate ON DELETE CASCADE or SET NULL rules.
    """
    if conn.dialect.name != "postgresql":
        return

    fk_definitions = [
        ("candidates", "candidates_id_fkey", "FOREIGN KEY (id) REFERENCES users(id) ON DELETE CASCADE"),
        ("hr_staffs", "hr_staffs_id_fkey", "FOREIGN KEY (id) REFERENCES users(id) ON DELETE CASCADE"),
        ("admins", "admins_id_fkey", "FOREIGN KEY (id) REFERENCES users(id) ON DELETE CASCADE"),
        ("messages", "messages_sender_id_fkey", "FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE"),
        ("messages", "messages_receiver_id_fkey", "FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE"),
        ("audit_logs", "audit_logs_user_id_fkey", "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL"),
        ("interviews", "interviews_interviewer_id_fkey", "FOREIGN KEY (interviewer_id) REFERENCES users(id) ON DELETE SET NULL"),
        ("interview_panelists", "interview_panelists_user_id_fkey", "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE"),
        ("resumes", "resumes_candidate_id_fkey", "FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE"),
    ]

    for table, constraint_name, fk_def in fk_definitions:
        try:
            res = await conn.execute(text(f"""
                SELECT rc.delete_rule 
                FROM information_schema.referential_constraints rc
                WHERE rc.constraint_name = '{constraint_name}';
            """))
            row = res.fetchone()
            expected_rule = "CASCADE" if "CASCADE" in fk_def else "SET NULL"
            if row and row[0] == expected_rule:
                continue

            await conn.execute(text(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS {constraint_name};"))
            await conn.execute(text(f"ALTER TABLE {table} ADD CONSTRAINT {constraint_name} {fk_def};"))
        except Exception as e:
            logger.debug(f"Notice on ensuring FK {constraint_name}: {e}")


async def ensure_performance_indexes(conn):
    """Ensure B-Tree indexes exist for fast dashboard querying and large dataset loads."""
    index_ddls = [
        "CREATE INDEX IF NOT EXISTS idx_job_applications_created_at ON job_applications (created_at)",
        "CREATE INDEX IF NOT EXISTS idx_job_applications_job_id ON job_applications (job_id)",
        "CREATE INDEX IF NOT EXISTS idx_job_applications_user_id ON job_applications (user_id)",
        "CREATE INDEX IF NOT EXISTS idx_job_applications_status ON job_applications (status)",
        "CREATE INDEX IF NOT EXISTS idx_job_applications_match_score ON job_applications (match_score)",
        "CREATE INDEX IF NOT EXISTS idx_job_applications_candidate_email ON job_applications (candidate_email)",
        "CREATE INDEX IF NOT EXISTS idx_interviews_start_time ON interviews (start_time)",
        "CREATE INDEX IF NOT EXISTS idx_interviews_job_application_id ON interviews (job_application_id)",
        "CREATE INDEX IF NOT EXISTS idx_interviews_status ON interviews (status)",
    ]
    for ddl in index_ddls:
        try:
            await conn.execute(text(ddl))
        except Exception as e:
            logger.debug(f"Notice on ensuring index: {e}")


async def create_tables():
    from app.models.user import User
    from app.models.candidate import Candidate
    from app.models.hr import HR
    from app.models.admin import Admin
    from app.models.resume import Resume
    from app.models.job_application import JobApplication
    from app.models.notification import Notification
    from app.models.message import Message, ArchivedConversation, ApplicationThread, MessageReport, ArchivedThread
    from app.models.password_reset import PasswordReset
    from app.models.interview import Interview, InterviewLog, VoiceCallRecord
    from app.models.system_config import SystemConfig, FormTemplate
    from app.models.physical_resume import PhysicalResume
    from app.models.account_otp import AccountOTP
    from app.models.retention_run_log import RetentionRunLog
    from app.models.applicant_profile import ApplicantProfile
    from app.models.eligibility_evaluation import EligibilityEvaluation

    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
            await ensure_application_analysis_columns(conn)
            await ensure_archived_conversations_table(conn)
            await ensure_interview_voice_columns(conn)
            await ensure_physical_resumes_table(conn)
            from migrations.add_recruitment_lifecycle_rules import upgrade as upgrade_lifecycle_rules
            await upgrade_lifecycle_rules(conn)
            from migrations.add_requirement_confirmations import upgrade as upgrade_requirement_confirmations
            await upgrade_requirement_confirmations(conn)
            from migrations.add_interview_details import upgrade as upgrade_interview_details
            await upgrade_interview_details(conn)
            from migrations.add_two_way_chat_threads import upgrade as upgrade_two_way_chat
            await upgrade_two_way_chat(conn)
            from migrations.add_applicant_profile_and_consent import upgrade as upgrade_applicant_profile
            await upgrade_applicant_profile(conn)
            from migrations.add_soft_eligibility_and_job_fields import upgrade as upgrade_soft_eligibility
            await upgrade_soft_eligibility(conn)
            from migrations.add_phase5_job_autoclose_fields import upgrade as upgrade_phase5_job_autoclose
            await upgrade_phase5_job_autoclose(conn)
            from migrations.add_phase6_google_forms_assessments import upgrade as upgrade_phase6_assessments
            await upgrade_phase6_assessments(conn)
            from migrations.add_phase7_interviews_scores_decisions_offers import upgrade as upgrade_phase7
            await upgrade_phase7(conn)
            from migrations.add_guest_application_drafts import upgrade as upgrade_guest_drafts
            await upgrade_guest_drafts(conn)
            from migrations.add_require_resume_upload import upgrade as upgrade_require_resume_upload
            await upgrade_require_resume_upload(conn)
            await ensure_cascade_delete_constraints(conn)
            await ensure_performance_indexes(conn)
    except Exception as e:
        logger.debug(f"Table creation notice (concurrent worker init): {e}")


async def seed_demo_data_if_enabled():
    if os.getenv("AUTO_SEED_DEMO_DATA", "false").lower() not in {"1", "true", "yes"}:
        return

    try:
        from seed_demo_data import seed_demo_data  # type: ignore

        await seed_demo_data()
    except Exception as e:
        logger.warning(f"Could not seed demo data: {e}")


@asynccontextmanager
async def lifespan(app_instance: FastAPI):
    await create_tables()
    await seed_demo_data_if_enabled()

    # Clean up stale user sessions (> 1 hour) and expired Google OAuth credentials on startup
    try:
        from datetime import datetime, timedelta
        async with engine.begin() as conn:
            one_hour_ago = datetime.utcnow() - timedelta(hours=1)
            await conn.execute(
                text("UPDATE users SET is_online = FALSE WHERE is_online = TRUE AND (last_active IS NULL OR last_active < :threshold)"),
                {"threshold": one_hour_ago}
            )
            await conn.execute(
                text("UPDATE users SET google_credentials = NULL, google_access_token = NULL WHERE google_token_expiry IS NOT NULL AND google_token_expiry < :now AND (google_refresh_token IS NULL OR google_refresh_token = '')"),
                {"now": datetime.utcnow()}
            )
    except Exception as e:
        logger.warning(f"Could not clean up stale user sessions on startup: {e}")

    # Initialize Redis-first architecture and cross-worker real-time listeners
    from app.utils.redis_client import is_redis_available, close_redis_pools
    from app.utils.websocket_manager import manager as ws_manager

    if await is_redis_available():
        logger.info("[Redis-First] Redis connection established. Redis-first transaction layer active.")
        await ws_manager.start_redis_listener()

        # Warm up active matching algorithm configuration in Redis
        try:
            from app.utils.database import AsyncSessionLocal
            from app.services.system_config_service import system_config_service
            async with AsyncSessionLocal() as init_session:
                active_cfg = await system_config_service.get_matching_parameters(init_session)
                logger.info(f"[Startup] Active matching config synced to Redis: {active_cfg.get('weights')}")
        except Exception as cfg_err:
            logger.warning(f"[Startup] Could not initialize matching config in Redis: {cfg_err}")
    else:
        logger.warning("[Redis-First] Redis unreachable at startup. Operating with direct source-of-truth fallback.")

    # Initialize Gemini API key pool and log non-sensitive readiness summary
    try:
        from app.services.gemini_service import get_gemini_status
        gemini_status = get_gemini_status()
        logger.info(
            "[Startup] Gemini AI status: enabled=%s health=%s total_keys=%d primary=%s models=%s",
            gemini_status.get("enabled"),
            gemini_status.get("health"),
            gemini_status.get("total_keys", 0),
            gemini_status.get("active_key_label"),
            gemini_status.get("models"),
        )
    except Exception as gemini_err:
        logger.warning(f"[Startup] Could not initialize Gemini client: {gemini_err}")

    try:
        yield
    finally:
        logger.info("[Shutdown] Cleaning up Gemini client, Redis listeners, and connection pools...")
        try:
            from app.services.gemini_service import close_gemini_client
            await close_gemini_client()
        except Exception as e:
            logger.debug(f"Error closing Gemini client: {e}")

        try:
            await ws_manager.stop_redis_listener()
        except Exception as e:
            logger.debug(f"Error stopping ws_manager listener: {e}")

        try:
            await close_redis_pools()
        except Exception as e:
            logger.debug(f"Error closing Redis pools: {e}")

        try:
            await engine.dispose()
        except Exception as e:
            logger.debug(f"Error disposing database engine: {e}")
        logger.info("[Shutdown] Cleanup completed.")


app = FastAPI(
    title="Fast API",
    redirect_slashes=False,
    description="""
    An AI-powered system for analyzing resumes and providing automated job recommendations.

    ## Features
    * **Authentication**: Secure login and registration.
    * **Resume Analysis**: Extract and process candidate data.
    * **Job Matching**: AI-driven job recommendations based on candidate profiles.
    * **Real-time Notifications**: Updates for job applications and status changes.
    """,
    version="1.0.0",
    contact={
        "name": "API Support",
        "url": "http://127.0.0.1:8000/docs",
    },
    lifespan=lifespan
)

# Rate Limiting
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)  # type: ignore

# Middleware
app.add_middleware(GuestPermissionMiddleware)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"https?://.*\.trycloudflare\.com",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Static Files
if not os.path.exists("uploads"):
    os.makedirs("uploads")
if not os.path.exists("uploads/physical_resumes"):
    os.makedirs("uploads/physical_resumes", exist_ok=True)
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")

# Include Routers
app.include_router(auth_router)
app.include_router(admin_router)
app.include_router(hr_router)
app.include_router(candidate_router)
app.include_router(resume_router)
app.include_router(job_application_router)
app.include_router(job_application_router, prefix="/job-applications")
app.include_router(notification_router)
app.include_router(job_matching_router)
app.include_router(chat_router)
app.include_router(interview_router)
app.include_router(system_config_router)
app.include_router(physical_resume_router)
app.include_router(applicant_flow_router)
app.include_router(job_router, prefix="/jobs")
app.include_router(job_router, prefix="/hr/jobs")
app.include_router(assessment_router)
app.include_router(phase7_evaluation_router)
app.include_router(guest_router)


@app.get("/", tags=["Testing"])
async def root():
    logger.info("API Documentation: http://127.0.0.1:8000/docs")
    return {
        "message": "Automated Resume Analysis with Job Recommendation!",
        "docs_url": "http://127.0.0.1:8000/docs"
    }


@app.get("/health", tags=["Health"])
async def health_check(db: AsyncSession = Depends(get_db)):
    """
    Non-sensitive readiness probe checking Database, Redis, Gemini key-pool configuration,
    and Google Forms integration without exposing any raw keys or secrets.
    """
    from app.services.assessment_service import get_assessment_setup_config
    from app.services.gemini_service import get_gemini_status
    from app.utils.redis_client import is_redis_available

    db_ok = False
    try:
        await db.execute(text("SELECT 1"))
        db_ok = True
    except Exception as db_err:
        logger.warning("Health check database probe failed: %s", db_err)

    redis_ok = False
    try:
        redis_ok = bool(await is_redis_available())
    except Exception:
        redis_ok = False

    gemini_info = {"configured": False, "enabled": False, "health": "unconfigured", "total_keys": 0, "models": []}
    try:
        gs = get_gemini_status()
        gemini_info = {
            "configured": bool(gs.get("configured")),
            "enabled": bool(gs.get("enabled")),
            "health": str(gs.get("health") or "unknown"),
            "total_keys": int(gs.get("total_keys") or 0),
            "models": list(gs.get("models") or []),
        }
    except Exception as gem_err:
        logger.warning("Health check Gemini probe failed: %s", gem_err)

    forms_info = {"api_configured": False, "fallback_modes": ["csv_upload", "manual_score"]}
    try:
        fc = get_assessment_setup_config()
        forms_info = {
            "api_configured": bool(fc.get("api_configured")),
            "fallback_modes": ["csv_upload", "manual_score"],
        }
    except Exception as f_err:
        logger.warning("Health check Google Forms probe failed: %s", f_err)

    overall = "healthy" if db_ok else "degraded"
    return {
        "status": overall,
        "checks": {
            "database": {"ok": db_ok},
            "redis": {"ok": redis_ok},
            "gemini": gemini_info,
            "google_forms": forms_info,
        },
    }


@app.get("/health", tags=["Health"])
async def health_check(db: AsyncSession = Depends(get_db)):
    """
    Non-sensitive readiness probe checking Database, Redis, Gemini key-pool configuration,
    and Google Forms integration without exposing any raw keys or secrets.
    """
    from app.services.assessment_service import get_assessment_setup_config
    from app.services.gemini_service import get_gemini_status
    from app.utils.redis_client import is_redis_available

    db_ok = False
    try:
        await db.execute(text("SELECT 1"))
        db_ok = True
    except Exception as db_err:
        logger.warning("Health check database probe failed: %s", db_err)

    redis_ok = False
    try:
        redis_ok = bool(await is_redis_available())
    except Exception:
        redis_ok = False

    gemini_info = {"configured": False, "enabled": False, "health": "unconfigured", "total_keys": 0, "models": []}
    try:
        gs = get_gemini_status()
        gemini_info = {
            "configured": bool(gs.get("configured")),
            "enabled": bool(gs.get("enabled")),
            "health": str(gs.get("health") or "unknown"),
            "total_keys": int(gs.get("total_keys") or 0),
            "models": list(gs.get("models") or []),
        }
    except Exception as gem_err:
        logger.warning("Health check Gemini probe failed: %s", gem_err)

    forms_info = {"api_configured": False, "fallback_modes": ["csv_upload", "manual_score"]}
    try:
        fc = get_assessment_setup_config()
        forms_info = {
            "api_configured": bool(fc.get("api_configured")),
            "fallback_modes": ["csv_upload", "manual_score"],
        }
    except Exception as f_err:
        logger.warning("Health check Google Forms probe failed: %s", f_err)

    overall = "healthy" if db_ok else "degraded"
    return {
        "status": overall,
        "checks": {
            "database": {"ok": db_ok},
            "redis": {"ok": redis_ok},
            "gemini": gemini_info,
            "google_forms": forms_info,
        },
    }


# Register alias in sys.modules so any legacy imports of app.main resolve to this module
sys.modules["app.main"] = sys.modules[__name__]


if __name__ == "__main__":
    port = int(os.getenv("PORT", 8000))
    host = os.getenv("HOST", "0.0.0.0")
    uvicorn.run("main:app", host=host, port=port, reload=True)
