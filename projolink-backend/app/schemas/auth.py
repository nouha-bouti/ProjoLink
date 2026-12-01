from typing import Literal

from pydantic import EmailStr

from app.schemas.common import Schema


class LoginIn(Schema):
    email: EmailStr
    password: str


class ChangePasswordIn(Schema):
    current_password: str
    new_password: str


class ForgotPasswordIn(Schema):
    email: EmailStr


class ResetPasswordIn(Schema):
    token: str
    new_password: str


class InvitationInfo(Schema):
    valid: bool
    expired: bool
    first_name: str | None = None
    email: str | None = None


class InvitationAcceptIn(Schema):
    password: str
    language: Literal["EN", "FR", "AR"] = "EN"
    theme: Literal["light", "dark", "auto"] = "light"


class PreferencesIn(Schema):
    language: Literal["EN", "FR", "AR"] | None = None
    theme: Literal["light", "dark", "auto"] | None = None
