"""Data-access layer (Repository pattern). Import repositories from here."""

from app.repositories.accounts import (
    AccessRequestRepository, RoleRepository, SessionRepository, TokenRepository, UserRepository,
)
from app.repositories.monitoring import AlertRepository, CommandRepository, IncidentRepository
from app.repositories.rooms import (
    BuildingRepository, RoomEventRepository, RoomRepository, RoomStateChangeRepository,
)
from app.repositories.system import (
    AuditRepository, CompatibilityRunRepository, GatewayRepository, SettingsRepository, TeacherReportRepository,
)

__all__ = [
    "AccessRequestRepository", "AlertRepository", "AuditRepository", "BuildingRepository", "CommandRepository",
    "CompatibilityRunRepository", "GatewayRepository", "IncidentRepository", "RoleRepository", "RoomEventRepository",
    "RoomRepository", "RoomStateChangeRepository", "SessionRepository", "SettingsRepository",
    "TeacherReportRepository", "TokenRepository", "UserRepository",
]
