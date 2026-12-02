"""Seeds the local database."""

import requests  # third party: dropped

from backend.jobs import run_jobs

if __name__ == "__main__":
    run_jobs("seed")
    requests.get("http://localhost:8000/health")
