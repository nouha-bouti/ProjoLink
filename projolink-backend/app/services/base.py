from sqlalchemy.ext.asyncio import AsyncSession


class Service:
    """
    Service layer: one class per business area (rooms, alerts, accounts...).

    A service receives the database session (dependency injection, see app/api/providers.py)
    and builds the repositories it needs. Routers stay thin: they call one service method.
    """

    def __init__(self, db: AsyncSession):
        self.db = db

    async def commit(self) -> None:
        await self.db.commit()
