from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import settings

connect_args: dict = {}
if settings.DB_SSL:
    connect_args["ssl"] = "require"

engine_kwargs: dict = {"pool_pre_ping": True}
if settings.DB_TRANSACTION_POOLER:
    # Supabase transaction pooler (port 6543): no prepared statements, no app-side pool.
    connect_args["statement_cache_size"] = 0
    engine_kwargs["poolclass"] = NullPool
else:
    engine_kwargs["pool_size"] = settings.DB_POOL_SIZE
    engine_kwargs["max_overflow"] = 2

engine = create_async_engine(settings.DATABASE_URL, connect_args=connect_args, **engine_kwargs)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session
