"""Entry point: builds the HTTP app."""

from api.routes import router
from utils.config import settings


def create_app():
    return {"router": router, "debug": settings.debug}
