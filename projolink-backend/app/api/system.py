"""Settings, provisioning (install wizard + compatibility check), public teacher page, health."""

from fastapi import APIRouter, Depends, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.providers import provide
from app.core.deps import get_current_user, require
from app.core.security import utcnow
from app.db.session import get_db
from app.models import User
from app.mqtt.bridge import bridge
from app.schemas.common import Message
from app.schemas.monitoring import (
    ClaimIn, CompatRunIn, CompatRunOut, GatewayOut, SettingsOut, SettingsPatch, TeacherReportIn, TeacherRoomOut,
    TestResult,
)
from app.services.provisioning import ProvisioningService
from app.services.settings import SettingsService
from app.services.teacher_page import TeacherPageService

router = APIRouter(tags=["system"])
public = APIRouter(prefix="/public", tags=["public"])
Settings = Depends(provide(SettingsService))
Provisioning = Depends(provide(ProvisioningService))
TeacherPage = Depends(provide(TeacherPageService))


# ---- Settings --------------------------------------------------------------------

@router.get("/settings", response_model=SettingsOut)
async def get_settings_route(_: User = Depends(require("viewDashboard")), svc: SettingsService = Settings):
    return await svc.current()


@router.patch("/settings", response_model=SettingsOut)
async def patch_settings(body: SettingsPatch, me: User = Depends(require("manageAccounts")), svc: SettingsService = Settings):
    return await svc.update(me, body)


@router.post("/settings/test-smtp", response_model=TestResult)
async def test_smtp(me: User = Depends(require("manageAccounts"))):
    return await SettingsService.test_smtp(me)


@router.post("/settings/test-broker", response_model=TestResult)
async def test_broker(_: User = Depends(require("manageAccounts")), svc: SettingsService = Settings):
    return await svc.test_broker()


# ---- Provisioning: install wizard + compatibility check ---------------------------

@router.get("/provisioning/gateways", response_model=list[GatewayOut])
async def gateways(status: str | None = "discovered", _: User = Depends(require("manageRooms")),
                   svc: ProvisioningService = Provisioning):
    return await svc.list_gateways(status)


@router.post("/provisioning/claim", response_model=GatewayOut)
async def claim_gateway(body: ClaimIn, me: User = Depends(require("manageRooms")), svc: ProvisioningService = Provisioning):
    return await svc.claim(me, body.mac, body.room_id)


@router.post("/compatibility-runs", response_model=CompatRunOut, status_code=201)
async def start_compat_run(body: CompatRunIn, me: User = Depends(require("manageRooms")),
                           svc: ProvisioningService = Provisioning):
    return await svc.start_run(me, body.target_label, body.gateway_mac, body.room_id, body.checks, body.simulate_fail)


@router.get("/compatibility-runs/{run_id}", response_model=CompatRunOut)
async def get_compat_run(run_id: int, _: User = Depends(require("manageRooms")), svc: ProvisioningService = Provisioning):
    return await svc.get_run(run_id)


# ---- Public teacher page (no login) ---------------------------------------------------

@public.get("/rooms/{token}", response_model=TeacherRoomOut)
async def teacher_room(token: str, svc: TeacherPageService = TeacherPage):
    return await svc.status(token)


@public.post("/rooms/{token}/report", response_model=Message, status_code=201)
async def teacher_report(token: str, body: TeacherReportIn, request: Request, svc: TeacherPageService = TeacherPage):
    return await svc.report(token, body.message, request.client.host if request.client else "?")


# ---- Health ------------------------------------------------------------------------------

@router.get("/health")
async def health(db: AsyncSession = Depends(get_db)):
    db_ok = True
    try:
        await db.execute(text("select 1"))
    except Exception:  # noqa: BLE001
        db_ok = False
    return {
        "status": "ok" if db_ok else "degraded",
        "database": db_ok,
        "broker": bridge.connected,
        "lastMqttMessageAt": bridge.last_message_at,
        "serverTime": utcnow(),
    }


@router.get("/me/permissions-check")
async def permissions_check(user: User = Depends(get_current_user)):
    """Handy for the UI: what can I do?"""
    return {"permissions": user.permissions, "allRooms": user.all_rooms}
