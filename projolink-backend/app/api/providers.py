"""
Dependency injection for the routers.

    svc: RoomService = Depends(provide(RoomService))

FastAPI creates the service for each request with the request's database session (the same
session the permission check used), so routers never build services or repositories by hand
and a test can swap any service with app.dependency_overrides.
"""

from collections.abc import Callable
from typing import TypeVar

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.services.base import Service

S = TypeVar("S", bound=Service)


def provide(service_cls: type[S]) -> Callable[..., S]:
    def factory(db: AsyncSession = Depends(get_db)) -> S:
        return service_cls(db)

    factory.__name__ = f"provide_{service_cls.__name__}"
    return factory
