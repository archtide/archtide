import sqlite3
from contextlib import contextmanager

from utils.config import settings


@contextmanager
def get_session():
    connection = sqlite3.connect(settings.database_url)
    try:
        yield connection
    finally:
        connection.close()
