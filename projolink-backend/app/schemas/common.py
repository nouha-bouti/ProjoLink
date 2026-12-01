from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class Schema(BaseModel):
    """Base for every API model: snake_case in Python, camelCase in JSON (matches the React types)."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


class Leds(Schema):
    gateway: str
    internet: str
    projector: str
    session: str


class MapPos(Schema):
    x: float
    y: float
    w: float
    h: float


class Message(Schema):
    detail: str
