# 🚚 TrackFleet — Delivery Management System with GPS Vehicle Tracking
**MCA Mini Project**

---

## 📋 Project Overview

TrackFleet is a web-based **Delivery Management System** with **Real-Time GPS Vehicle Tracking**.  
It allows an admin to manage deliveries, track vehicles on a live map, and assign drivers — all from a single dashboard.

### Features
- 🔐 JWT-based Login (Admin + Driver roles)
- 📊 Dashboard with live statistics
- 🗺️ Real-Time GPS Map (Leaflet + OpenStreetMap, no API key needed)
- 📦 Full Delivery CRUD (Create, Read, Update, Delete)
- 🚛 Vehicle Fleet Management
- 👤 Driver Management
- 🔍 Public Order Tracking by Tracking ID
- 📡 Socket.IO for live GPS simulation (vehicles move on map every 4 seconds)

---

## 🗂️ Project Structure

```
dms/
├── backend/
│   ├── app.py              ← Main Flask server (entry point)
│   ├── config.py           ← App configuration
│   ├── database.py         ← In-memory database with seed data
│   ├── auth_helper.py      ← JWT token functions
│   ├── gps_simulator.py    ← Background GPS simulation thread
│   ├── requirements.txt    ← Python dependencies
│   └── routes/
│       ├── auth_routes.py      ← /api/auth/login, /me
│       ├── delivery_routes.py  ← /api/deliveries/ (CRUD + stats)
│       ├── vehicle_routes.py   ← /api/vehicles/ (CRUD + GPS update)
│       ├── driver_routes.py    ← /api/drivers/
│       └── tracking_routes.py  ← /api/track/<id> (public)
│
└── frontend/
    ├── templates/
    │   └── index.html      ← Single HTML page
    └── static/
        ├── css/
        │   └── main.css    ← All styles
        └── js/
            ├── api.js          ← Centralized fetch wrapper
            ├── auth.js         ← Login / logout
            ├── nav.js          ← Section switching
            ├── map.js          ← Leaflet GPS map
            ├── deliveries.js   ← Deliveries table + modals
            ├── vehicles.js     ← Vehicle grid + modals
            ├── drivers.js      ← Drivers grid
            ├── track.js        ← Public tracking
            ├── dashboard.js    ← Stats + recent lists
            ├── modal.js        ← Modal helper
            └── main.js         ← App bootstrap + clock
```

---

## 🚀 How to Run Locally

### Step 1 — Install Python 3.10+
Download from https://python.org  
Make sure to check "Add Python to PATH" during installation.

### Step 2 — Install dependencies
Open a terminal/command prompt inside the `dms/` folder:
```bash
pip install -r backend/requirements.txt
```

### Step 3 — Configure secrets (required)
```bash
cp .env.example .env          # .env is git-ignored — never commit it
python -c "import secrets; print(secrets.token_hex(32))"   # paste as SECRET_KEY
```
Edit `.env` and set `SECRET_KEY`, your MySQL `DB_USER` / `DB_PASSWORD`, and
optionally `SEED_ADMIN_PASSWORD`.

### Step 4 — Run the server
```bash
python backend/app.py
```

### Step 5 — Open in browser
```
http://127.0.0.1:5000
```

### Login Credentials
On the very first run an admin account (`admin@dms.com`) is created. Its password is
`SEED_ADMIN_PASSWORD` from your `.env`, or — if that is empty — a random password printed
**once** in the console. Log in, then create real driver accounts from the **Drivers** page
(minimum 8 characters). The seeded demo drivers get random passwords; reset them via
**Drivers → Edit** before use.

---

## ☁️ How to Deploy for Free (Render.com)

> You get a live deploy link anyone can open from the internet.

### Step 1 — Create a GitHub account
Go to https://github.com and sign up (free).

### Step 2 — Push your project to GitHub
```bash
git init
git add .
git commit -m "Initial commit - Delivery Management System"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/dms.git
git push -u origin main
```

### Step 3 — Deploy on Render
1. Go to https://render.com → Sign up (free)
2. Click **New → Web Service**
3. Connect your GitHub repository
4. Fill in:
   - **Build Command:** `pip install -r backend/requirements.txt`
   - **Start Command:** `python backend/app.py`
   - **Environment variables:** `SECRET_KEY` (32+ random chars), `DATABASE_URL`,
     `SEED_ADMIN_PASSWORD`, `HOST=0.0.0.0`, `TRUST_PROXY=true`, `FLASK_DEBUG=false`
     (see `.env.example`; set these in the Render dashboard, never in the repo)
5. Click **Deploy**
6. Wait ~2 minutes → You get a URL like `https://trackfleet-dms.onrender.com`

> ⚠️ Free Render apps sleep after 15 minutes of inactivity. First load may take 30 seconds.

---

## 🛠️ Technology Stack

| Layer     | Technology             | Why                              |
|-----------|------------------------|----------------------------------|
| Backend   | Python + Flask         | Simple, readable, widely taught  |
| Real-time | Flask-SocketIO         | Live GPS updates via WebSocket   |
| Auth      | JWT (PyJWT)            | Stateless, token-based security  |
| Frontend  | Vanilla HTML/CSS/JS    | No framework, easy to understand |
| Map       | Leaflet + OpenStreetMap| Free GPS map, no API key needed  |
| Database  | MySQL (SQLAlchemy)     | Persistent relational storage    |

---

## 📡 API Endpoints

| Method | Endpoint                      | Auth | Description              |
|--------|-------------------------------|------|--------------------------|
| POST   | /api/auth/login               | No   | Login                    |
| GET    | /api/deliveries/              | Yes  | Get all deliveries       |
| GET    | /api/deliveries/stats         | Yes  | Dashboard statistics     |
| POST   | /api/deliveries/              | Yes  | Create delivery          |
| PUT    | /api/deliveries/<id>          | Yes  | Update delivery          |
| DELETE | /api/deliveries/<id>          | Yes  | Delete delivery          |
| GET    | /api/vehicles/                | Yes  | Get all vehicles         |
| POST   | /api/vehicles/<id>/location   | Yes  | Update GPS location      |
| GET    | /api/drivers/                 | Yes  | Get all drivers          |
| GET    | /api/track/<tracking_id>      | No   | Public tracking          |

---

## 💡 How to Explain to Your Examiner

**"What is your project?"**
> "TrackFleet is a web-based Delivery Management System. It allows a logistics company to manage all deliveries from a dashboard — assigning vehicles, tracking them live on a GPS map using Socket.IO, and letting customers track their orders by a tracking ID."

**"What technology did you use?"**
> "I used Python with the Flask framework for the backend REST API. For real-time GPS tracking I used Flask-SocketIO which creates a WebSocket connection — this pushes live vehicle coordinates to the browser every 4 seconds. The frontend is pure HTML, CSS, and JavaScript with Leaflet.js for the interactive map."

**"What is JWT?"**
> "JWT stands for JSON Web Token. When a user logs in, the server creates a signed token containing the user ID and role. The browser stores this token and sends it with every API request in the Authorization header. The server verifies the signature to authenticate the user — no session storage is needed."

**"How does GPS tracking work?"**
> "I have a background thread in Python (gps_simulator.py) that runs every 4 seconds and slightly changes the latitude and longitude of active vehicles, simulating real GPS movement. It then broadcasts the new coordinates through Socket.IO. The browser receives these events and moves the vehicle markers on the Leaflet map — all in real time."
