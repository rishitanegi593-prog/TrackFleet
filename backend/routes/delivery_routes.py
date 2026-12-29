import uuid
from datetime import datetime, timedelta
from flask import Blueprint, request, jsonify
from database import (
    db, Delivery, Vehicle, User,
    convert_datetime, get_segment_conditions
)
from auth_helper import token_required, admin_required
from route_engine import compute_route

delivery_bp = Blueprint("deliveries", __name__)


def enrich(delivery):
    if not delivery:
        return None
    data = delivery.to_dict()
    vehicle = Vehicle.query.get(delivery.vehicle_id) if delivery.vehicle_id else None
    driver = User.query.get(delivery.driver_id) if delivery.driver_id else None
    data["vehicle"] = vehicle.to_dict() if vehicle else None
    data["driver"] = driver.to_dict() if driver else None
    return data


def _pick_least_loaded_driver():
    """Return the available driver with the lowest cumulative distance_covered."""
    drivers = User.query.filter_by(role="driver").all()
    available = []
    for drv in drivers:
        busy = Delivery.query.filter_by(driver_id=drv.id, status="in-transit").count() > 0
        if not busy:
            available.append(drv)
    if not available:
        return None
    available.sort(key=lambda u: float(u.distance_covered or 0.0))
    return available[0]


def _sync_vehicle_driver(vehicle_id, driver_id):
    """If a delivery assigns both vehicle and driver, link driver to unassigned vehicle."""
    if vehicle_id and driver_id:
        v = Vehicle.query.get(vehicle_id)
        if v and not v.driver_id:
            v.driver_id = driver_id


def _next_tracking_id():
    """Generate the next unique TRK-XXX ID even if older deliveries were deleted."""
    existing = [row[0] for row in Delivery.query.with_entities(Delivery.tracking_id).all()]
    max_num = 0
    for tid in existing:
        if tid and tid.startswith("TRK-"):
            try:
                max_num = max(max_num, int(tid.split("-")[1]))
            except (IndexError, ValueError):
                pass
    next_num = max_num + 1
    while Delivery.query.filter_by(tracking_id=f"TRK-{str(next_num).zfill(3)}").first():
        next_num += 1
    return f"TRK-{str(next_num).zfill(3)}"


@delivery_bp.route("/", methods=["GET"])
@token_required
def get_all():
    role = request.current_user.get("role")
    uid = request.current_user.get("user_id")

    if role == "admin":
        deliveries = Delivery.query.order_by(Delivery.created_at.desc()).all()
    else:
        deliveries = Delivery.query.filter_by(driver_id=uid).order_by(Delivery.created_at.desc()).all()

    return jsonify([enrich(d) for d in deliveries]), 200


@delivery_bp.route("/stats", methods=["GET"])
@token_required
def stats():
    role = request.current_user.get("role")
    uid = request.current_user.get("user_id")

    base_q = Delivery.query if role == "admin" else Delivery.query.filter_by(driver_id=uid)

    total = base_q.count()
    pending = base_q.filter_by(status="pending").count()
    in_transit = base_q.filter_by(status="in-transit").count()
    delivered = base_q.filter_by(status="delivered").count()

    total_vehicles = Vehicle.query.count()
    active_vehicles = Vehicle.query.filter_by(status="active").count()
    total_drivers = User.query.filter_by(role="driver").count()

    return jsonify({
        "total": total,
        "pending": pending,
        "in_transit": in_transit,
        "delivered": delivered,
        "active_vehicles": active_vehicles,
        "total_vehicles": total_vehicles,
        "total_drivers": total_drivers,
    }), 200


@delivery_bp.route("/<delivery_id>", methods=["GET"])
@token_required
def get_one(delivery_id):
    role = request.current_user.get("role")
    uid = request.current_user.get("user_id")

    delivery = Delivery.query.get(delivery_id)
    if not delivery:
        return jsonify({"error": "Delivery not found"}), 404

    if role == "driver" and delivery.driver_id != uid:
        return jsonify({"error": "Access denied"}), 403

    return jsonify(enrich(delivery)), 200


