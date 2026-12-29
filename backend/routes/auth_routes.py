from flask import Blueprint, request, jsonify
from werkzeug.security import check_password_hash
from database import User, DUMMY_HASH
from auth_helper import (
    create_token, token_required,
    login_blocked, record_login_failure, clear_login_failures,
)

auth_bp = Blueprint("auth", __name__)


@auth_bp.route("/login", methods=["POST"])
def login():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "No data provided"}), 400

    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    ip = request.remote_addr or "?"

    if login_blocked(ip, email):
        return jsonify({"error": "Too many failed attempts. Try again in 15 minutes."}), 429

    user = User.query.filter_by(email=email).first()
    # Always run one hash check so response time doesn't reveal whether the email exists.
    ok = check_password_hash(user.password if user else DUMMY_HASH, password)
    if user is None or not ok:
        record_login_failure(ip, email)
        return jsonify({"error": "Invalid email or password"}), 401

    clear_login_failures(ip, email)
    token = create_token(user.id, user.role, user.name)

    return jsonify({
        "token": token,
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
            "phone": user.phone or "",
        },
    }), 200


@auth_bp.route("/me", methods=["GET"])
@token_required
def me():
    payload = request.current_user
    user = User.query.get(payload["user_id"])
    if not user:
        return jsonify({"error": "User not found"}), 404

    return jsonify({
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "role": user.role,
    }), 200
