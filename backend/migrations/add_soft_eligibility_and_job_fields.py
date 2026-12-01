"""
Idempotent migration for Phase 3:
- `eligibility_evaluations` table (soft eligibility attempts + server acknowledgement timestamp)
- `job_descriptions`: `eligibility_threshold`, `required_documents`, `max_applications`, `closing_at`
- `job_applications`: structured snapshots, `eligibility_evaluation_id`, `eligibility_inputs_hash`,
  `eligibility_snapshot`, `below_minimum_proceeded`, `below_minimum_acknowledged_at`, `eligibility_flag`
"""

from __future__ import annotations

import logging
from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import AsyncConnection

logger = logging.getLogger(__name__)


def _upgrade_sync(sync_conn) -> None:
    from app.models.eligibility_evaluation import EligibilityEvaluation

    inspector = inspect(sync_conn)
    tables = set(inspector.get_table_names())
    dialect = sync_conn.dialect.name.lower()
    json_type = "JSONB" if dialect == "postgresql" else "JSON"
    bool_false = "FALSE" if dialect == "postgresql" else "0"
    float_type = "DOUBLE PRECISION" if dialect == "postgresql" else "FLOAT"

    if "eligibility_evaluations" not in tables:
        EligibilityEvaluation.__table__.create(bind=sync_conn, checkfirst=True)
        logger.info("[Migration] Created table 'eligibility_evaluations'.")
    else:
        ev_cols = {c["name"] for c in inspector.get_columns("eligibility_evaluations")}
        for col_name, col_ddl in [
            ("acknowledged_below_minimum", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
            ("acknowledged_at", "TIMESTAMP NULL"),
        ]:
            if col_name not in ev_cols:
                try:
                    sync_conn.execute(
                        text(f"ALTER TABLE eligibility_evaluations ADD COLUMN {col_name} {col_ddl}")
                    )
                except Exception as exc:
                    logger.debug("[Migration] eligibility_evaluations.%s skipped: %s", col_name, exc)

    if "job_descriptions" in tables:
        jd_cols = {c["name"] for c in inspector.get_columns("job_descriptions")}
        for col_name, col_ddl in [
            ("eligibility_threshold", f"{float_type} NULL"),
            ("required_documents", f"{json_type} NULL"),
            ("max_applications", "INTEGER NULL"),
            ("closing_at", "TIMESTAMP NULL"),
        ]:
            if col_name not in jd_cols:
                try:
                    sync_conn.execute(
                        text(f"ALTER TABLE job_descriptions ADD COLUMN {col_name} {col_ddl}")
                    )
                except Exception as exc:
                    logger.debug("[Migration] job_descriptions.%s skipped: %s", col_name, exc)

    if "job_applications" in tables:
        ja_cols = {c["name"] for c in inspector.get_columns("job_applications")}
        for col_name, col_ddl in [
            ("form_snapshot", f"{json_type} NULL"),
            ("field_sources", f"{json_type} NULL"),
            ("followup_questions", f"{json_type} NULL"),
            ("followup_answers", f"{json_type} NULL"),
            ("eligibility_evaluation_id", "INTEGER NULL"),
            ("eligibility_inputs_hash", "VARCHAR(64) NULL"),
            ("eligibility_snapshot", f"{json_type} NULL"),
            ("below_minimum_proceeded", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
            ("below_minimum_acknowledged_at", "TIMESTAMP NULL"),
            ("eligibility_flag", "VARCHAR(128) NULL"),
        ]:
            if col_name not in ja_cols:
                try:
                    sync_conn.execute(
                        text(f"ALTER TABLE job_applications ADD COLUMN {col_name} {col_ddl}")
                    )
                except Exception as exc:
                    logger.debug("[Migration] job_applications.%s skipped: %s", col_name, exc)


async def upgrade(conn: AsyncConnection) -> None:
    await conn.run_sync(_upgrade_sync)