@delivery_bp.route("/", methods=["POST"])
@admin_required
def create():
    data = request.get_json()
    if not data:
        return jsonify({"error": "No data"}), 400

    pickup_lat = float(data.get("pickup_lat", 28.3670))
    pickup_lng = float(data.get("pickup_lng", 79.4304))
    delivery_lat = float(data.get("delivery_lat", 28.3900))
    delivery_lng = float(data.get("delivery_lng", 79.4500))

    driver_id = data.get("driver_id") or None
    vehicle_id = data.get("vehicle_id") or None

    if driver_id == "auto":
        suggested = _pick_least_loaded_driver()
        driver_id = suggested.id if suggested else None

    if driver_id and not vehicle_id:
        v = Vehicle.query.filter_by(driver_id=driver_id).first()
        if v:
            vehicle_id = v.id

    _sync_vehicle_driver(vehicle_id, driver_id)

    # Compute Dijkstra route distance and dynamic ETA (Synopsis Section 5.3 & 5.5)
    conditions = get_segment_conditions()
    route_info = compute_route(pickup_lat, pickup_lng, delivery_lat, delivery_lng, conditions)
    eta_minutes = route_info["eta_minutes"]
    manual_eta = convert_datetime(data.get("estimated_delivery"))
    est_delivery = manual_eta or (datetime.utcnow() + timedelta(minutes=eta_minutes))

    new_delivery = Delivery(
        id=str(uuid.uuid4())[:8],
        tracking_id=_next_tracking_id(),
        vehicle_id=vehicle_id,
        driver_id=driver_id,
        customer_name=data.get("customer_name", ""),
        customer_phone=data.get("customer_phone", ""),
        pickup_address=data.get("pickup_address", ""),
        pickup_lat=pickup_lat,
        pickup_lng=pickup_lng,
        delivery_address=data.get("delivery_address", ""),
        delivery_lat=delivery_lat,
        delivery_lng=delivery_lng,
        status="pending",
        priority=data.get("priority", "medium"),
        items=data.get("items", ""),
        weight_kg=float(data.get("weight_kg", 1)),
        notes=data.get("notes", ""),
        created_at=datetime.utcnow(),
        estimated_delivery=est_delivery,
        delivered_at=None,
        route_distance_km=route_info["distance_km"],
        eta_minutes=eta_minutes,
    )

    db.session.add(new_delivery)
    db.session.commit()
    return jsonify(enrich(new_delivery)), 201


@delivery_bp.route("/<delivery_id>", methods=["PUT"])
@token_required
def update(delivery_id):
    data = request.get_json() or {}
    role = request.current_user.get("role")
    uid = request.current_user.get("user_id")

    delivery = Delivery.query.get(delivery_id)
    if not delivery:
        return jsonify({"error": "Not found"}), 404

    if role == "driver":
        if delivery.driver_id != uid:
            return jsonify({"error": "Not your delivery"}), 403
        allowed = ["status", "notes"]
    else:
        allowed = [
            "status", "vehicle_id", "driver_id", "priority",
            "notes", "estimated_delivery", "customer_name",
            "customer_phone", "pickup_address", "delivery_address",
            "pickup_lat", "pickup_lng", "delivery_lat", "delivery_lng",
            "items", "weight_kg",
        ]

    if "status" in data and data["status"] not in ("pending", "in-transit", "delivered", "cancelled"):
        return jsonify({"error": "Invalid status"}), 400

    prev_status = delivery.status

    for key in allowed:
        if key in data:
            val = data[key]
            if key in ("vehicle_id", "driver_id") and not val:
                val = None
            elif key == "estimated_delivery":
                val = convert_datetime(val)
            elif key in ("weight_kg", "pickup_lat", "pickup_lng", "delivery_lat", "delivery_lng"):
                val = float(val)
            setattr(delivery, key, val)

    _sync_vehicle_driver(delivery.vehicle_id, delivery.driver_id)

    if delivery.status == "delivered" and not delivery.delivered_at:
        delivery.delivered_at = datetime.utcnow()

    # Recalculate Dijkstra ETA when coordinates change or trip starts
    coords_changed = any(k in data for k in ("pickup_lat", "pickup_lng", "delivery_lat", "delivery_lng"))
    if coords_changed or (prev_status != "in-transit" and delivery.status == "in-transit"):
        conditions = get_segment_conditions()
        route_info = compute_route(
            delivery.pickup_lat, delivery.pickup_lng,
            delivery.delivery_lat, delivery.delivery_lng,
            conditions,
        )
        delivery.route_distance_km = route_info["distance_km"]
        delivery.eta_minutes = route_info["eta_minutes"]
        if not data.get("estimated_delivery"):
            delivery.estimated_delivery = datetime.utcnow() + timedelta(minutes=route_info["eta_minutes"])

    db.session.commit()
    return jsonify(enrich(delivery)), 200


@delivery_bp.route("/<delivery_id>", methods=["DELETE"])
@admin_required
def delete(delivery_id):
    delivery = Delivery.query.get(delivery_id)
    if not delivery:
        return jsonify({"error": "Not found"}), 404

    db.session.delete(delivery)
    db.session.commit()
    return jsonify({"message": "Deleted successfully"}), 200