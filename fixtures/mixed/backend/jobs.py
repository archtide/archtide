import logging

import backend.settings

log = logging.getLogger(__name__)


def run_jobs(queue: str) -> int:
    log.info("running jobs from %s (%s)", queue, backend.settings.QUEUE)
    return 0
