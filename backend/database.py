# database.py
# Flask-SQLAlchemy ORM models and MySQL initialization

import re
import uuid
import secrets
from datetime import datetime, date, timedelta
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import inspect, text
from werkzeug.security import generate_password_hash
import pymysql
from config import Config
from route_engine import DEFAULT_SEGMENTS, compute_route

db = SQLAlchemy()


def new_id():
    return str(uuid.uuid4())[:8]


def convert_datetime(value):
    if not value:
        return None
    if isinstance(value, datetime):
        return value
    return datetime.fromisoformat(str(value).replace("Z", "+00:00")).replace(tzinfo=None)


# ─────────────────────────────────────────────────────────────
# SQLAlchemy Models
# ─────────────────────────────────────────────────────────────

_HASH_PREFIXES = ("scrypt:", "pbkdf2:")
# Used to equalise login timing when the email doesn't exist.
DUMMY_HASH = generate_password_hash("not-a-real-password")


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.String(32), primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False)
    password = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(20), nullable=False, default="driver")
    phone = db.Column(db.String(30), default="")
    license = db.Column(db.String(60), default="")
    joined = db.Column(db.Date, default=date.today)
    distance_covered = db.Column(db.Float, nullable=False, default=0.0)

    def to_dict(self):
        # NOTE: the password hash is never serialised.
        return {
            "id": self.id,
            "name": self.name,
            "email": self.email,
            "role": self.role,
            "phone": self.phone or "",
            "license": self.license or "",
            "joined": self.joined.isoformat() if self.joined else "",
            "distance_covered": round(float(self.distance_covered or 0.0), 2),
        }


class Vehicle(db.Model):
    __tablename__ = "vehicles"

    id = db.Column(db.String(32), primary_key=True)
    plate_number = db.Column(db.String(40), nullable=False)
    vehicle_type = db.Column(db.String(40), nullable=False, default="Van")
    model = db.Column(db.String(80), default="")
    capacity_kg = db.Column(db.Integer, default=500)
    driver_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    status = db.Column(db.String(20), nullable=False, default="inactive")
    lat = db.Column(db.Float, nullable=False, default=28.3670)
    lng = db.Column(db.Float, nullable=False, default=79.4304)
    speed = db.Column(db.Float, nullable=False, default=0.0)
    fuel = db.Column(db.Integer, nullable=False, default=100)
    last_update = db.Column(db.DateTime, default=datetime.utcnow)

    def to_dict(self):
        return {
            "id": self.id,
            "plate_number": self.plate_number,
            "vehicle_type": self.vehicle_type,
            "model": self.model or "",
            "capacity_kg": self.capacity_kg,
            "driver_id": self.driver_id,
            "status": self.status,
            "lat": float(self.lat),
            "lng": float(self.lng),
            "speed": float(self.speed or 0.0),
            "fuel": self.fuel,
            "last_update": self.last_update.isoformat() if self.last_update else None,
        }


class Delivery(db.Model):
    __tablename__ = "deliveries"

    id = db.Column(db.String(32), primary_key=True)
    tracking_id = db.Column(db.String(32), unique=True, nullable=False)
    vehicle_id = db.Column(db.String(32), db.ForeignKey("vehicles.id", ondelete="SET NULL"), nullable=True)
    driver_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    customer_name = db.Column(db.String(120), nullable=False)
    customer_phone = db.Column(db.String(30), default="")
    pickup_address = db.Column(db.String(255), default="")
    pickup_lat = db.Column(db.Float, nullable=False, default=28.3670)
    pickup_lng = db.Column(db.Float, nullable=False, default=79.4304)
    delivery_address = db.Column(db.String(255), default="")
    delivery_lat = db.Column(db.Float, nullable=False, default=28.3900)
    delivery_lng = db.Column(db.Float, nullable=False, default=79.4500)
    status = db.Column(db.String(30), nullable=False, default="pending")
    priority = db.Column(db.String(20), nullable=False, default="medium")
    items = db.Column(db.String(255), default="")
    weight_kg = db.Column(db.Float, default=1.0)
    notes = db.Column(db.Text, default="")
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    estimated_delivery = db.Column(db.DateTime, nullable=True)
    delivered_at = db.Column(db.DateTime, nullable=True)
    route_distance_km = db.Column(db.Float, nullable=True)
    eta_minutes = db.Column(db.Float, nullable=True)

    def to_dict(self):
        return {
            "id": self.id,
            "tracking_id": self.tracking_id,
            "vehicle_id": self.vehicle_id,
            "driver_id": self.driver_id,
            "customer_name": self.customer_name,
            "customer_phone": self.customer_phone or "",
            "pickup_address": self.pickup_address or "",
            "pickup_lat": float(self.pickup_lat),
            "pickup_lng": float(self.pickup_lng),
            "delivery_address": self.delivery_address or "",
            "delivery_lat": float(self.delivery_lat),
            "delivery_lng": float(self.delivery_lng),
            "status": self.status,
            "priority": self.priority,
            "items": self.items or "",
            "weight_kg": float(self.weight_kg or 1.0),
            "notes": self.notes or "",
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "estimated_delivery": self.estimated_delivery.isoformat() if self.estimated_delivery else None,
            "delivered_at": self.delivered_at.isoformat() if self.delivered_at else None,
            "route_distance_km": round(float(self.route_distance_km), 2) if self.route_distance_km is not None else None,
            "eta_minutes": round(float(self.eta_minutes), 1) if self.eta_minutes is not None else None,
        }


