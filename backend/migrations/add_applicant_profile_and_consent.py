"""
Idempotent migration for `applicant_profiles` table (AI-processing consent + structured profile).
Compatible with both PostgreSQL and SQLite.
"""

from __future__ import annotations

import logging
from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import AsyncConnection

logger = logging.getLogger(__name__)


def _upgrade_sync(sync_conn) -> None:
    from app.models.applicant_profile import ApplicantProfile

    inspector = inspect(sync_conn)
    tables = set(inspector.get_table_names())
    if "applicant_profiles" not in tables:
        ApplicantProfile.__table__.create(bind=sync_conn, checkfirst=True)
        logger.info("[Migration] Created table 'applicant_profiles'.")
        return

    existing_cols = {c["name"] for c in inspector.get_columns("applicant_profiles")}
    dialect = sync_conn.dialect.name.lower()
    json_type = "JSONB" if dialect == "postgresql" else "JSON"
    bool_false = "FALSE" if dialect == "postgresql" else "0"

    required_columns = [
        ("ai_consent_given", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
        ("ai_consent_at", "TIMESTAMP NULL"),
        ("ai_consent_version", "VARCHAR(32) DEFAULT 'v1'"),
        ("field_sources", f"{json_type}"),
        ("uncertain_fields", f"{json_type}"),
        ("notify_new_openings", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
        ("saved_job_ids", f"{json_type}"),
        ("dismissed_tip_modals", f"{json_type}"),
        ("draft_step", "INTEGER NOT NULL DEFAULT 1"),
        ("draft_updated_at", "TIMESTAMP NULL"),
    ]
    for col_name, col_ddl in required_columns:
        if col_name not in existing_cols:
            try:
                sync_conn.execute(
                    text(f"ALTER TABLE applicant_profiles ADD COLUMN {col_name} {col_ddl}")
                )
            except Exception as exc:
                logger.debug("[Migration] Column %s skipped: %s", col_name, exc)


async def upgrade(conn: AsyncConnection) -> None:
    await conn.run_sync(_upgrade_sync)
