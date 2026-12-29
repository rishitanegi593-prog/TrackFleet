import uuid
from datetime import datetime
from flask import Blueprint, request, jsonify
from database import db, User, Vehicle, Delivery
from werkzeug.security import generate_password_hash
from auth_helper import token_required, admin_required, password_problem

driver_bp = Blueprint("drivers", __name__)
VALID_STATUSES = {"pending", "in-transit", "delivered", "cancelled"}


def enrich(user):
    if not user:
        return None

    vehicle = Vehicle.query.filter_by(driver_id=user.id).first()
    total = Delivery.query.filter_by(driver_id=user.id).count()
    completed = Delivery.query.filter_by(driver_id=user.id, status="delivered").count()
    active = Delivery.query.filter_by(driver_id=user.id, status="in-transit").count()

    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "phone": user.phone or "",
        "license": user.license or "",
        "joined": user.joined.isoformat() if user.joined else "",
        "distance_covered": round(float(user.distance_covered or 0.0), 2),
        "is_available": active == 0,
        "vehicle": vehicle.to_dict() if vehicle else None,
        "vehicle_id": vehicle.id if vehicle else None,
        "total_deliveries": total,
        "completed": completed,
        "active_deliveries": active,
    }


@driver_bp.route("/", methods=["GET"])
@token_required
def get_all():
    role = request.current_user.get("role")
    uid = request.current_user.get("user_id")

    if role == "admin":
        drivers = User.query.filter_by(role="driver").all()
    else:
        drivers = User.query.filter_by(id=uid, role="driver").all()

    return jsonify([enrich(d) for d in drivers]), 200


@driver_bp.route("/suggest", methods=["GET"])
@admin_required
def suggest_driver():
    """
    Workload-Based Driver Assignment (Synopsis Section 5.4):
    Shortlist all drivers currently marked as available (not engaged in an
    active in-transit delivery) and sort ascending by distance_covered.
    """
    all_drivers = User.query.filter_by(role="driver").all()
    enriched = [enrich(d) for d in all_drivers]

    available = [d for d in enriched if d["is_available"]]
    available.sort(key=lambda d: d["distance_covered"])

    busy = [d for d in enriched if not d["is_available"]]
    busy.sort(key=lambda d: d["distance_covered"])

    if available:
        available[0]["suggested"] = True

    return jsonify({
        "suggested_driver": available[0] if available else None,
        "available_drivers": available,
        "busy_drivers": busy,
    }), 200


@driver_bp.route("/<driver_id>", methods=["GET"])
@token_required
def get_one(driver_id):
    driver = User.query.filter_by(id=driver_id, role="driver").first()
    if not driver:
        return jsonify({"error": "Driver not found"}), 404
    return jsonify(enrich(driver)), 200


@driver_bp.route("/", methods=["POST"])
@admin_required
def create():
    data = request.get_json()
    if not data:
        return jsonify({"error": "No data provided"}), 400

    email = data.get("email", "").strip().lower()
    if User.query.filter_by(email=email).first():
        return jsonify({"error": "Email already exists"}), 400

    if not email or "@" not in email:
        return jsonify({"error": "A valid email is required"}), 400
    problem = password_problem(data.get("password"))
    if problem:
        return jsonify({"error": problem}), 400

    new_driver = User(
        id="u" + str(uuid.uuid4())[:6],
        name=data.get("name", ""),
        email=email,
        password=generate_password_hash(data["password"]),
        role="driver",
        phone=data.get("phone", ""),
        license=data.get("license", ""),
        joined=datetime.utcnow().date(),
        distance_covered=float(data.get("distance_covered", 0.0)),
    )
    db.session.add(new_driver)
    db.session.commit()

    return jsonify(enrich(new_driver)), 201


@driver_bp.route("/<driver_id>", methods=["PUT"])
@admin_required
def update(driver_id):
    data = request.get_json() or {}
    driver = User.query.filter_by(id=driver_id, role="driver").first()
    if not driver:
        return jsonify({"error": "Driver not found"}), 404

    for key in ["name", "phone", "license", "email"]:
        if key in data:
            val = data[key].strip().lower() if key == "email" else data[key]
            setattr(driver, key, val)

    if data.get("password"):
        problem = password_problem(data["password"])
        if problem:
            return jsonify({"error": problem}), 400
        driver.password = generate_password_hash(data["password"])

    db.session.commit()
    return jsonify(enrich(driver)), 200


@driver_bp.route("/<driver_id>", methods=["DELETE"])
@admin_required
def delete(driver_id):
    driver = User.query.filter_by(id=driver_id, role="driver").first()
    if not driver:
        return jsonify({"error": "Driver not found"}), 404

    Vehicle.query.filter_by(driver_id=driver_id).update({"driver_id": None})
    Delivery.query.filter_by(driver_id=driver_id).update({"driver_id": None})
    db.session.delete(driver)
    db.session.commit()

    return jsonify({"message": "Driver deleted"}), 200


@driver_bp.route("/<driver_id>/assign-vehicle", methods=["POST"])
@admin_required
def assign_vehicle(driver_id):
    data = request.get_json() or {}
    vehicle_id = data.get("vehicle_id")

    driver = User.query.filter_by(id=driver_id, role="driver").first()
    if not driver:
        return jsonify({"error": "Driver not found"}), 404

    if vehicle_id:
        vehicle = Vehicle.query.get(vehicle_id)
        if not vehicle:
            return jsonify({"error": "Vehicle not found"}), 404

    Vehicle.query.filter_by(driver_id=driver_id).update({"driver_id": None})

    if vehicle_id:
        vehicle = Vehicle.query.get(vehicle_id)
        vehicle.driver_id = driver_id

    db.session.commit()
    return jsonify(enrich(driver)), 200


@driver_bp.route("/my-deliveries", methods=["GET"])
@token_required
def my_deliveries():
    uid = request.current_user.get("user_id")
    deliveries = Delivery.query.filter_by(driver_id=uid).all()
    return jsonify([d.to_dict() for d in deliveries]), 200


@driver_bp.route("/update-delivery/<delivery_id>", methods=["PUT"])
@token_required
def update_delivery_status(delivery_id):
    uid = request.current_user.get("user_id")
    role = request.current_user.get("role")
    data = request.get_json() or {}

    delivery = Delivery.query.get(delivery_id)
    if not delivery:
        return jsonify({"error": "Not found"}), 404

    if role == "driver" and delivery.driver_id != uid:
        return jsonify({"error": "Not your delivery"}), 403

    if "status" in data and data["status"] not in VALID_STATUSES:
        return jsonify({"error": "Invalid status"}), 400
    for key in ["status", "notes"]:
        if key in data:
            setattr(delivery, key, data[key])

    if delivery.status == "delivered" and not delivery.delivered_at:
        delivery.delivered_at = datetime.utcnow()

    db.session.commit()
    return jsonify(delivery.to_dict()), 200