class GpsHistory(db.Model):
    __tablename__ = "gps_history"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    vehicle_id = db.Column(db.String(32), db.ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False)
    lat = db.Column(db.Float, nullable=False)
    lng = db.Column(db.Float, nullable=False)
    speed = db.Column(db.Float, default=0.0)
    ts = db.Column(db.DateTime, default=datetime.utcnow)


class RoadSegment(db.Model):
    __tablename__ = "road_segments"

    id = db.Column(db.String(32), primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    from_node = db.Column(db.String(32), nullable=False)
    to_node = db.Column(db.String(32), nullable=False)
    distance_km = db.Column(db.Float, nullable=False)
    condition = db.Column(db.String(20), nullable=False, default="Clear")

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "from_node": self.from_node,
            "to_node": self.to_node,
            "distance_km": self.distance_km,
            "condition": self.condition,
        }


def get_segment_conditions():
    """Fetch current road segment conditions from the database as {seg_id: condition}."""
    segments = RoadSegment.query.all()
    return {s.id: s.condition for s in segments}


# ─────────────────────────────────────────────────────────────
# Demo Seed Data
# ─────────────────────────────────────────────────────────────

now = datetime.utcnow

USERS = [
    {
        "id": "u1",
        "name": "Admin User",
        "email": "admin@dms.com",
        "password": None,  # set at seed time (see _seed_password)
        "role": "admin",
        "phone": "9876500000",
        "license": "",
        "joined": date(2024, 1, 1),
        "distance_covered": 0.0,
    },
    {
        "id": "u2",
        "name": "Ravi Kumar",
        "email": "ravi@dms.com",
        "password": None,  # random; admin sets a real one via Edit Driver
        "role": "driver",
        "phone": "9876543210",
        "license": "UP15-DL-001",
        "joined": date(2024, 2, 10),
        "distance_covered": 42.5,
    },
    {
        "id": "u3",
        "name": "Priya Singh",
        "email": "priya@dms.com",
        "password": None,  # random; admin sets a real one via Edit Driver
        "role": "driver",
        "phone": "9123456789",
        "license": "UP15-DL-002",
        "joined": date(2024, 3, 5),
        "distance_covered": 18.0,
    },
    {
        "id": "u4",
        "name": "Amit Sharma",
        "email": "amit@dms.com",
        "password": None,  # random; admin sets a real one via Edit Driver
        "role": "driver",
        "phone": "9988776655",
        "license": "UP15-DL-003",
        "joined": date(2024, 4, 1),
        "distance_covered": 12.0,
    },
]

