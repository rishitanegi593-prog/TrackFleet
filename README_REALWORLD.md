# TrackFleet — Real-World GPS Edition

## What changed from the prototype

| Feature | Before (Simulated) | Now (Real-World) |
|---|---|---|
| Vehicle GPS | Random coordinate jitter | Real browser Geolocation API |
| Address input | Plain text only | Nominatim geocoding (📍 button) |
| Delivery route | None | OSRM shortest-path routing |
| Track Order map | No map | Live embedded Leaflet map + route |
| GPS trail | Simulated | Actual driver movement history |
| Idle vehicles | Random movement | Tiny nudge only (visually stable) |

## How to run

```bash
pip install -r backend/requirements.txt
python backend/app.py
```
Open: http://127.0.0.1:5000

## Real GPS — Driver Instructions

1. Log in as a driver (create one from the admin **Drivers** page)
2. Go to **Live Map**
3. Browser will ask for location permission — click **Allow**
4. Your real GPS position broadcasts every few seconds via Socket.IO
5. Admin sees your live position on the map with movement trail

> Works best on a smartphone browser (Chrome/Safari) with GPS hardware.
> On a laptop it uses Wi-Fi/IP positioning (less accurate but functional).

## Geocoding addresses (Admin)

When creating a delivery:
1. Type the full address in Pickup/Delivery fields
2. Click the **📍** button next to the field
3. Lat/Lng fields auto-fill from Nominatim (OpenStreetMap geocoder)
4. A temporary pin appears on the map to confirm location

## Routing

- Click the **🗺** button on any delivery row → switches to Live Map
- Draws the real road route (OSRM) from pickup to delivery point
- Shows distance (km) and estimated drive time (min)
- Track Order page also shows the route from vehicle to destination

## Services used (all free, no API key needed)

- **OpenStreetMap tiles** — map background
- **Nominatim** (nominatim.openstreetmap.org) — address geocoding
- **OSRM** (router.project-osrm.org) — road routing
- **Browser Geolocation API** — real device GPS

## Credentials

No credentials are stored in this repository. The first-run admin password comes from
`SEED_ADMIN_PASSWORD` (or is printed once in the console). See `README.md` and `.env.example`.
