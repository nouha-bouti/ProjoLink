"""System settings (Manage → Settings) and the two connection tests."""

import asyncio
import ssl
import time

from app.core.security import utcnow
from app.models import SystemSettings, User
from app.mqtt import topics
from app.mqtt.bridge import bridge
from app.repositories import SettingsRepository
from app.schemas.monitoring import SettingsPatch, TestResult
from app.services.audit import audit
from app.services.base import Service
from app.services.email import send_email


class SettingsService(Service):
    def __init__(self, db):
        super().__init__(db)
        self.settings = SettingsRepository(db)

    async def current(self) -> SystemSettings:
        return await self.settings.current()

    async def update(self, me: User, body: SettingsPatch) -> SystemSettings:
        cfg = await self.settings.current()
        changed = body.model_dump(exclude_unset=True)
        for k, v in changed.items():
            setattr(cfg, k, v)
        cfg.updated_at, cfg.updated_by_user_id = utcnow(), me.id
        audit(self.db, me, f"Updated system settings ({', '.join(changed) or 'no changes'})", "ALL")
        await self.db.commit()
        # Push detection timers to every gateway (retained so rebooted gateways get them too).
        await bridge.publish(topics.config_topic(), {
            "heartbeat_timeout_sec": cfg.heartbeat_timeout_sec,
            "internet_test_period_sec": cfg.internet_test_period_sec,
        }, retain=True)
        return cfg

    @staticmethod
    async def test_smtp(me: User) -> TestResult:
        t0 = time.perf_counter()
        try:
            await send_email([me.email], "ProjoLink SMTP test", "If you can read this, alert e-mails will work.")
        except Exception as exc:  # noqa: BLE001
            return TestResult(ok=False, detail=f"SMTP failed: {exc}")
        return TestResult(ok=True, detail=f"SMTP test e-mail delivered to {me.first_name} ({int((time.perf_counter() - t0) * 1000)} ms)")

    async def test_broker(self) -> TestResult:
        cfg = await self.settings.current()
        t0 = time.perf_counter()
        try:
            ctx = ssl.create_default_context() if cfg.broker_tls else None
            conn = asyncio.open_connection(cfg.broker_host, cfg.broker_port, ssl=ctx)
            _, writer = await asyncio.wait_for(conn, timeout=5)
            writer.close()
            await writer.wait_closed()
        except Exception as exc:  # noqa: BLE001
            return TestResult(ok=False, detail=f"Cannot reach {cfg.broker_host}:{cfg.broker_port}: {exc}")
        kind = "TLS handshake" if cfg.broker_tls else "TCP connect"
        return TestResult(ok=True, detail=f"{kind} OK on port {cfg.broker_port} ({int((time.perf_counter() - t0) * 1000)} ms)")
