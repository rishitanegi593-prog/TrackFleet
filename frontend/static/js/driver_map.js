// driver_map.js — Driver's own GPS map with live Dijkstra route (green) & route_update listener
const DriverMap = (() => {
  let leaflet = null;
  let initialized = false;
  let myMarker = null;
  let myAccCircle = null;
  let myTrail = [];
  let myTrailLine = null;
  let myRouteLine = null;
  let activeDelivery = null;
  let activeVehicle = null;
  let watchId = null;
  let socket = null;
  let myVehicleId = null;
  let isTracking = false;

  function _fmtEta(mins) {
    const m = Math.round(Number(mins) || 0);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r > 0 ? `${h} hr ${r} min` : `${h} hr`;
  }

  async function init() {
    if (initialized) { leaflet && leaflet.invalidateSize(); return; }
    initialized = true;
    await new Promise(r => setTimeout(r, 80));

    leaflet = L.map("driver-map").setView([28.3670, 79.4304], 14);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap", maxZoom: 19
    }).addTo(leaflet);
    L.control.scale({ metric: true, imperial: false }).addTo(leaflet);

    if (typeof io !== "undefined") {
      socket = io({ auth: { token: localStorage.getItem("dms_token") } });
      socket.on("route_update", data => {
        if (!activeDelivery || data.delivery_id !== activeDelivery.id) return;
        if (myRouteLine) leaflet.removeLayer(myRouteLine);
        myRouteLine = L.polyline(data.coords, { color: "#16a34a", weight: 4, opacity: 0.9 }).addTo(leaflet);
        _updateInfoBox(activeVehicle, activeDelivery, data.distance_km, data.eta_minutes, data.reason);
      });
    }

    const user = Auth.currentUser();
    if (user) {
      try {
        const vehicles = await API.get("/api/vehicles/");
        const mine = vehicles.find(v => v.driver_id === user.id);
        if (mine) {
          myVehicleId = mine.id;
          activeVehicle = mine;
          const delivs = await API.get("/api/deliveries/");
          const active = delivs.find(d => d.status === "in-transit") || delivs.find(d => d.status === "pending");
          if (active && active.delivery_lat) {
            activeDelivery = active;
            L.marker([active.delivery_lat, active.delivery_lng], {
              icon: L.divIcon({ className:"", html:'<div style="background:#dc2626;color:#fff;padding:3px 8px;border-radius:5px;font-size:11px;font-weight:700;white-space:nowrap">🏁 My Destination</div>', iconAnchor:[28,10] })
            }).addTo(leaflet).bindPopup(active.delivery_address);

            const route = await API.get(`/api/routes/delivery/${active.id}`).catch(() => null);
            if (route && route.coords) {
              myRouteLine = L.polyline(route.coords, { color: "#16a34a", weight: 4, opacity: 0.9 }).addTo(leaflet);
              leaflet.fitBounds(myRouteLine.getBounds(), { padding: [40, 40] });
              _updateInfoBox(mine, active, route.distance_km, route.eta_minutes);
            } else {
              _updateInfoBox(mine, active);
            }
          }
        }
      } catch(e) {}
    }
  }

  function startGPS() {
    if (isTracking) return;
    if (!navigator.geolocation) { alert("Your browser/device does not support GPS."); return; }
    isTracking = true;
    document.getElementById("driver-gps-status-bar").innerHTML = `
      <span style="color:#16a34a">● GPS ACTIVE — Broadcasting your location</span>
      <button onclick="DriverMap.stopGPS()" style="margin-left:12px;padding:4px 14px;background:#dc2626;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:12px">Stop GPS</button>`;

    watchId = navigator.geolocation.watchPosition(
      _onPosition,
      err => {
        console.warn("GPS error:", err.message);
        document.getElementById("driver-gps-status-bar").innerHTML =
          `<span style="color:#dc2626">❌ GPS error: ${esc(err.message)}</span>`;
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 }
    );
  }

  function stopGPS() {
    if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    isTracking = false;
    document.getElementById("driver-gps-status-bar").innerHTML = `
      <span>GPS stopped.</span>
      <button onclick="DriverMap.startGPS()" style="margin-left:12px;padding:4px 14px;background:var(--teal);color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:12px">Restart GPS</button>`;
  }

  function _onPosition(pos) {
    const { latitude: lat, longitude: lng, speed, heading, accuracy } = pos.coords;
    const kmh = speed != null ? (speed * 3.6).toFixed(1) : 0;

    if (myAccCircle) leaflet.removeLayer(myAccCircle);
    myAccCircle = L.circle([lat, lng], {
      radius: accuracy||20, color:"#0d9488", fillColor:"#0d9488", fillOpacity:0.07, weight:1
    }).addTo(leaflet);

    const icon = L.divIcon({
      className:"", iconSize:[34,34], iconAnchor:[17,17],
      html:`<div style="width:30px;height:30px;border-radius:50%;background:#0d9488;border:3px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;font-size:16px">🧑</div>`
    });
    if (myMarker) { myMarker.setLatLng([lat,lng]); myMarker.setIcon(icon); }
    else { myMarker = L.marker([lat,lng],{icon,zIndexOffset:200}).addTo(leaflet).bindPopup("📍 Your Location"); }

    myTrail.push([lat,lng]);
    if (myTrail.length > 100) myTrail.shift();
    if (myTrailLine) leaflet.removeLayer(myTrailLine);
    myTrailLine = L.polyline(myTrail, { color:"#0d9488", weight:3, opacity:0.6, dashArray:"5 4" }).addTo(leaflet);

    leaflet.panTo([lat,lng]);

    if (socket && myVehicleId) {
      socket.emit("driver_location", { vehicle_id: myVehicleId, lat, lng, speed, heading, accuracy });
    }

    const panel = document.getElementById("driver-gps-panel");
    if (panel) {
      panel.style.display = "block";
      panel.innerHTML = `
        <div style="font-size:10px;text-transform:uppercase;letter-spacing:1px;color:var(--text3);margin-bottom:4px">Live GPS</div>
        <div style="font-size:11px;font-family:monospace;color:#0d9488"><b>● LIVE</b></div>
        <div style="font-size:11px;color:var(--text2);margin-top:2px">${lat.toFixed(5)}, ${lng.toFixed(5)}</div>
        <div style="font-size:11px;color:var(--text2)">Speed: ${kmh} km/h · ±${Math.round(accuracy||0)}m</div>`;
    }

    document.getElementById("driver-gps-status-bar").innerHTML = `
      <span style="color:#16a34a">● LIVE — ${lat.toFixed(5)}, ${lng.toFixed(5)} · ${kmh} km/h · ±${Math.round(accuracy||0)}m</span>
      <button onclick="DriverMap.stopGPS()" style="margin-left:12px;padding:4px 14px;background:#dc2626;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:12px">Stop GPS</button>`;
  }

  function _updateInfoBox(vehicle, delivery, distKm, etaMin, reason) {
    const box = document.getElementById("driver-map-info");
    document.getElementById("driver-map-info-content").innerHTML = `
      <div style="font-family:'Manrope',sans-serif">
        <div style="font-family:'Syne',sans-serif;font-weight:800;font-size:14px;margin-bottom:6px">Current Assignment</div>
        ${reason ? `<div style="font-size:11px;color:#d97706;margin-bottom:4px">⚡ Re-routed: ${esc(reason)}</div>` : ""}
        <div style="font-size:12px;margin-bottom:4px"><b>Vehicle:</b> ${esc(vehicle.plate_number)}</div>
        <div style="font-size:12px;margin-bottom:4px"><b>Delivery:</b> ${esc(delivery.tracking_id)}</div>
        <div style="font-size:12px;margin-bottom:4px"><b>Customer:</b> ${esc(delivery.customer_name)}</div>
        ${distKm != null ? `<div style="font-size:12px;margin-bottom:4px"><b>Route:</b> ${distKm} km · <b>ETA:</b> ${_fmtEta(etaMin)}</div>` : ""}
        <div style="font-size:12px;color:#dc2626"><b>Deliver to:</b> ${esc(delivery.delivery_address)}</div>
      </div>`;
    box.classList.remove("hidden");
  }

  return { init, startGPS, stopGPS };
})();
