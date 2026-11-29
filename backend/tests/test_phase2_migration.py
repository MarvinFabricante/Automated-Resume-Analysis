"""Phase 2 Tests: Reversible, re-runnable full-recruitment migration & models."""

import pytest
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool

from app.utils.database import Base
from app.utils.remodel_migration import (
    NEW_TABLES_ORDER,
    _column_exists,
    _table_exists,
    apply_migration_on_conn,
    downgrade_migration_on_conn,
)


@pytest.mark.asyncio
async def test_migration_is_idempotent_and_reversible():
    eng = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # Re-run upgrade twice (idempotent)
        await apply_migration_on_conn(conn)
        await apply_migration_on_conn(conn)

        for tbl in NEW_TABLES_ORDER:
            assert await _table_exists(conn, tbl) is True
        assert await _column_exists(conn, "job_descriptions", "eligibility_threshold") is True
        assert await _column_exists(conn, "job_applications", "eligibility_inputs_hash") is True
        assert await _column_exists(conn, "interviews", "stage") is True

        # Downgrade cleanly
        await downgrade_migration_on_conn(conn)
        for tbl in NEW_TABLES_ORDER:
            assert await _table_exists(conn, tbl) is False

        # Re-upgrade cleanly
        await apply_migration_on_conn(conn)
        for tbl in NEW_TABLES_ORDER:
            assert await _table_exists(conn, tbl) is True

    await eng.dispose()
