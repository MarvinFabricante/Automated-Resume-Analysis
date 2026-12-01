"""CLI wrapper for Phase 2 reversible, re-runnable full-recruitment migration."""
import argparse
import asyncio
from app.utils.database import engine
from app.utils.remodel_migration import (
    NEW_COLUMNS,
    NEW_INDEXES,
    NEW_TABLES_ORDER,
    _column_exists,
    _table_exists,
    apply_migration_on_conn,
    downgrade_migration_on_conn,
)


async def upgrade() -> None:
    async with engine.begin() as conn:
        await apply_migration_on_conn(conn)
    print("Applied remodel_full_recruitment migration successfully.")


async def downgrade() -> None:
    async with engine.begin() as conn:
        await downgrade_migration_on_conn(conn)
    print("Reverted remodel_full_recruitment migration successfully.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Apply or revert full recruitment remodel migration.")
    parser.add_argument("--downgrade", action="store_true", help="Revert migration changes")
    args = parser.parse_args()
    asyncio.run(downgrade() if args.downgrade else upgrade())


if __name__ == "__main__":
    main()
