"""
Idempotent, reversible, re-runnable migration for the Mariwasa Full-Recruitment Remodel (Phase 2).
Shared by `backend/main.py` (auto-run on startup) and `backend/migrations/remodel_full_recruitment.py` (CLI).
"""

from __future__ import annotations

from sqlalchemy import text


NEW_COLUMNS = [
    # job_applications
    ("job_applications", "form_snapshot", "JSON", "TEXT"),
    ("job_applications", "field_sources", "JSON", "TEXT"),
    ("job_applications", "followup_questions", "JSON", "TEXT"),
    ("job_applications", "followup_answers", "JSON", "TEXT"),
    ("job_applications", "eligibility_evaluation_id", "INTEGER", "INTEGER"),
    ("job_applications", "eligibility_inputs_hash", "VARCHAR(64)", "TEXT"),
    ("job_applications", "eligibility_snapshot", "JSON", "TEXT"),
    ("job_applications", "assessment_status", "VARCHAR(32)", "TEXT"),
    ("job_applications", "hr_decision", "VARCHAR(32)", "TEXT"),
    ("job_applications", "hr_decision_note", "TEXT", "TEXT"),
    ("job_applications", "hr_decision_message", "TEXT", "TEXT"),
    ("job_applications", "hr_decision_by", "VARCHAR(255)", "TEXT"),
    ("job_applications", "hr_decision_at", "TIMESTAMP", "TIMESTAMP"),
    # job_descriptions
    ("job_descriptions", "eligibility_threshold", "DOUBLE PRECISION NOT NULL DEFAULT 80.0", "REAL DEFAULT 80.0"),
    ("job_descriptions", "required_documents", "JSON", "TEXT"),
    ("job_descriptions", "assessment_enabled", "BOOLEAN NOT NULL DEFAULT FALSE", "BOOLEAN DEFAULT 0"),
    ("job_descriptions", "assessment_auto_send", "BOOLEAN NOT NULL DEFAULT FALSE", "BOOLEAN DEFAULT 0"),
    ("job_descriptions", "active_assessment_id", "INTEGER", "INTEGER"),
    # interviews
    ("interviews", "stage", "VARCHAR(32) NOT NULL DEFAULT 'INITIAL'", "TEXT DEFAULT 'INITIAL'"),
]

NEW_TABLES_ORDER = [
    "applicant_profiles",
    "eligibility_evaluations",
    "job_assessments",
    "assessment_attempts",
    "job_offers",
]

NEW_INDEXES = [
    ("idx_job_applications_elig_eval_id", "job_applications", "eligibility_evaluation_id"),
    ("idx_job_applications_elig_hash", "job_applications", "eligibility_inputs_hash"),
    ("idx_elig_eval_user_job", "eligibility_evaluations", "user_id, job_id"),
    ("idx_elig_eval_status", "eligibility_evaluations", "status"),
    ("idx_job_assessments_job_id", "job_assessments", "job_id"),
    ("idx_assessment_attempts_status", "assessment_attempts", "status"),
    ("idx_job_offers_status", "job_offers", "status"),
]


async def _table_exists(conn, table: str) -> bool:
    if conn.dialect.name == "sqlite":
        res = await conn.execute(
            text("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = :t"),
            {"t": table},
        )
        return res.first() is not None
    res = await conn.execute(
        text("SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = :t"),
        {"t": table},
    )
    return res.first() is not None


async def _column_exists(conn, table: str, column: str) -> bool:
    if not await _table_exists(conn, table):
        return False
    if conn.dialect.name == "sqlite":
        res = await conn.execute(text(f"PRAGMA table_info({table})"))
        return column in {row[1] for row in res.fetchall()}
    res = await conn.execute(
        text(
            "SELECT 1 FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = :t AND column_name = :c"
        ),
        {"t": table, "c": column},
    )
    return res.first() is not None


