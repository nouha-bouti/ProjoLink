from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SystemSettings


async def get_system_settings(db: AsyncSession) -> SystemSettings:
    row = await db.get(SystemSettings, 1)
    if row is None:
        row = SystemSettings(id=1, email_recipients=[])
        db.add(row)
        await db.flush()
    return row
