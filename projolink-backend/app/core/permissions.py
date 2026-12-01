"""Permission keys and role presets. Keys match the frontend's AccountPermissions."""

PERMISSION_KEYS = (
    "viewDashboard",
    "acknowledgeAlerts",
    "sendCommands",
    "overrideBlockedCommands",
    "manageRooms",
    "exportData",
    "manageAccounts",
)

ROLE_PRESETS: dict[str, dict[str, bool]] = {
    "Admin": {k: True for k in PERMISSION_KEYS},
    "Technician": {
        "viewDashboard": True,
        "acknowledgeAlerts": True,
        "sendCommands": True,
        "overrideBlockedCommands": False,
        "manageRooms": True,
        "exportData": True,
        "manageAccounts": False,
    },
    "Read-only": {
        "viewDashboard": True,
        "acknowledgeAlerts": False,
        "sendCommands": False,
        "overrideBlockedCommands": False,
        "manageRooms": False,
        "exportData": False,
        "manageAccounts": False,
    },
}


def normalize_permissions(perms: dict | None) -> dict[str, bool]:
    perms = perms or {}
    return {k: bool(perms.get(k, False)) for k in PERMISSION_KEYS}
