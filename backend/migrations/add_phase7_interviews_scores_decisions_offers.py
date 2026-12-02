"""
Idempotent migration for Phase 7:
- `interview_scorecards`, `final_performance_snapshots`, and `job_offers` tables
- `interviews.interview_stage` ('initial' | 'final')
- `job_descriptions.final_score_weights` (JSON)
- `job_applications`: `hr_decision`, `hr_decision_note`, `hr_decision_at`, `hr_decision_by`
"""

from __future__ import annotations

import logging
from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import AsyncConnection

logger = logging.getLogger(__name__)


def _upgrade_sync(sync_conn) -> None:
    from app.models.phase7_evaluation import (
        FinalPerformanceSnapshot,
        InterviewScorecard,
        JobOffer,
    )

    inspector = inspect(sync_conn)
    tables = set(inspector.get_table_names())
    dialect = sync_conn.dialect.name.lower()
    json_type = "JSON" if dialect == "postgresql" else "TEXT"

    for table_name, model_cls in [
        ("interview_scorecards", InterviewScorecard),
        ("final_performance_snapshots", FinalPerformanceSnapshot),
        ("job_offers", JobOffer),
    ]:
        if table_name not in tables:
            model_cls.__table__.create(bind=sync_conn, checkfirst=True)
            logger.info("[Migration] Created table '%s'.", table_name)

    if "interviews" in tables:
        iv_cols = {c["name"] for c in inspector.get_columns("interviews")}
        if "interview_stage" not in iv_cols:
            try:
                sync_conn.execute(
                    text("ALTER TABLE interviews ADD COLUMN interview_stage VARCHAR(32) NOT NULL DEFAULT 'initial'")
                )
            except Exception as exc:
                logger.debug("[Migration] interviews.interview_stage skipped: %s", exc)

    if "job_descriptions" in tables:
        jd_cols = {c["name"] for c in inspector.get_columns("job_descriptions")}
        if "final_score_weights" not in jd_cols:
            try:
                sync_conn.execute(
                    text(f"ALTER TABLE job_descriptions ADD COLUMN final_score_weights {json_type} NULL")
                )
            except Exception as exc:
                logger.debug("[Migration] job_descriptions.final_score_weights skipped: %s", exc)

    if "job_applications" in tables:
        ja_cols = {c["name"] for c in inspector.get_columns("job_applications")}
        for col_name, col_ddl in [
            ("hr_decision", "VARCHAR(32) NULL"),
            ("hr_decision_note", "TEXT NULL"),
            ("hr_decision_at", "TIMESTAMP NULL"),
            ("hr_decision_by", "VARCHAR(255) NULL"),
        ]:
            if col_name not in ja_cols:
                try:
                    sync_conn.execute(
                        text(f"ALTER TABLE job_applications ADD COLUMN {col_name} {col_ddl}")
                    )
                except Exception as exc:
                    logger.debug("[Migration] job_applications.%s skipped: %s", col_name, exc)

    if "job_offers" in tables:
        jo_cols = {c["name"] for c in inspector.get_columns("job_offers")}
        bool_default = "FALSE" if dialect == "postgresql" else "0"
        for col_name, col_ddl in [
            ("job_id", "INTEGER NULL"),
            ("user_id", "INTEGER NULL"),
            ("expiry_at", "TIMESTAMP NULL"),
            ("offer_file_url", "VARCHAR(1024) NULL"),
            ("applicant_response_note", "TEXT NULL"),
            ("expired_at", "TIMESTAMP NULL"),
            ("is_anonymized", f"BOOLEAN NOT NULL DEFAULT {bool_default}"),
        ]:
            if col_name not in jo_cols:
                try:
                    sync_conn.execute(
                        text(f"ALTER TABLE job_offers ADD COLUMN {col_name} {col_ddl}")
                    )
                except Exception as exc:
                    logger.debug("[Migration] job_offers.%s skipped: %s", col_name, exc)
        if "job_id" not in jo_cols and dialect == "postgresql":
            try:
                sync_conn.execute(
                    text(
                        "UPDATE job_offers SET job_id = ja.job_id "
                        "FROM job_applications ja WHERE job_offers.application_id = ja.id AND job_offers.job_id IS NULL"
                    )
                )
            except Exception as exc:
                logger.debug("[Migration] job_offers.job_id backfill skipped: %s", exc)


async def upgrade(conn: AsyncConnection) -> None:
    await conn.run_sync(_upgrade_sync)

