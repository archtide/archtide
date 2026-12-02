import os


class Settings:
    debug = os.environ.get("DEBUG") == "1"
    database_url = os.environ.get("DATABASE_URL", ":memory:")


settings = Settings()
