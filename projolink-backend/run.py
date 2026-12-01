"""
Start the API on any OS (including Windows, where aiomqtt needs the selector event loop).

    python run.py              # http://localhost:8000/api/docs
"""

import asyncio
import os
import sys

import uvicorn

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

if __name__ == "__main__":
    config = uvicorn.Config(
        "app.main:app",
        host=os.getenv("HOST", "0.0.0.0"),
        port=int(os.getenv("PORT", "8000")),
        proxy_headers=True,
    )
    asyncio.run(uvicorn.Server(config).serve())
