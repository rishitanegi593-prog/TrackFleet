# auth_helper.py
# JWT creation/verification, auth decorators and login throttling.

import time
import datetime
import threading
from functools import wraps

import jwt
from flask import request, jsonify
from config import Config


def create_token(user_id, role, name):
    now = datetime.datetime.now(datetime.timezone.utc)
    payload = {
        "user_id": user_id, "role": role, "name": name,
        "exp": now + datetime.timedelta(seconds=Config.JWT_EXPIRY),
        "iat": now,
    }
    return jwt.encode(payload, Config.SECRET_KEY, algorithm="HS256")


def verify_token(token):
    """Return the token payload if valid AND the user still exists, else None."""
    try:
        payload = jwt.decode(token, Config.SECRET_KEY, algorithms=["HS256"])
    except jwt.PyJWTError:
        return None

    # Imported lazily to avoid a circular import. Rejects tokens of deleted users
    # and uses the role stored in the DB rather than trusting the token alone.
    from database import User
    user = User.query.get(payload.get("user_id"))
    if user is None:
        return None
    payload["role"] = user.role
    return payload


def _extract_payload():
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        return None, (jsonify({"error": "Token missing"}), 401)
    payload = verify_token(auth[7:].strip())
    if payload is None:
        return None, (jsonify({"error": "Invalid or expired token"}), 401)
    return payload, None


def token_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        payload, err = _extract_payload()
        if err:
            return err
        request.current_user = payload
        return f(*args, **kwargs)
    return decorated


def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        payload, err = _extract_payload()
        if err:
            return err
        if payload.get("role") != "admin":
            return jsonify({"error": "Admin access required"}), 403
        request.current_user = payload
        return f(*args, **kwargs)
    return decorated


# ── Login brute-force throttling (in-memory, per process) ─────────────────
_MAX_FAILS = 5
_WINDOW = 15 * 60
_fails = {}
_lock = threading.Lock()


def _key(ip, email):
    return f"{ip}|{email}"


def login_blocked(ip, email):
    now = time.time()
    with _lock:
        attempts = [t for t in _fails.get(_key(ip, email), []) if now - t < _WINDOW]
        _fails[_key(ip, email)] = attempts
        return len(attempts) >= _MAX_FAILS


def record_login_failure(ip, email):
    with _lock:
        _fails.setdefault(_key(ip, email), []).append(time.time())


def clear_login_failures(ip, email):
    with _lock:
        _fails.pop(_key(ip, email), None)


# ── Password policy ───────────────────────────────────────────────────────
def password_problem(pw):
    """Return an error message if the password is too weak, else None."""
    if not isinstance(pw, str) or len(pw) < 8:
        return "Password must be at least 8 characters"
    if len(pw) > 128:
        return "Password is too long"
    if pw.lower() in {"password", "12345678", "driver123", "admin123", "password1"}:
        return "Password is too common"
    return None
