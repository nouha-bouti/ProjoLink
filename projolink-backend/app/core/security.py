import hashlib
import re
import secrets
from datetime import datetime, timezone

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError

_hasher = PasswordHasher()


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    if not password_hash:
        return False
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def new_token() -> str:
    """Random URL-safe token for cookies, invitations, resets and QR links."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """Only hashes are stored in the database, never raw tokens."""
    return hashlib.sha256(token.encode()).hexdigest()


def password_problems(password: str) -> list[str]:
    """Same rule as InvitationLoginView: 8+ chars and at least 3 of 4 strength checks."""
    checks = {
        "length": len(password) >= 8,
        "number": bool(re.search(r"\d", password)),
        "mixed_case": bool(re.search(r"[a-z]", password) and re.search(r"[A-Z]", password)),
        "symbol": bool(re.search(r"[^A-Za-z0-9]", password)),
    }
    problems = []
    if not checks["length"]:
        problems.append("Password must be at least 8 characters.")
    if sum(checks.values()) < 3:
        problems.append("Use at least three of: a number, upper and lower case, a symbol.")
    return problems