VEHICLES = [
    {
        "id": "v1",
        "plate_number": "UP15-AB-1234",
        "vehicle_type": "Truck",
        "model": "Tata Ace Gold",
        "capacity_kg": 750,
        "driver_id": "u2",
        "status": "active",
        "lat": 28.3670,
        "lng": 79.4304,
        "speed": 40.0,
        "fuel": 78,
        "last_update": now(),
    },
    {
        "id": "v2",
        "plate_number": "UP15-CD-5678",
        "vehicle_type": "Van",
        "model": "Mahindra Supro",
        "capacity_kg": 500,
        "driver_id": "u3",
        "status": "active",
        "lat": 28.3720,
        "lng": 79.4350,
        "speed": 30.0,
        "fuel": 55,
        "last_update": now(),
    },
    {
        "id": "v3",
        "plate_number": "UP15-EF-9012",
        "vehicle_type": "Bike",
        "model": "Honda Activa",
        "capacity_kg": 50,
        "driver_id": "u4",
        "status": "idle",
        "lat": 28.3600,
        "lng": 79.4200,
        "speed": 0.0,
        "fuel": 90,
        "last_update": now(),
    },
    {
        "id": "v4",
        "plate_number": "UP15-GH-3456",
        "vehicle_type": "Truck",
        "model": "Ashok Leyland Dost",
        "capacity_kg": 1000,
        "driver_id": None,
        "status": "inactive",
        "lat": 28.3500,
        "lng": 79.4100,
        "speed": 0.0,
        "fuel": 30,
        "last_update": now(),
    },
]

DELIVERIES = [
    {
        "id": "d1",
        "tracking_id": "TRK-001",
        "vehicle_id": "v1",
        "driver_id": "u2",
        "customer_name": "Sunita Gupta",
        "customer_phone": "9876543210",
        "pickup_address": "Civil Lines, Bareilly, UP",
        "pickup_lat": 28.3670,
        "pickup_lng": 79.4304,
        "delivery_address": "Pilibhit Bypass, Bareilly, UP",
        "delivery_lat": 28.3900,
        "delivery_lng": 79.4500,
        "status": "in-transit",
        "priority": "high",
        "items": "Electronics Package",
        "weight_kg": 5.0,
        "notes": "Handle with care – fragile items",
        "created_at": now() - timedelta(hours=2),
        "delivered_at": None,
    },
    {
        "id": "d2",
        "tracking_id": "TRK-002",
        "vehicle_id": "v2",
        "driver_id": "u3",
        "customer_name": "Mohan Lal",
        "customer_phone": "9123456789",
        "pickup_address": "Subhash Nagar, Bareilly, UP",
        "pickup_lat": 28.3720,
        "pickup_lng": 79.4350,
        "delivery_address": "Rampur Garden, Bareilly, UP",
        "delivery_lat": 28.3800,
        "delivery_lng": 79.4450,
        "status": "pending",
        "priority": "medium",
        "items": "Clothing Bundle",
        "weight_kg": 2.0,
        "notes": "",
        "created_at": now() - timedelta(hours=5),
        "delivered_at": None,
    },
    {
        "id": "d3",
        "tracking_id": "TRK-003",
        "vehicle_id": "v3",
        "driver_id": "u4",
        "customer_name": "Anjali Verma",
        "customer_phone": "9988776655",
        "pickup_address": "Kutchery Road, Bareilly, UP",
        "pickup_lat": 28.3600,
        "pickup_lng": 79.4200,
        "delivery_address": "Cantonment Area, Bareilly, UP",
        "delivery_lat": 28.3450,
        "delivery_lng": 79.4050,
        "status": "delivered",
        "priority": "low",
        "items": "Food Package",
        "weight_kg": 1.0,
        "notes": "Delivered on time",
        "created_at": now() - timedelta(days=1),
        "delivered_at": now() - timedelta(hours=21),
    },
    {
        "id": "d4",
        "tracking_id": "TRK-004",
        "vehicle_id": None,
        "driver_id": None,
        "customer_name": "Rajesh Pandey",
        "customer_phone": "9001234567",
        "pickup_address": "Izatnagar, Bareilly, UP",
        "pickup_lat": 28.3550,
        "pickup_lng": 79.4150,
        "delivery_address": "Badaun Road, Bareilly, UP",
        "delivery_lat": 28.3300,
        "delivery_lng": 79.3900,
        "status": "pending",
        "priority": "high",
        "items": "Medical Supplies",
        "weight_kg": 3.0,
        "notes": "Urgent – hospital delivery",
        "created_at": now(),
        "delivered_at": None,
    },
]


def _seed_password(user_dict):
    """Return a *hashed* password for a seeded user. Never a hardcoded value."""
    if user_dict["role"] == "admin" and Config.SEED_ADMIN_PASSWORD:
        plain = Config.SEED_ADMIN_PASSWORD
    else:
        plain = secrets.token_urlsafe(16)
        if user_dict["role"] == "admin":
            print("\n" + "=" * 62)
            print(" First-run admin account created")
            print(f"   email   : {user_dict['email']}")
            print(f"   password: {plain}")
            print(" Shown ONCE — save it now and change it after logging in.")
            print("=" * 62 + "\n")
    return generate_password_hash(plain)


