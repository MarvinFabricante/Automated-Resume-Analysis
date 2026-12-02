"""
Idempotent migration for Part 1 (Guest Role):
- `application_drafts` table for attached guest application drafts awaiting review & send
- Unique partial index `uq_application_drafts_user_job_draft` enforcing at most one DRAFT per account per job
"""

from __future__ import annotations

import logging
from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import AsyncConnection

logger = logging.getLogger(__name__)


def _upgrade_sync(sync_conn) -> None:
    from app.models.application_draft import ApplicationDraft

    inspector = inspect(sync_conn)
    tables = set(inspector.get_table_names())

    if "application_drafts" not in tables:
        ApplicationDraft.__table__.create(bind=sync_conn, checkfirst=True)
        logger.info("[Migration] Created table 'application_drafts'.")

    try:
        sync_conn.execute(
            text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_application_drafts_user_job_draft "
                "ON application_drafts (user_id, job_id) "
                "WHERE status = 'DRAFT' AND job_id IS NOT NULL"
            )
        )
    except Exception as exc:
        logger.debug("[Migration] uq_application_drafts_user_job_draft skipped: %s", exc)


async def upgrade(conn: AsyncConnection) -> None:
    await conn.run_sync(_upgrade_sync)
