import uuid
from datetime import datetime
from flask import Blueprint, request, jsonify
from database import db, Vehicle, User, Delivery, GpsHistory, get_segment_conditions
from auth_helper import token_required, admin_required
from route_engine import compute_route

vehicle_bp = Blueprint("vehicles", __name__)


def enrich(vehicle):
    if not vehicle:
        return None
    data = vehicle.to_dict()
    driver = User.query.get(vehicle.driver_id) if vehicle.driver_id else None
    active_delivery = Delivery.query.filter_by(
        vehicle_id=vehicle.id, status="in-transit"
    ).first()

    data["driver"] = {
        "id": driver.id,
        "name": driver.name,
        "email": driver.email,
        "role": driver.role,
        "phone": driver.phone or "",
    } if driver else None
    data["active_delivery"] = active_delivery.to_dict() if active_delivery else None

    if active_delivery:
        if active_delivery.eta_minutes is not None:
            data["eta_minutes"] = round(float(active_delivery.eta_minutes), 1)
            data["remaining_distance_km"] = round(float(active_delivery.route_distance_km or 0.0), 2)
        else:
            r = compute_route(
                vehicle.lat, vehicle.lng,
                active_delivery.delivery_lat, active_delivery.delivery_lng,
                get_segment_conditions(),
            )
            data["eta_minutes"] = r["eta_minutes"]
            data["remaining_distance_km"] = r["distance_km"]

    return data


@vehicle_bp.route("/", methods=["GET"])
@token_required
def get_all():
    vehicles = Vehicle.query.all()
    return jsonify([enrich(v) for v in vehicles]), 200


@vehicle_bp.route("/<vehicle_id>", methods=["GET"])
@token_required
def get_one(vehicle_id):
    vehicle = Vehicle.query.get(vehicle_id)
    if not vehicle:
        return jsonify({"error": "Vehicle not found"}), 404
    return jsonify(enrich(vehicle)), 200


@vehicle_bp.route("/", methods=["POST"])
@admin_required
def create():
    data = request.get_json() or {}
    vehicle = Vehicle(
        id=str(uuid.uuid4())[:8],
        plate_number=data.get("plate_number", ""),
        vehicle_type=data.get("vehicle_type", "Van"),
        model=data.get("model", ""),
        capacity_kg=int(data.get("capacity_kg", 500)),
        driver_id=data.get("driver_id") or None,
        status="inactive",
        lat=28.3670,
        lng=79.4304,
        speed=0.0,
        fuel=100,
        last_update=datetime.utcnow(),
    )
    db.session.add(vehicle)
    db.session.commit()
    return jsonify(enrich(vehicle)), 201


@vehicle_bp.route("/<vehicle_id>", methods=["PUT"])
@admin_required
def update(vehicle_id):
    data = request.get_json() or {}
    vehicle = Vehicle.query.get(vehicle_id)
    if not vehicle:
        return jsonify({"error": "Not found"}), 404

    allowed = [
        "plate_number", "vehicle_type", "model",
        "capacity_kg", "driver_id", "status", "fuel",
    ]
    for key in allowed:
        if key in data:
            setattr(vehicle, key, data[key])

    db.session.commit()
    return jsonify(enrich(vehicle)), 200


@vehicle_bp.route("/<vehicle_id>", methods=["DELETE"])
@admin_required
def delete(vehicle_id):
    vehicle = Vehicle.query.get(vehicle_id)
    if not vehicle:
        return jsonify({"error": "Not found"}), 404

    db.session.delete(vehicle)
    db.session.commit()
    return jsonify({"message": "Deleted"}), 200


@vehicle_bp.route("/<vehicle_id>/location", methods=["POST"])
@token_required
def update_location(vehicle_id):
    data = request.get_json() or {}
    vehicle = Vehicle.query.get(vehicle_id)
    if not vehicle:
        return jsonify({"error": "Not found"}), 404

    user = request.current_user
    if user.get("role") != "admin" and vehicle.driver_id != user.get("user_id"):
        return jsonify({"error": "Not your vehicle"}), 403

    try:
        lat = float(data.get("lat", 0))
        lng = float(data.get("lng", 0))
        speed = float(data.get("speed", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid coordinates"}), 400
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return jsonify({"error": "Coordinates out of range"}), 400

    vehicle.lat = lat
    vehicle.lng = lng
    vehicle.speed = speed
    vehicle.last_update = datetime.utcnow()

    db.session.add(GpsHistory(
        vehicle_id=vehicle_id,
        lat=lat,
        lng=lng,
        speed=speed,
    ))
    db.session.commit()
    return jsonify({"success": True}), 200


@vehicle_bp.route("/<vehicle_id>/history", methods=["GET"])
@token_required
def gps_history(vehicle_id):
    history = (
        GpsHistory.query
        .filter_by(vehicle_id=vehicle_id)
        .order_by(GpsHistory.ts.asc())
        .all()
    )
    return jsonify([
        {
            "lat": float(h.lat),
            "lng": float(h.lng),
            "speed": float(h.speed or 0.0),
            "timestamp": h.ts.isoformat() if h.ts else None,
        }
        for h in history
    ]), 200