async def _create_new_tables(conn) -> None:
    is_sqlite = conn.dialect.name == "sqlite"
    pk = "INTEGER PRIMARY KEY AUTOINCREMENT" if is_sqlite else "SERIAL PRIMARY KEY"
    json_t = "TEXT" if is_sqlite else "JSON"
    bool_false = "0" if is_sqlite else "FALSE"
    ts_now = "CURRENT_TIMESTAMP"

    stmts = [
        f"""
        CREATE TABLE IF NOT EXISTS applicant_profiles (
            id {pk},
            user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
            personal_info {json_t} NOT NULL DEFAULT '{{}}',
            education_entries {json_t} NOT NULL DEFAULT '[]',
            work_experience_entries {json_t} NOT NULL DEFAULT '[]',
            skills {json_t} NOT NULL DEFAULT '[]',
            certifications_trainings {json_t} NOT NULL DEFAULT '[]',
            languages {json_t} NOT NULL DEFAULT '[]',
            availability {json_t} NOT NULL DEFAULT '{{}}',
            expected_salary {json_t},
            documents {json_t} NOT NULL DEFAULT '[]',
            field_sources {json_t} NOT NULL DEFAULT '{{}}',
            uncertain_fields {json_t} NOT NULL DEFAULT '[]',
            ai_consent_given BOOLEAN NOT NULL DEFAULT {bool_false},
            ai_consent_at TIMESTAMP,
            ai_consent_version VARCHAR(32) DEFAULT 'v1',
            notify_new_openings BOOLEAN NOT NULL DEFAULT {bool_false},
            saved_job_ids {json_t} NOT NULL DEFAULT '[]',
            dismissed_tip_modals {json_t} NOT NULL DEFAULT '{{}}',
            draft_step INTEGER NOT NULL DEFAULT 1,
            draft_updated_at TIMESTAMP,
            created_at TIMESTAMP NOT NULL DEFAULT {ts_now},
            updated_at TIMESTAMP NOT NULL DEFAULT {ts_now}
        )
        """,
        f"""
        CREATE TABLE IF NOT EXISTS eligibility_evaluations (
            id {pk},
            user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            job_id INTEGER NOT NULL REFERENCES job_descriptions(id) ON DELETE CASCADE,
            application_id INTEGER REFERENCES job_applications(id) ON DELETE SET NULL,
            inputs_hash VARCHAR(64) NOT NULL,
            attempt_number INTEGER NOT NULL DEFAULT 1,
            per_criterion_results {json_t} NOT NULL DEFAULT '{{}}',
            internal_score DOUBLE PRECISION,
            threshold_used DOUBLE PRECISION NOT NULL DEFAULT 80.0,
            passed BOOLEAN NOT NULL DEFAULT {bool_false},
            status VARCHAR(32) NOT NULL DEFAULT 'NOT_ELIGIBLE',
            form_snapshot {json_t} NOT NULL DEFAULT '{{}}',
            followup_questions {json_t} NOT NULL DEFAULT '[]',
            followup_answers {json_t} NOT NULL DEFAULT '[]',
            areas_needing_attention {json_t} NOT NULL DEFAULT '[]',
            candidate_name VARCHAR(255),
            candidate_email VARCHAR(255),
            created_at TIMESTAMP NOT NULL DEFAULT {ts_now},
            updated_at TIMESTAMP NOT NULL DEFAULT {ts_now}
        )
        """,
        f"""
        CREATE TABLE IF NOT EXISTS job_assessments (
            id {pk},
            job_id INTEGER NOT NULL REFERENCES job_descriptions(id) ON DELETE CASCADE,
            version INTEGER NOT NULL DEFAULT 1,
            title VARCHAR(255) NOT NULL DEFAULT 'Job-Specific Assessment',
            instructions TEXT,
            questions {json_t} NOT NULL DEFAULT '[]',
            time_limit_minutes INTEGER NOT NULL DEFAULT 30,
            passing_score DOUBLE PRECISION NOT NULL DEFAULT 70.0,
            deadline_days INTEGER NOT NULL DEFAULT 5,
            is_approved BOOLEAN NOT NULL DEFAULT {bool_false},
            approved_by VARCHAR(255),
            approved_at TIMESTAMP,
            generated_by_ai BOOLEAN NOT NULL DEFAULT {bool_false},
            created_at TIMESTAMP NOT NULL DEFAULT {ts_now},
            updated_at TIMESTAMP NOT NULL DEFAULT {ts_now}
        )
        """,
        f"""
        CREATE TABLE IF NOT EXISTS assessment_attempts (
            id {pk},
            application_id INTEGER NOT NULL UNIQUE REFERENCES job_applications(id) ON DELETE CASCADE,
            assessment_id INTEGER NOT NULL REFERENCES job_assessments(id) ON DELETE CASCADE,
            user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'SENT',
            sent_at TIMESTAMP NOT NULL DEFAULT {ts_now},
            sent_by VARCHAR(255),
            deadline_at TIMESTAMP,
            started_at TIMESTAMP,
            submitted_at TIMESTAMP,
            honesty_confirmed_at TIMESTAMP,
            answers {json_t} NOT NULL DEFAULT '{{}}',
            mcq_score DOUBLE PRECISION,
            mcq_max DOUBLE PRECISION,
            open_suggested_scores {json_t} NOT NULL DEFAULT '{{}}',
            open_confirmed_scores {json_t} NOT NULL DEFAULT '{{}}',
            total_score DOUBLE PRECISION,
            total_max DOUBLE PRECISION,
            percentage_score DOUBLE PRECISION,
            hr_notes TEXT,
            reviewed_by VARCHAR(255),
            reviewed_at TIMESTAMP,
            created_at TIMESTAMP NOT NULL DEFAULT {ts_now},
            updated_at TIMESTAMP NOT NULL DEFAULT {ts_now}
        )
        """,
        f"""
        CREATE TABLE IF NOT EXISTS job_offers (
            id {pk},
            application_id INTEGER NOT NULL UNIQUE REFERENCES job_applications(id) ON DELETE CASCADE,
            position_title VARCHAR(255) NOT NULL,
            salary VARCHAR(255) NOT NULL,
            start_date VARCHAR(64) NOT NULL,
            expiry_date TIMESTAMP NOT NULL,
            notes TEXT,
            attachment_url VARCHAR(1024),
            attachment_filename VARCHAR(255),
            status VARCHAR(32) NOT NULL DEFAULT 'OFFER_SENT',
            sent_by VARCHAR(255),
            sent_at TIMESTAMP NOT NULL DEFAULT {ts_now},
            responded_at TIMESTAMP,
            applicant_note TEXT,
            created_at TIMESTAMP NOT NULL DEFAULT {ts_now},
            updated_at TIMESTAMP NOT NULL DEFAULT {ts_now}
        )
        """,
    ]
    for sql in stmts:
        await conn.execute(text(sql))


