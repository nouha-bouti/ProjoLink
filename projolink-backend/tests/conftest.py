"""Unit tests for the pure business logic (no database, no broker needed).

    pip install -r requirements-dev.txt
    pytest
"""

import os
import sys
from pathlib import Path

# Settings need a DATABASE_URL to load; these tests never connect to it.
os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost:5432/test")
os.environ.setdefault("MQTT_ENABLED", "false")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
