import asyncio
import json

from app.core.errors import AppError, Conflict, NotFound, register_error_handlers


class FakeApp:
    def __init__(self):
        self.handlers = {}

    def exception_handler(self, exc_class):
        def deco(fn):
            self.handlers[exc_class] = fn
            return fn
        return deco


def test_business_errors_become_http_answers():
    app = FakeApp()
    register_error_handlers(app)
    handler = app.handlers[AppError]
    resp = asyncio.run(handler(None, Conflict("Alert is already acknowledged.")))
    assert resp.status_code == 409
    assert json.loads(resp.body) == {"detail": "Alert is already acknowledged."}
    assert asyncio.run(handler(None, NotFound("Room Z9 not found."))).status_code == 404
