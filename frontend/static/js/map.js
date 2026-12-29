// map.js — Real-Time GPS & Dijkstra Dynamic Routing Edition
const Map = (() => {
  let leaflet = null;
  let markers = {};
  let routeLayers = {};
  let segmentLayers = {};
  let segmentsVisible = false;
  let initialized = false;
  let socket = null;
  let myVehicleId = null;
  let watchId = null;
  let accuracyCircle = null;
  let openInfoVid = null;
  const _vcache = {};

  const NOM = "https://nominatim.openstreetmap.org";

  function _colour(status) {
    return status === "active" ? "#16a34a" : status === "idle" ? "#d97706" : "#6b7280";
  }

  function _segColour(cond) {
    return cond === "Blocked" ? "#dc2626" : cond === "Congested" ? "#d97706" : "#16a34a";
  }

  function _fmtEta(mins) {
    const m = Math.round(Number(mins) || 0);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r > 0 ? `${h} hr ${r} min` : `${h} hr`;
  }

  async function init() {
    if (initialized) {
      if (leaflet) leaflet.invalidateSize();
      await _loadVehicles(false);
      if (openInfoVid) {
        const box = document.getElementById("map-info");
        if (box && !box.classList.contains("hidden")) _showInfoBox(openInfoVid);
      }
      return;
    }
    initialized = true;
    await new Promise(r => setTimeout(r, 80));
    leaflet = L.map("map", { zoomControl: true }).setView([28.3670, 79.4304], 13);
    window._leafletMap = leaflet;
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '© <a href="https://openstreetmap.org">OpenStreetMap</a>', maxZoom: 19
    }).addTo(leaflet);
    L.control.scale({ metric: true, imperial: false }).addTo(leaflet);
    _injectTrafficControl();
    await _loadVehicles(true);
    _connectSocket();
    _checkDriverMode();
  }

  function _injectTrafficControl() {
    const legend = document.querySelector("#sec-map .map-overlay-legend");
    if (!legend || document.getElementById("traffic-toggle-btn")) return;
    const wrap = document.createElement("div");
    wrap.style.cssText = "margin-top:8px;padding-top:8px;border-top:1px solid var(--border)";
    wrap.innerHTML = `
      <button id="traffic-toggle-btn" onclick="Map.toggleSegments()"
        style="width:100%;padding:4px 8px;font-size:11px;font-weight:600;border-radius:6px;border:1px solid var(--border);background:var(--bg3);cursor:pointer">
        🚦 Road Conditions
      </button>
      <div id="traffic-seg-list" class="hidden" style="margin-top:6px;max-height:170px;overflow-y:auto;font-size:11px;width:210px"></div>`;
    legend.appendChild(wrap);
  }

  async function toggleSegments() {
    const listEl = document.getElementById("traffic-seg-list");
    if (!listEl) return;
    segmentsVisible = !segmentsVisible;
    if (!segmentsVisible) {
      listEl.classList.add("hidden");
      Object.values(segmentLayers).forEach(l => leaflet && leaflet.removeLayer(l));
      segmentLayers = {};
      return;
    }
    listEl.classList.remove("hidden");
    await _loadSegments();
  }

  async function _loadSegments() {
    try {
      const segs = await API.get("/api/routes/segments");
      Object.values(segmentLayers).forEach(l => leaflet && leaflet.removeLayer(l));
      segmentLayers = {};

      segs.forEach(s => {
        const line = L.polyline(s.coords, {
          color: _segColour(s.condition),
          weight: s.condition === "Clear" ? 3 : 5,
          opacity: s.condition === "Clear" ? 0.55 : 0.85,
          dashArray: s.condition === "Blocked" ? "6 6" : null,
        }).addTo(leaflet);
        line.bindPopup(`<b>${esc(s.name)}</b><br/>Distance: ${s.distance_km} km<br/>Condition: <b>${esc(s.condition)}</b>`);
        segmentLayers[s.id] = line;
      });

      const listEl = document.getElementById("traffic-seg-list");
      if (listEl) {
        listEl.innerHTML = segs.map(s => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;padding:3px 0;border-bottom:1px solid var(--border)">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:115px" title="${esc(s.name)}">${esc(s.name)}</span>
            <select onchange="Map.setSegmentCondition('${s.id}', this.value)"
              style="font-size:10px;padding:2px 4px;border-radius:4px;border:1px solid var(--border);background:#fff;color:${_segColour(s.condition)};font-weight:700">
              <option value="Clear" ${s.condition==="Clear"?"selected":""}>Clear</option>
              <option value="Congested" ${s.condition==="Congested"?"selected":""}>Congested</option>
              <option value="Blocked" ${s.condition==="Blocked"?"selected":""}>Blocked</option>
            </select>
          </div>`).join("");
      }
    } catch (e) { console.error("Load segments:", e); }
  }

  async function setSegmentCondition(segId, condition) {
    try {
      await API.put(`/api/routes/segments/${segId}`, { condition });
      await _loadSegments();
    } catch (e) { alert("Failed to update road condition: " + e.message); }
  }

  async function _loadVehicles(fitBounds = false) {
    try {
      const vehicles = await API.get("/api/vehicles/");
      vehicles.forEach(v => { _vcache[v.id] = v; _upsertMarker(v); });
      if (fitBounds && vehicles.length) {
        const ll = vehicles.map(v => [v.lat, v.lng]);
        try { leaflet.fitBounds(ll, { padding: [40, 40], maxZoom: 15 }); } catch(e) {}
      }
    } catch (e) { console.error("Map load:", e); }
  }

  function _vehicleIcon(v, heading) {
    const col = _colour(v.status || "active");
    const emoji = v.vehicle_type === "Bike" ? "🏍" : v.vehicle_type === "Van" ? "🚐" : "🚛";
    const arrow = (v.speed > 0 && heading != null)
      ? `<div style="position:absolute;top:-12px;left:50%;transform:translateX(-50%) rotate(${heading}deg);font-size:11px;color:${col}">▲</div>` : "";
    return L.divIcon({
      className: "", iconSize: [32, 32], iconAnchor: [16, 16],
      html: `<div style="position:relative;width:32px;height:32px">${arrow}
        <div style="width:28px;height:28px;border-radius:50%;background:${col};border:3px solid #fff;
          box-shadow:0 2px 8px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font-size:13px;">${emoji}</div></div>`
    });
  }

  function _upsertMarker(v, heading) {
    if (!leaflet) return;
    const { lat, lng } = v;
    if (markers[v.id]) {
      const m = markers[v.id];
      m.icon.setLatLng([lat, lng]);
      m.icon.setIcon(_vehicleIcon(v, heading));
      m.label.setLatLng([lat, lng]);
      m.trailPoints.push([lat, lng]);
      if (m.trailPoints.length > 80) m.trailPoints.shift();
      m.trail.setLatLngs(m.trailPoints);
    } else {
      const trailPoints = [[lat, lng]];
      const trail = L.polyline(trailPoints, { color: _colour(v.status), weight: 2, opacity: 0.45, dashArray: "4 4" }).addTo(leaflet);
      const icon  = L.marker([lat, lng], { icon: _vehicleIcon(v, heading), zIndexOffset: 100 }).addTo(leaflet);
      icon.on("click", () => _showInfoBox(v.id));
      const label = L.marker([lat, lng], {
        icon: L.divIcon({ className: "", iconAnchor: [35, -8],
          html: `<div style="background:#fff;border:1.5px solid #d1dce8;padding:2px 7px;border-radius:5px;font-size:10px;font-weight:700;font-family:monospace;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.12)">${esc(v.plate_number)}</div>`
        }), interactive: false
      }).addTo(leaflet);
      markers[v.id] = { icon, label, trail, trailPoints };
    }
  }

  function _ago(ts) {
    if (!ts) return "—";
    const s = Math.floor((Date.now() - new Date(ts + (ts.endsWith("Z") ? "" : "Z")).getTime()) / 1000);
    if (s < 5) return "just now"; if (s < 60) return s + "s ago";
    return Math.floor(s / 60) + "m ago";
  }

  function _showInfoBox(vid) {
    const v = _vcache[vid];
    if (!v) return;
    openInfoVid = vid;
    const eta = v.eta_minutes ?? v.active_delivery?.eta_minutes;
    const remDist = v.remaining_distance_km ?? v.active_delivery?.route_distance_km;
    const box = document.getElementById("map-info");
    document.getElementById("map-info-content").innerHTML = `
      <div style="font-family:'Manrope',sans-serif">
        <div style="font-family:'Syne',sans-serif;font-size:16px;font-weight:800;margin-bottom:4px">${esc(v.plate_number)}</div>
        <div style="font-size:12px;color:#5a6a7e;margin-bottom:12px">${esc(v.vehicle_type)} · ${esc(v.model || "")}</div>
        <div style="font-size:13px;margin-bottom:5px"><b>Driver:</b> ${v.driver ? esc(v.driver.name) : "Not assigned"}</div>
        <div style="font-size:13px;margin-bottom:5px"><b>Status:</b> <span style="color:${_colour(v.status)}">${v.status}</span></div>
        <div style="font-size:13px;margin-bottom:5px"><b>Speed:</b> ${v.speed || 0} km/h</div>
        <div style="font-size:13px;margin-bottom:5px"><b>Fuel:</b> ${v.fuel || 0}%</div>
        ${eta != null ? `<div style="font-size:13px;margin-bottom:5px"><b>Live ETA:</b> ${_fmtEta(eta)} (${remDist ?? "—"} km)</div>` : ""}
        <div style="font-size:12px;font-family:monospace;color:#0d9488;margin:8px 0">${v.lat.toFixed(6)}, ${v.lng.toFixed(6)}</div>
        <div style="font-size:11px;color:#9aabbf;margin-bottom:10px">Updated ${_ago(v.last_update)}</div>
        <button onclick="Map.centerOn('${vid}')" style="margin-bottom:6px;padding:6px 12px;background:var(--teal);color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:12px;width:100%">📍 Center Map</button>
        <button onclick="Map.showHistory('${vid}')" style="padding:6px 12px;background:var(--bg3);border:1px solid var(--border);border-radius:6px;cursor:pointer;font-size:12px;width:100%">📈 GPS Trail History</button>
      </div>`;
    box.classList.remove("hidden");
  }

  function closeInfo() {
    openInfoVid = null;
    document.getElementById("map-info").classList.add("hidden");
  }

  function centerOn(vid) {
    const m = markers[vid];
    if (m && leaflet) leaflet.flyTo(m.icon.getLatLng(), 16, { duration: 1 });
  }

  async function showHistory(vid) {
    try {
      const hist = await API.get(`/api/vehicles/${vid}/history`);
      if (!hist.length) { alert("No GPS history recorded yet."); return; }
      const line = hist.map(p => [p.lat, p.lng]);
      if (routeLayers[vid]) leaflet.removeLayer(routeLayers[vid]);
      routeLayers[vid] = L.polyline(line, { color: "#16a34a", weight: 3, opacity: 0.75 }).addTo(leaflet);
      leaflet.fitBounds(routeLayers[vid].getBounds(), { padding: [30, 30] });
    } catch (e) { console.error(e); }
  }

  // ── GEOCODING (Nominatim) ────────────────────────────────────────────────
  async function geocode(address) {
    const url = `${NOM}/search?q=${encodeURIComponent(address)}&format=json&limit=1`;
    try {
      const r = await fetch(url, { headers: { "Accept-Language": "en" } });
      const d = await r.json();
      if (d.length) return { lat: parseFloat(d[0].lat), lng: parseFloat(d[0].lon), label: d[0].display_name };
    } catch (e) { console.error("Geocode:", e); }
    return null;
  }

  async function reverseGeocode(lat, lng) {
    try {
      const r = await fetch(`${NOM}/reverse?lat=${lat}&lon=${lng}&format=json`);
      const d = await r.json();
      return d.display_name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    } catch (e) {}
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }

  // ── DIJKSTRA ROUTING (Backend route_engine.py) ───────────────────────────
  async function getRoute(fromLat, fromLng, toLat, toLng) {
    try {
      const d = await API.get(`/api/routes/calculate?from_lat=${fromLat}&from_lng=${fromLng}&to_lat=${toLat}&to_lng=${toLng}`);
      if (d && d.coords) {
        return { coords: d.coords, dist: d.distance_km, dur: Math.round(d.eta_minutes) };
      }
    } catch (e) { console.error("Route:", e); }
    return null;
  }

  async function geocodeField(inputId, latId, lngId) {
    const addr = document.getElementById(inputId)?.value;
    if (!addr) return;
    const btn = document.getElementById(inputId + "-geo-btn");
    if (btn) { btn.textContent = "…"; btn.disabled = true; }
    const r = await geocode(addr);
    if (btn) { btn.textContent = "📍"; btn.disabled = false; }
    if (r) {
      if (latId) document.getElementById(latId).value = r.lat.toFixed(6);
      if (lngId) document.getElementById(lngId).value = r.lng.toFixed(6);
      if (leaflet) {
        const mk = L.marker([r.lat, r.lng]).addTo(leaflet);
        mk.bindPopup(addr.split(",")[0]).openPopup();
        leaflet.setView([r.lat, r.lng], 14);
        setTimeout(() => leaflet.removeLayer(mk), 6000);
      }
    } else { alert("Address not found. Be more specific (include city/state)."); }
  }

  // ── SOCKET.IO (gps_update + route_update) ────────────────────────────────
  function _connectSocket() {
    if (typeof io === "undefined") return;
    socket = io({ auth: { token: localStorage.getItem("dms_token") } });

    const handleGps = data => {
      let v = _vcache[data.id];
      if (!v) return;
      v.lat = data.lat; v.lng = data.lng;
      v.speed = data.speed; v.status = data.status || v.status;
      v.eta_minutes = data.eta_minutes ?? v.eta_minutes;
      v.remaining_distance_km = data.remaining_distance_km ?? v.remaining_distance_km;
      v.last_update = new Date().toISOString();
      _upsertMarker(v, data.heading);
      if (openInfoVid === data.id) {
        const box = document.getElementById("map-info");
        if (box && !box.classList.contains("hidden")) _showInfoBox(data.id);
      }
    };

    socket.on("gps_update", handleGps);
    socket.on("vehicle_location", handleGps);

    socket.on("route_update", data => {
      if (!leaflet) return;
      if (window._activeRouteDeliveryId && window._activeRouteDeliveryId !== data.delivery_id) return;
      if (window._deliveryRouteLine) leaflet.removeLayer(window._deliveryRouteLine);
      window._deliveryRouteLine = L.polyline(data.coords, {
        color: "#16a34a", weight: 4, opacity: 0.9
      }).addTo(leaflet);
      const box = document.getElementById("map-info");
      if (box && !box.classList.contains("hidden")) {
        document.getElementById("map-info-content").innerHTML = `
          <div style="font-family:'Manrope',sans-serif">
            <div style="font-family:'Syne',sans-serif;font-size:15px;font-weight:800;margin-bottom:6px">${esc(data.tracking_id)} (Re-routed)</div>
            <div style="font-size:12px;color:#d97706;margin-bottom:6px">⚡ ${esc(data.reason || "Traffic updated")}</div>
            <div style="font-size:13px;margin-bottom:5px"><b>Distance:</b> ${data.distance_km} km</div>
            <div style="font-size:13px;margin-bottom:5px"><b>Updated ETA:</b> ${_fmtEta(data.eta_minutes)}</div>
          </div>`;
      }
    });
  }

  // ── DRIVER MODE ──────────────────────────────────────────────────────────
  function _checkDriverMode() {
    const user = JSON.parse(localStorage.getItem("dms_user") || "null");
    if (!user || user.role !== "driver") return;
    _startDriverGPS(user);
  }

  async function _startDriverGPS(user) {
    try {
      const vehicles = await API.get("/api/vehicles/");
      vehicles.forEach(v => { _vcache[v.id] = v; });
      const mine = vehicles.find(v => v.driver_id === user.id);
      if (!mine) return;
      myVehicleId = mine.id;
      _showDriverPanel(mine);
      if (!navigator.geolocation) return;
      watchId = navigator.geolocation.watchPosition(
        pos => _onDriverPosition(pos),
        err => console.warn("GPS:", err.message),
        { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
      );
    } catch (e) { console.error(e); }
  }

  function _onDriverPosition(pos) {
    const { latitude: lat, longitude: lng, speed, heading, accuracy } = pos.coords;
    if (accuracyCircle) leaflet.removeLayer(accuracyCircle);
    accuracyCircle = L.circle([lat, lng], {
      radius: accuracy || 20, color: "#0d9488", fillColor: "#0d9488", fillOpacity: 0.07, weight: 1
    }).addTo(leaflet);
    if (leaflet.getZoom() < 15) leaflet.setView([lat, lng], 15);
    else leaflet.panTo([lat, lng]);
    if (socket && myVehicleId) socket.emit("driver_location", { vehicle_id: myVehicleId, lat, lng, speed, heading, accuracy });
    _updateDriverPanel(lat, lng, speed, accuracy);
  }

  function _showDriverPanel(vehicle) {
    const panel = document.getElementById("driver-gps-panel");
    if (!panel) return;
    panel.style.display = "block";
    panel.innerHTML = `
      <div style="font-size:10px;text-transform:uppercase;letter-spacing:1px;color:var(--text3);margin-bottom:4px">Your Vehicle</div>
      <div style="font-weight:700;font-family:'Syne',sans-serif">${esc(vehicle.plate_number)}</div>
      <div id="driver-gps-status" style="font-size:11px;color:#9aabbf;margin-top:4px">⏳ Acquiring GPS…</div>`;
  }

  function _updateDriverPanel(lat, lng, speed, accuracy) {
    const el = document.getElementById("driver-gps-status");
    if (!el) return;
    const spd = speed != null ? (speed * 3.6).toFixed(1) + " km/h" : "0 km/h";
    el.innerHTML = `<span style="color:#16a34a">● LIVE</span> ${lat.toFixed(5)}, ${lng.toFixed(5)}<br/>Speed: ${spd} · ±${Math.round(accuracy||0)}m`;
  }

  return { init, closeInfo, centerOn, showHistory, geocode, reverseGeocode, getRoute, geocodeField, toggleSegments, setSegmentCondition };
})();
