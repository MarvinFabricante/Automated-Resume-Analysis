"""
Idempotent migration for Phase 6:
- `assessment_assignments` table
- `assessment_review_items` table
- `job_descriptions`: `assessment_form_url`, `assessment_form_id`, `assessment_prefill_entry`,
  `assessment_deadline_days`, `assessment_instructions`, `assessment_auto_send`
"""

from __future__ import annotations

import logging
from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import AsyncConnection

logger = logging.getLogger(__name__)


def _upgrade_sync(sync_conn) -> None:
    from app.models.assessment import AssessmentAssignment, AssessmentReviewItem

    inspector = inspect(sync_conn)
    tables = set(inspector.get_table_names())
    dialect = sync_conn.dialect.name.lower()
    bool_false = "FALSE" if dialect == "postgresql" else "0"

    if "assessment_assignments" not in tables:
        AssessmentAssignment.__table__.create(bind=sync_conn, checkfirst=True)
        logger.info("[Migration] Created table 'assessment_assignments'.")

    if "assessment_review_items" not in tables:
        AssessmentReviewItem.__table__.create(bind=sync_conn, checkfirst=True)
        logger.info("[Migration] Created table 'assessment_review_items'.")

    if "job_descriptions" in tables:
        jd_cols = {c["name"] for c in inspector.get_columns("job_descriptions")}
        for col_name, col_ddl in [
            ("assessment_form_url", "VARCHAR(1024) NULL"),
            ("assessment_form_id", "VARCHAR(256) NULL"),
            ("assessment_prefill_entry", "VARCHAR(64) NULL"),
            ("assessment_deadline_days", "INTEGER NULL"),
            ("assessment_instructions", "TEXT NULL"),
            ("assessment_auto_send", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
        ]:
            if col_name not in jd_cols:
                try:
                    sync_conn.execute(
                        text(f"ALTER TABLE job_descriptions ADD COLUMN {col_name} {col_ddl}")
                    )
                except Exception as exc:
                    logger.debug("[Migration] job_descriptions.%s skipped: %s", col_name, exc)


async def upgrade(conn: AsyncConnection) -> None:
    await conn.run_sync(_upgrade_sync)
