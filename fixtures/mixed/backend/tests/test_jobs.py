# Python tests are analyzed by default (only env/cache folders are excluded).
from backend.jobs import run_jobs


def test_run_jobs() -> None:
    assert run_jobs("default") == 0
