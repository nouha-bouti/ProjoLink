"""
Repository pattern: the only place that talks SQL.

Services ask a repository for "the open incidents of room B04" instead of writing the query
themselves. Changing a query (or the database) then touches one file, and services stay
readable business rules.
"""

from typing import Any, Generic, TypeVar

from sqlalchemy import Select
from sqlalchemy.ext.asyncio import AsyncSession

ModelT = TypeVar("ModelT")


class Repository(Generic[ModelT]):
    """Generic CRUD shared by every repository; subclasses add the queries of their table."""

    model: type[ModelT]

    def __init__(self, db: AsyncSession):
        self.db = db

    async def get(self, pk: Any) -> ModelT | None:
        return await self.db.get(self.model, pk)

    def add(self, obj: ModelT) -> ModelT:
        self.db.add(obj)
        return obj

    async def delete(self, obj: ModelT) -> None:
        await self.db.delete(obj)

    # ---- helpers for subclasses -------------------------------------------------------
    async def _one(self, query: Select) -> Any:
        """First row of an ORM query (unique() because some models eager-load collections)."""
        return (await self.db.execute(query)).unique().scalar_one_or_none()

    async def _list(self, query: Select) -> list[Any]:
        return list((await self.db.execute(query)).unique().scalars().all())

    async def _scalars(self, query: Select) -> list[Any]:
        """Plain scalar columns / models without eager-loaded collections."""
        return list((await self.db.execute(query)).scalars().all())
