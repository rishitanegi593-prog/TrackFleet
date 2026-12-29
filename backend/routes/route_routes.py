# routes/route_routes.py
# REST endpoints for Dijkstra route calculation, road segment conditions,
# and dynamic route re-optimization with Socket.IO route_update broadcast.

from datetime import datetime, timedelta
from flask import Blueprint, request, jsonify, current_app
from database import db, Delivery, Vehicle, RoadSegment, get_segment_conditions
from auth_helper import token_required, admin_required
from route_engine import compute_route, get_graph_segments

route_bp = Blueprint("routes", __name__)


@route_bp.route("/calculate", methods=["GET"])
def calculate():
    """Calculate shortest path & ETA between two coordinates using Dijkstra."""
    try:
        from_lat = float(request.args.get("from_lat"))
        from_lng = float(request.args.get("from_lng"))
        to_lat = float(request.args.get("to_lat"))
        to_lng = float(request.args.get("to_lng"))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid coordinates"}), 400

    conditions = get_segment_conditions()
    result = compute_route(from_lat, from_lng, to_lat, to_lng, conditions)
    return jsonify(result), 200


@route_bp.route("/delivery/<delivery_id>", methods=["GET"])
def delivery_route(delivery_id):
    """Calculate Dijkstra route for a specific delivery (from vehicle if in-transit)."""
    delivery = Delivery.query.get(delivery_id)
    if not delivery:
        return jsonify({"error": "Delivery not found"}), 404

    start_lat, start_lng = delivery.pickup_lat, delivery.pickup_lng
    if delivery.status == "in-transit" and delivery.vehicle_id:
        vehicle = Vehicle.query.get(delivery.vehicle_id)
        if vehicle:
            start_lat, start_lng = vehicle.lat, vehicle.lng

    conditions = get_segment_conditions()
    result = compute_route(
        start_lat, start_lng,
        delivery.delivery_lat, delivery.delivery_lng,
        conditions
    )
    result["delivery_id"] = delivery.id
    result["tracking_id"] = delivery.tracking_id
    return jsonify(result), 200


@route_bp.route("/segments", methods=["GET"])
@token_required
def list_segments():
    """List all road segments in the location graph with their current condition."""
    conditions = get_segment_conditions()
    return jsonify(get_graph_segments(conditions)), 200


@route_bp.route("/segments/<segment_id>", methods=["PUT"])
@admin_required
def update_segment_condition(segment_id):
    """
    Update a road segment's condition (Clear, Congested, Blocked).
    Automatically re-runs Dijkstra for all active (in-transit) deliveries
    and pushes route_update via Socket.IO (Synopsis Section 5.6).
    """
    data = request.get_json() or {}
    condition = data.get("condition")
    if condition not in ("Clear", "Congested", "Blocked"):
        return jsonify({"error": "Condition must be Clear, Congested, or Blocked"}), 400

    seg = RoadSegment.query.get(segment_id)
    if not seg:
        return jsonify({"error": "Road segment not found"}), 404

    seg.condition = condition
    db.session.commit()

    conditions = get_segment_conditions()
    socketio = current_app.extensions.get("socketio")

    # Re-optimize all in-transit deliveries from their vehicle's current position
    active_deliveries = Delivery.query.filter_by(status="in-transit").all()
    rerouted = []

    for d in active_deliveries:
        start_lat, start_lng = d.pickup_lat, d.pickup_lng
        if d.vehicle_id:
            v = Vehicle.query.get(d.vehicle_id)
            if v:
                start_lat, start_lng = v.lat, v.lng

        route_info = compute_route(
            start_lat, start_lng,
            d.delivery_lat, d.delivery_lng,
            conditions
        )
        eta_min = route_info["eta_minutes"]
        est_dt = datetime.utcnow() + timedelta(minutes=eta_min)

        d.route_distance_km = route_info["distance_km"]
        d.eta_minutes = eta_min
        d.estimated_delivery = est_dt

        update_payload = {
            "delivery_id": d.id,
            "tracking_id": d.tracking_id,
            "vehicle_id": d.vehicle_id,
            "coords": route_info["coords"],
            "distance_km": route_info["distance_km"],
            "eta_minutes": eta_min,
            "estimated_delivery": est_dt.isoformat(),
            "segments_used": route_info["segments_used"],
            "reason": f"{seg.name} marked {condition}",
        }
        rerouted.append(update_payload)

        if socketio:
            socketio.emit("route_update", update_payload)

    db.session.commit()

    return jsonify({
        "segment": seg.to_dict(),
        "rerouted_deliveries": rerouted,
    }), 200
