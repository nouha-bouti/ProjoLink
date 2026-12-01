from datetime import datetime
from typing import Literal

from pydantic import EmailStr, Field

from app.schemas.common import Schema


class RoomScope(Schema):
    all_rooms: bool = True
    buildings: list[str] = []
    rooms: list[str] = []


class Permissions(Schema):
    view_dashboard: bool = Field(False, alias="viewDashboard")
    acknowledge_alerts: bool = Field(False, alias="acknowledgeAlerts")
    send_commands: bool = Field(False, alias="sendCommands")
    override_blocked_commands: bool = Field(False, alias="overrideBlockedCommands")
    manage_rooms: bool = Field(False, alias="manageRooms")
    export_data: bool = Field(False, alias="exportData")
    manage_accounts: bool = Field(False, alias="manageAccounts")

    def as_dict(self) -> dict[str, bool]:
        return self.model_dump(by_alias=True)


class RoleOut(Schema):
    id: int
    name: str
    summary: str
    built_in: bool
    base_role: str
    permissions: dict[str, bool]


class RoleCreate(Schema):
    name: str = Field(min_length=2, max_length=60)
    summary: str = ""
    permissions: Permissions


class RoleUpdate(Schema):
    name: str | None = None
    summary: str | None = None
    permissions: Permissions | None = None


class UserOut(Schema):
    id: int
    code: str
    first_name: str
    last_name: str
    name: str
    email: str
    phone: str | None = None
    role_id: int
    role: str  # Admin | Technician | Read-only | Custom
    role_name: str
    custom_role_label: str | None = None
    status: str
    invite_expired: bool = False
    invite_sent_at: datetime | None = None
    must_change_password: bool = False
    last_login_at: datetime | None = None
    language: str = "EN"
    theme: str = "light"
    is_current_user: bool = False
    room_scope: RoomScope
    permissions: dict[str, bool]


class UserCreate(Schema):
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    phone: str | None = None
    role_id: int
    custom_role_label: str | None = None
    permissions: Permissions | None = None  # omit to use the role preset
    room_scope: RoomScope = RoomScope()
    access_mode: Literal["invite", "temp_password"] = "invite"
    temp_password: str | None = None


class UserCreated(Schema):
    user: UserOut
    dev_invite_url: str | None = None  # only returned when ENV=dev, to test without e-mail


class UserUpdate(Schema):
    first_name: str | None = None
    last_name: str | None = None
    email: EmailStr | None = None
    phone: str | None = None
    role_id: int | None = None
    custom_role_label: str | None = None
    permissions: Permissions | None = None
    room_scope: RoomScope | None = None
    change_summary: str | None = None  # shown in the audit log


class AccessRequestIn(Schema):
    area: str = "accounts"
    message: str | None = None
