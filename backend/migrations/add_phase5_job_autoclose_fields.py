"""
Idempotent migration for Phase 5:
- `job_descriptions`:
  - `posted_at` (TIMESTAMP NULL)
  - `close_after_days` (INTEGER NULL)
  - `submitted_applications_count` (INTEGER NOT NULL DEFAULT 0, backfilled from non-withdrawn `job_applications`)
  - `close_non_shortlisted_action` (VARCHAR(32) NOT NULL DEFAULT 'not_selected')
  - `closed_reason` (VARCHAR(64) NULL)
  - `deadline_warning_sent_at` (TIMESTAMP NULL)
  - `cap_warning_sent_at` (TIMESTAMP NULL)
  - `close_notified_at` (TIMESTAMP NULL)
"""

from __future__ import annotations

import logging
from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import AsyncConnection

logger = logging.getLogger(__name__)


def _upgrade_sync(sync_conn) -> None:
    inspector = inspect(sync_conn)
    tables = set(inspector.get_table_names())
    if "job_descriptions" not in tables:
        return

    jd_cols = {c["name"] for c in inspector.get_columns("job_descriptions")}
    added_counter = False
    for col_name, col_ddl in [
        ("posted_at", "TIMESTAMP NULL"),
        ("close_after_days", "INTEGER NULL"),
        ("submitted_applications_count", "INTEGER NOT NULL DEFAULT 0"),
        ("close_non_shortlisted_action", "VARCHAR(32) NOT NULL DEFAULT 'not_selected'"),
        ("closed_reason", "VARCHAR(64) NULL"),
        ("deadline_warning_sent_at", "TIMESTAMP NULL"),
        ("cap_warning_sent_at", "TIMESTAMP NULL"),
        ("close_notified_at", "TIMESTAMP NULL"),
    ]:
        if col_name not in jd_cols:
            try:
                sync_conn.execute(
                    text(f"ALTER TABLE job_descriptions ADD COLUMN {col_name} {col_ddl}")
                )
                if col_name == "submitted_applications_count":
                    added_counter = True
            except Exception as exc:
                logger.debug("[Migration] job_descriptions.%s skipped: %s", col_name, exc)

    if added_counter and "job_applications" in tables:
        try:
            sync_conn.execute(
                text(
                    """
                    UPDATE job_descriptions
                    SET submitted_applications_count = COALESCE((
                        SELECT COUNT(*)
                        FROM job_applications ja
                        WHERE ja.job_id = job_descriptions.id
                          AND UPPER(COALESCE(ja.status, '')) NOT LIKE 'WITHDRAWN%'
                    ), 0)
                    """
                )
            )
        except Exception as exc:
            logger.debug("[Migration] backfill submitted_applications_count skipped: %s", exc)


async def upgrade(conn: AsyncConnection) -> None:
    await conn.run_sync(_upgrade_sync)
