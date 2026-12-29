"""What this app is and how it runs, for the frontend and the standalone launcher."""

import re
from functools import cache

from fastapi import APIRouter
from pydantic import BaseModel

from app.core.config import REPO_DIR, settings

router = APIRouter(tags=["app-info"])

APP_NAME = "ohm-sweet-ohm"


class AppInfo(BaseModel):
    # Tells the launcher that it's this app answering on the port, not another program.
    name: str
    version: str
    standalone: bool
    shelf_help: bool


@cache
def app_version() -> str:
    """The version in config.yaml, its only home: HA needs it there. The file ships in
    the image and the standalone zip."""
    try:
        text = (REPO_DIR / "config.yaml").read_text(encoding="utf-8")
    except FileNotFoundError:
        return "unknown"
    match = re.search(r'^version:\s*"?([^"\s]+)', text, re.MULTILINE)
    return match.group(1) if match else "unknown"


@router.get("/app-info")
def get_app_info() -> AppInfo:
    return AppInfo(
        name=APP_NAME,
        version=app_version(),
        standalone=settings.standalone,
        shelf_help=settings.shelf_help,
    )
