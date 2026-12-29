import os
from datetime import datetime, timedelta
from flask import Flask, render_template, request
from flask_socketio import SocketIO
from flask_cors import CORS
from werkzeug.middleware.proxy_fix import ProxyFix
from config import Config
from auth_helper import verify_token

from database import (
    db, initialize_database, Vehicle, Delivery,
    User, GpsHistory, get_segment_conditions
)
from gps_simulator import start_gps_simulation
from route_engine import compute_route, haversine_km

from routes.auth_routes import auth_bp
from routes.delivery_routes import delivery_bp
from routes.vehicle_routes import vehicle_bp
from routes.driver_routes import driver_bp
from routes.tracking_routes import tracking_bp
from routes.route_routes import route_bp


app = Flask(
    __name__,
    template_folder="../frontend/templates",
    static_folder="../frontend/static",
)

app.config.from_object(Config)

if Config.TRUST_PROXY:
    # Behind Render/nginx: trust one proxy hop for client IP + scheme.
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)

# The frontend is served by this same app, so CORS is only needed if you host
# the frontend elsewhere. Default: no cross-origin access at all.
if Config.ALLOWED_ORIGINS:
    CORS(app, origins=Config.ALLOWED_ORIGINS)

db.init_app(app)
initialize_database(app)

socketio = SocketIO(
    app,
    # None = same-origin only. Set ALLOWED_ORIGINS to allow others.
    cors_allowed_origins=Config.ALLOWED_ORIGINS or None,
    async_mode="threading",
)
app.extensions["socketio"] = socketio

# Register API routes
app.register_blueprint(auth_bp, url_prefix="/api/auth")
app.register_blueprint(delivery_bp, url_prefix="/api/deliveries")
app.register_blueprint(vehicle_bp, url_prefix="/api/vehicles")
app.register_blueprint(driver_bp, url_prefix="/api/drivers")
app.register_blueprint(tracking_bp, url_prefix="/api/track")
app.register_blueprint(route_bp, url_prefix="/api/routes")


@app.after_request
def set_security_headers(resp):
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    resp.headers.setdefault("Permissions-Policy", "geolocation=(self), camera=(), microphone=()")
    resp.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline' https://unpkg.com https://cdn.socket.io; "
        "style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com; "
        "font-src https://fonts.gstatic.com; "
        "img-src 'self' data: https://*.tile.openstreetmap.org https://unpkg.com; "
        "connect-src 'self' ws: wss: https://nominatim.openstreetmap.org; "
        "object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    )
    if request.is_secure:
        resp.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    if request.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/dashboard")
def dashboard():
    return render_template("index.html")


# Socket identity: sid -> verified JWT payload (set on connect if a token is sent).
# Anonymous sockets may still LISTEN (public tracking page) but cannot SEND locations.
_socket_users = {}


@socketio.on("connect")
def on_connect(auth=None):
    token = auth.get("token") if isinstance(auth, dict) else None
    if token:
        with app.app_context():
            payload = verify_token(token)
        if payload:
            _socket_users[request.sid] = payload


@socketio.on("disconnect")
def on_disconnect(*_):
    _socket_users.pop(request.sid, None)


# Real-world GPS: save browser GPS coordinates in MySQL & recalculate ETA
@socketio.on("driver_location")
def on_driver_location(data):
    if not isinstance(data, dict):
        return
    user = _socket_users.get(request.sid)
    if not user:
        return  # unauthenticated sockets cannot write GPS data

    vid = data.get("vehicle_id")
    lat = data.get("lat")
    lng = data.get("lng")
    speed = data.get("speed", 0)

    if not vid or lat is None or lng is None:
        return

    with app.app_context():
        try:
            vehicle = Vehicle.query.get(vid)
            if not vehicle:
                return
            # Only the driver assigned to this vehicle (or an admin) may update it.
            if user.get("role") != "admin" and vehicle.driver_id != user.get("user_id"):
                return

            new_lat = float(lat)
            new_lng = float(lng)
            if not (-90 <= new_lat <= 90 and -180 <= new_lng <= 180):
                return
            moved_km = haversine_km(vehicle.lat, vehicle.lng, new_lat, new_lng)
            speed_kmh = round(float(speed) * 3.6, 1) if speed else 0.0

            vehicle.lat = new_lat
            vehicle.lng = new_lng
            vehicle.speed = speed_kmh
            vehicle.last_update = datetime.utcnow()

            db.session.add(GpsHistory(
                vehicle_id=vid,
                lat=new_lat,
                lng=new_lng,
                speed=speed_kmh,
            ))

            payload = {
                "id": vid,
                "lat": new_lat,
                "lng": new_lng,
                "speed": speed_kmh,
                "plate": vehicle.plate_number,
                "status": vehicle.status,
                "heading": data.get("heading"),
            }

            # Update driver cumulative distance & active delivery ETA
            active_delivery = Delivery.query.filter_by(
                vehicle_id=vid, status="in-transit"
            ).first()
            if active_delivery:
                if vehicle.driver_id and 0 < moved_km < 5.0:
                    driver = User.query.get(vehicle.driver_id)
                    if driver:
                        driver.distance_covered = round(
                            float(driver.distance_covered or 0.0) + moved_km, 3
                        )
                        payload["driver_distance_covered"] = round(driver.distance_covered, 2)

                route_info = compute_route(
                    new_lat, new_lng,
                    active_delivery.delivery_lat, active_delivery.delivery_lng,
                    get_segment_conditions(),
                )
                eta_min = route_info["eta_minutes"]
                est_dt = datetime.utcnow() + timedelta(minutes=eta_min)

                active_delivery.route_distance_km = route_info["distance_km"]
                active_delivery.eta_minutes = eta_min
                active_delivery.estimated_delivery = est_dt

                payload.update({
                    "delivery_id": active_delivery.id,
                    "tracking_id": active_delivery.tracking_id,
                    "remaining_distance_km": route_info["distance_km"],
                    "eta_minutes": eta_min,
                    "estimated_delivery": est_dt.isoformat(),
                })

            db.session.commit()

            socketio.emit("gps_update", payload)
            socketio.emit("vehicle_location", payload)
        except Exception as e:
            db.session.rollback()
            print("GPS Location Error:", type(e).__name__)


if __name__ == "__main__":
    start_gps_simulation(app, socketio)

    port = int(os.environ.get("PORT", 5000))
    print("\nTrackFleet — MySQL + SQLAlchemy Edition")
    print(f"Open → http://127.0.0.1:{port}\n")

    socketio.run(
        app,
        # Local-only by default; set HOST=0.0.0.0 on a server/container.
        host=os.environ.get("HOST", "127.0.0.1"),
        port=port,
        debug=Config.DEBUG,
        use_reloader=False,
        allow_unsafe_werkzeug=not Config.DEBUG,
    )
