from flask import Blueprint, jsonify
from database import Delivery, Vehicle, get_segment_conditions
from route_engine import compute_route

tracking_bp = Blueprint("tracking", __name__)


@tracking_bp.route("/<tracking_id>", methods=["GET"])
def track(tracking_id):
    delivery = Delivery.query.filter_by(tracking_id=tracking_id.upper()).first()
    if not delivery:
        return jsonify({"error": "Tracking ID not found"}), 404

    vehicle = Vehicle.query.get(delivery.vehicle_id) if delivery.vehicle_id else None

    # Compute live Dijkstra ETA from current vehicle position (or pickup) to destination
    route_distance_km = delivery.route_distance_km
    eta_minutes = delivery.eta_minutes
    if delivery.status != "delivered":
        start_lat = vehicle.lat if vehicle else delivery.pickup_lat
        start_lng = vehicle.lng if vehicle else delivery.pickup_lng
        route_info = compute_route(
            start_lat, start_lng,
            delivery.delivery_lat, delivery.delivery_lng,
            get_segment_conditions(),
        )
        route_distance_km = route_info["distance_km"]
        eta_minutes = route_info["eta_minutes"]

    timeline = [
        {"step": "Order Placed", "done": True},
        {"step": "Pickup", "done": delivery.status in ("in-transit", "delivered")},
        {"step": "In Transit", "done": delivery.status in ("in-transit", "delivered")},
        {"step": "Delivered", "done": delivery.status == "delivered"},
    ]

    result = {
        "delivery_id": delivery.id,
        "tracking_id": delivery.tracking_id,
        "status": delivery.status,
        "customer_name": delivery.customer_name,
        "items": delivery.items,
        "pickup_address": delivery.pickup_address,
        "pickup_lat": delivery.pickup_lat,
        "pickup_lng": delivery.pickup_lng,
        "delivery_address": delivery.delivery_address,
        "delivery_lat": delivery.delivery_lat,
        "delivery_lng": delivery.delivery_lng,
        "estimated_delivery": delivery.estimated_delivery.isoformat() if delivery.estimated_delivery else None,
        "delivered_at": delivery.delivered_at.isoformat() if delivery.delivered_at else None,
        "route_distance_km": route_distance_km,
        "eta_minutes": eta_minutes,
        "priority": delivery.priority,
        "vehicle_id": vehicle.id if vehicle else None,
        "vehicle_lat": vehicle.lat if vehicle else None,
        "vehicle_lng": vehicle.lng if vehicle else None,
        "vehicle_speed": vehicle.speed if vehicle else None,
        "vehicle_plate": vehicle.plate_number if vehicle else None,
        "timeline": timeline,
    }

    return jsonify(result), 200