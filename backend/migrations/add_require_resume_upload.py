"""
Idempotent migration for Part 2A:
- Adds `require_resume_upload` (BOOLEAN NOT NULL DEFAULT FALSE) to `job_descriptions`.
  Existing jobs default to FALSE ("not required").

Run:
  python -m migrations.add_require_resume_upload
  python -m migrations.add_require_resume_upload --downgrade
"""

from __future__ import annotations

import asyncio
import logging
import sys
from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import AsyncConnection

logger = logging.getLogger(__name__)


def _upgrade_sync(sync_conn) -> None:
    inspector = inspect(sync_conn)
    if "job_descriptions" not in inspector.get_table_names():
        return
    cols = {col["name"] for col in inspector.get_columns("job_descriptions")}
    if "require_resume_upload" not in cols:
        sync_conn.execute(
            text("ALTER TABLE job_descriptions ADD COLUMN require_resume_upload BOOLEAN NOT NULL DEFAULT FALSE")
        )
        logger.info("[Migration] Added column 'job_descriptions.require_resume_upload'.")


def _downgrade_sync(sync_conn) -> None:
    inspector = inspect(sync_conn)
    if "job_descriptions" not in inspector.get_table_names():
        return
    cols = {col["name"] for col in inspector.get_columns("job_descriptions")}
    if "require_resume_upload" in cols:
        try:
            sync_conn.execute(text("ALTER TABLE job_descriptions DROP COLUMN require_resume_upload"))
            logger.info("[Migration] Dropped column 'job_descriptions.require_resume_upload'.")
        except Exception as exc:
            logger.debug("[Migration] Downgrade drop column skipped: %s", exc)


async def upgrade(conn: AsyncConnection) -> None:
    await conn.run_sync(_upgrade_sync)


async def downgrade(conn: AsyncConnection) -> None:
    await conn.run_sync(_downgrade_sync)


async def _run_cli(do_downgrade: bool = False) -> None:
    from app.utils.database import engine

    async with engine.begin() as conn:
        if do_downgrade:
            await downgrade(conn)
        else:
            await upgrade(conn)


if __name__ == "__main__":
    is_down = "--downgrade" in sys.argv[1:]
    asyncio.run(_run_cli(do_downgrade=is_down))
