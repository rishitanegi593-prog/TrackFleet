# gps_simulator.py
# Background GPS simulation thread with live Dijkstra ETA recalculation
# and cumulative driver distance_covered tracking via Socket.IO (gps_update).

import threading
import random
from datetime import datetime, timedelta
from config import Config
from database import db, Vehicle, Delivery, User, GpsHistory, get_segment_conditions
from route_engine import compute_route, haversine_km


def _step_towards(lat1, lng1, lat2, lng2, step_km):
    """Move from (lat1, lng1) towards (lat2, lng2) by at most step_km."""
    dist = haversine_km(lat1, lng1, lat2, lng2)
    if dist <= 0.001 or dist <= step_km:
        return lat2, lng2, dist
    ratio = step_km / dist
    new_lat = lat1 + (lat2 - lat1) * ratio
    new_lng = lng1 + (lng2 - lng1) * ratio
    return new_lat, new_lng, step_km


def _simulate_tick(app, socketio):
    """Advance active vehicles along their Dijkstra route and broadcast gps_update."""
    with app.app_context():
        try:
            conditions = get_segment_conditions()
            active_vehicles = Vehicle.query.filter_by(status="active").all()
            idle_vehicles = Vehicle.query.filter_by(status="idle").all()

            for vehicle in active_vehicles:
                active_delivery = Delivery.query.filter_by(
                    vehicle_id=vehicle.id,
                    status="in-transit"
                ).first()

                payload = {
                    "id": vehicle.id,
                    "plate": vehicle.plate_number,
                    "status": vehicle.status,
                }

                if active_delivery:
                    route = compute_route(
                        vehicle.lat, vehicle.lng,
                        active_delivery.delivery_lat, active_delivery.delivery_lng,
                        conditions
                    )
                    coords = route["coords"]
                    avg_speed = route["average_speed_kmh"] or 35.0
                    # Distance covered in GPS_INTERVAL seconds at avg_speed km/h
                    step_km = (avg_speed / 3600.0) * Config.GPS_INTERVAL
                    # Ensure visible movement for classroom/lab demonstration
                    step_km = max(step_km, 0.04)

                    if len(coords) >= 2:
                        target_lat, target_lng = coords[1]
                        new_lat, new_lng, moved_km = _step_towards(
                            vehicle.lat, vehicle.lng, target_lat, target_lng, step_km
                        )
                    else:
                        moved_km = 0.0
                        new_lat, new_lng = vehicle.lat, vehicle.lng

                    # If vehicle reached destination, loop back near pickup for continuous demo
                    if haversine_km(new_lat, new_lng, active_delivery.delivery_lat, active_delivery.delivery_lng) < 0.05:
                        new_lat = active_delivery.pickup_lat
                        new_lng = active_delivery.pickup_lng
                        moved_km = 0.0

                    vehicle.lat = new_lat
                    vehicle.lng = new_lng
                    vehicle.speed = round(avg_speed, 1)
                    vehicle.last_update = datetime.utcnow()

                    db.session.add(GpsHistory(
                        vehicle_id=vehicle.id,
                        lat=new_lat,
                        lng=new_lng,
                        speed=vehicle.speed,
                    ))

                    # Update cumulative driver distance_covered (Synopsis Section 5.4)
                    driver_dist = None
                    if vehicle.driver_id and moved_km > 0:
                        driver = User.query.get(vehicle.driver_id)
                        if driver:
                            driver.distance_covered = round(
                                float(driver.distance_covered or 0.0) + moved_km, 3
                            )
                            driver_dist = round(driver.distance_covered, 2)

                    # Recalculate remaining distance & ETA (Synopsis Section 5.5)
                    updated_route = compute_route(
                        new_lat, new_lng,
                        active_delivery.delivery_lat, active_delivery.delivery_lng,
                        conditions
                    )
                    eta_min = updated_route["eta_minutes"]
                    est_dt = datetime.utcnow() + timedelta(minutes=eta_min)

                    active_delivery.route_distance_km = updated_route["distance_km"]
                    active_delivery.eta_minutes = eta_min
                    active_delivery.estimated_delivery = est_dt

                    payload.update({
                        "lat": new_lat,
                        "lng": new_lng,
                        "speed": vehicle.speed,
                        "delivery_id": active_delivery.id,
                        "tracking_id": active_delivery.tracking_id,
                        "remaining_distance_km": updated_route["distance_km"],
                        "eta_minutes": eta_min,
                        "estimated_delivery": est_dt.isoformat(),
                        "driver_distance_covered": driver_dist,
                    })
                else:
                    # Active vehicle without an in-transit delivery: small realistic movement
                    new_lat = float(vehicle.lat) + (random.random() - 0.5) * 0.0003
                    new_lng = float(vehicle.lng) + (random.random() - 0.5) * 0.0003
                    vehicle.lat = new_lat
                    vehicle.lng = new_lng
                    vehicle.speed = round(random.uniform(20.0, 35.0), 1)
                    vehicle.last_update = datetime.utcnow()

                    payload.update({
                        "lat": new_lat,
                        "lng": new_lng,
                        "speed": vehicle.speed,
                    })

                socketio.emit("gps_update", payload)
                socketio.emit("vehicle_location", payload)

            for vehicle in idle_vehicles:
                new_lat = float(vehicle.lat) + (random.random() - 0.5) * 0.00005
                new_lng = float(vehicle.lng) + (random.random() - 0.5) * 0.00005
                vehicle.lat = new_lat
                vehicle.lng = new_lng
                vehicle.speed = 0.0
                vehicle.last_update = datetime.utcnow()

                payload = {
                    "id": vehicle.id,
                    "lat": new_lat,
                    "lng": new_lng,
                    "speed": 0.0,
                    "plate": vehicle.plate_number,
                    "status": vehicle.status,
                }
                socketio.emit("gps_update", payload)
                socketio.emit("vehicle_location", payload)

            db.session.commit()
        except Exception as e:
            db.session.rollback()
            print("GPS Simulator Error:", e)


def _loop(app, socketio):
    while True:
        _simulate_tick(app, socketio)
        threading.Event().wait(Config.GPS_INTERVAL)


def start_gps_simulation(app, socketio):
    t = threading.Thread(
        target=_loop,
        args=(app, socketio),
        daemon=True
    )
    t.start()
    print(f"GPS Simulator started (interval={Config.GPS_INTERVAL}s, event=gps_update)")