async def apply_migration_on_conn(conn) -> None:
    """Idempotently create new tables, columns, and indexes on an open SQLAlchemy connection."""
    is_sqlite = conn.dialect.name == "sqlite"
    await _create_new_tables(conn)

    for table, col, pg_type, sqlite_type in NEW_COLUMNS:
        if not await _table_exists(conn, table):
            continue
        if not await _column_exists(conn, table, col):
            col_def = sqlite_type if is_sqlite else pg_type
            await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {col_def}"))

    for idx_name, table, cols in NEW_INDEXES:
        if await _table_exists(conn, table):
            await conn.execute(text(f"CREATE INDEX IF NOT EXISTS {idx_name} ON {table} ({cols})"))


async def downgrade_migration_on_conn(conn) -> None:
    """Reversibly drop indexes, new tables, and added columns."""
    extra_auto_indexes = [
        "ix_job_applications_eligibility_evaluation_id",
        "ix_job_applications_eligibility_inputs_hash",
    ]
    for idx_name in extra_auto_indexes:
        await conn.execute(text(f"DROP INDEX IF EXISTS {idx_name}"))
    for idx_name, _, _ in reversed(NEW_INDEXES):
        await conn.execute(text(f"DROP INDEX IF EXISTS {idx_name}"))

    for table in reversed(NEW_TABLES_ORDER):
        if await _table_exists(conn, table):
            suffix = "" if conn.dialect.name == "sqlite" else " CASCADE"
            await conn.execute(text(f"DROP TABLE IF EXISTS {table}{suffix}"))

    for table, col, _, _ in reversed(NEW_COLUMNS):
        if await _column_exists(conn, table, col):
            await conn.execute(text(f"ALTER TABLE {table} DROP COLUMN {col}"))