def _hash_legacy_passwords():
    """One-time upgrade: hash any password still stored in plaintext."""
    changed = False
    for u in User.query.all():
        if not (u.password or "").startswith(_HASH_PREFIXES):
            u.password = generate_password_hash(u.password or secrets.token_urlsafe(16))
            changed = True
    if changed:
        db.session.commit()
        print("Security: upgraded plaintext passwords to hashes.")


def _ensure_mysql_database():
    """Create the MySQL database if it does not already exist (for local MySQL setup)."""
    if not Config.SQLALCHEMY_DATABASE_URI.startswith("mysql+pymysql://"):
        return
    try:
        if not re.fullmatch(r"[A-Za-z0-9_]+", Config.DB_NAME):
            raise ValueError("DB_NAME may only contain letters, digits and underscores")
        conn = pymysql.connect(
            host=Config.DB_HOST,
            user=Config.DB_USER,
            password=Config.DB_PASSWORD,
            port=Config.DB_PORT,
        )
        with conn.cursor() as cursor:
            cursor.execute(f"CREATE DATABASE IF NOT EXISTS `{Config.DB_NAME}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
        conn.commit()
        conn.close()
    except Exception as e:
        print("Database check note:", e)


def _ensure_schema_migrations():
    """Add new synopsis columns automatically if an older trackfleet_db schema exists."""
    inspector = inspect(db.engine)

    if inspector.has_table("users"):
        user_cols = {c["name"] for c in inspector.get_columns("users")}
        if "distance_covered" not in user_cols:
            db.session.execute(text("ALTER TABLE users ADD COLUMN distance_covered FLOAT NOT NULL DEFAULT 0.0"))
            db.session.commit()
            db.session.execute(text("UPDATE users SET distance_covered = 42.5 WHERE id = 'u2' AND distance_covered = 0"))
            db.session.execute(text("UPDATE users SET distance_covered = 18.0 WHERE id = 'u3' AND distance_covered = 0"))
            db.session.execute(text("UPDATE users SET distance_covered = 12.0 WHERE id = 'u4' AND distance_covered = 0"))
            db.session.commit()

    if inspector.has_table("deliveries"):
        deliv_cols = {c["name"] for c in inspector.get_columns("deliveries")}
        if "route_distance_km" not in deliv_cols:
            db.session.execute(text("ALTER TABLE deliveries ADD COLUMN route_distance_km FLOAT NULL"))
            db.session.commit()
        if "eta_minutes" not in deliv_cols:
            db.session.execute(text("ALTER TABLE deliveries ADD COLUMN eta_minutes FLOAT NULL"))
            db.session.commit()


def initialize_database(app):
    """Initialize tables via Flask-SQLAlchemy and seed initial data if empty."""
    _ensure_mysql_database()

    with app.app_context():
        db.create_all()
        _ensure_schema_migrations()
        _hash_legacy_passwords()

        if RoadSegment.query.count() == 0:
            for seg in DEFAULT_SEGMENTS:
                db.session.add(RoadSegment(
                    id=seg["id"],
                    name=seg["name"],
                    from_node=seg["from_node"],
                    to_node=seg["to_node"],
                    distance_km=seg["distance_km"],
                    condition=seg["condition"],
                ))
            db.session.commit()

        if User.query.count() == 0:
            for u in USERS:
                row = dict(u)
                row["password"] = _seed_password(u)
                db.session.add(User(**row))
            db.session.commit()

            for v in VEHICLES:
                db.session.add(Vehicle(**v))
            db.session.commit()

            for d in DELIVERIES:
                route_info = compute_route(
                    d["pickup_lat"], d["pickup_lng"],
                    d["delivery_lat"], d["delivery_lng"],
                )
                eta_min = route_info["eta_minutes"]
                est_dt = (
                    (now() + timedelta(minutes=eta_min))
                    if d["status"] != "delivered"
                    else (now() - timedelta(hours=20))
                )
                db.session.add(Delivery(
                    **d,
                    estimated_delivery=est_dt,
                    route_distance_km=route_info["distance_km"],
                    eta_minutes=eta_min,
                ))
            db.session.commit()

        print("MySQL Database Initialized Successfully (Flask-SQLAlchemy + PyMySQL)!")