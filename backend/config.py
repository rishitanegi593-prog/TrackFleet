# config.py
# Application configuration. ALL secrets come from environment variables
# (or a local, git-ignored .env file) — never hardcode them here.

import os
import secrets
import sys
from urllib.parse import quote_plus

try:
    from dotenv import load_dotenv
    # Loads <project root>/.env if present (it is listed in .gitignore).
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env"))
except ImportError:  # python-dotenv is optional; real env vars still work
    pass


def _bool(name, default=False):
    return os.environ.get(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


def _load_secret_key():
    key = os.environ.get("SECRET_KEY", "").strip()
    if key:
        if len(key) < 32:
            sys.exit("SECRET_KEY must be at least 32 characters. "
                     "Generate one with: python -c \"import secrets; print(secrets.token_hex(32))\"")
        return key
    if _bool("FLASK_DEBUG"):
        # Development only: random per-process key (logins reset on restart).
        print("WARNING: SECRET_KEY not set — using a temporary random key (dev mode only).")
        return secrets.token_hex(32)
    sys.exit("SECRET_KEY environment variable is required. "
             "Generate one with: python -c \"import secrets; print(secrets.token_hex(32))\"")


class Config:
    SECRET_KEY = _load_secret_key()
    DEBUG = _bool("FLASK_DEBUG", False)

    # Session / JWT lifetime (seconds). Default: 8 hours.
    JWT_EXPIRY = int(os.environ.get("JWT_EXPIRY", 8 * 3600))

    # GPS simulation interval (seconds)
    GPS_INTERVAL = 4

    # Comma-separated list of browser origins allowed for cross-origin API/WebSocket
    # access. Leave empty when the frontend is served by this same Flask app.
    ALLOWED_ORIGINS = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "").split(",") if o.strip()]

    # Optional one-time bootstrap password for the seeded admin account.
    # If unset, a random one is generated and printed ONCE on first run.
    SEED_ADMIN_PASSWORD = os.environ.get("SEED_ADMIN_PASSWORD", "")

    # Set true when running behind a reverse proxy (Render, Heroku, nginx)
    TRUST_PROXY = _bool("TRUST_PROXY", False)

    # Cookie/transport hardening
    PREFERRED_URL_SCHEME = "https" if not DEBUG else "http"
    MAX_CONTENT_LENGTH = 1 * 1024 * 1024  # 1 MB request bodies

    # MySQL Database Configuration (no default password!)
    DB_HOST = os.environ.get("DB_HOST", "localhost")
    DB_USER = os.environ.get("DB_USER", "trackfleet")
    DB_PASSWORD = os.environ.get("DB_PASSWORD", "")
    DB_NAME = os.environ.get("DB_NAME", "trackfleet_db")
    DB_PORT = int(os.environ.get("DB_PORT", 3306))

    # SQLAlchemy URI (DATABASE_URL wins; otherwise built from DB_* variables)
    _database_url = os.environ.get("DATABASE_URL")
    if _database_url:
        if _database_url.startswith("mysql://"):
            _database_url = _database_url.replace("mysql://", "mysql+pymysql://", 1)
        SQLALCHEMY_DATABASE_URI = _database_url
    else:
        _pwd = quote_plus(DB_PASSWORD)
        _auth = f"{DB_USER}:{_pwd}" if DB_PASSWORD else DB_USER
        SQLALCHEMY_DATABASE_URI = (
            f"mysql+pymysql://{_auth}@{DB_HOST}:{DB_PORT}/{DB_NAME}?charset=utf8mb4"
        )

    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {"pool_pre_ping": True}
