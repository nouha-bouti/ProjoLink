from sqlalchemy import MetaData
from sqlalchemy.orm import DeclarativeBase

from app.core.config import settings

SCHEMA = settings.DB_SCHEMA


class Base(DeclarativeBase):
    metadata = MetaData(schema=SCHEMA)


def fk(target: str) -> str:
    """Fully-qualified foreign key target, e.g. fk('users.id') -> 'projolink.users.id'."""
    return f"{SCHEMA}.{target}"
