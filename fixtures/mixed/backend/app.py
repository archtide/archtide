from backend.jobs import run_jobs

from . import settings


def main() -> None:
    run_jobs(settings.QUEUE)
