// track.js — Public order tracking with live gps_update, route_update, and dynamic ETA
const Track = (() => {
  let _trackMap = null;
  let _trackMarker = null;
  let _routeLine = null;
  let _socket = null;

  function _fmtEta(mins) {
    const m = Math.round(Number(mins) || 0);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r > 0 ? `${h} hr ${r} min` : `${h} hr`;
  }

  async function search() {
    const id  = document.getElementById("track-in").value.trim().toUpperCase();
    const out = document.getElementById("track-out");
    if (!id) return;
    out.classList.add("hidden"); out.innerHTML = "";
    try {
      const d = await API.get(`/api/track/${id}`);
      out.innerHTML = _html(d);
      out.classList.remove("hidden");
      if (d.vehicle_lat && d.vehicle_lng) {
        requestAnimationFrame(() => _initTrackMap(d));
      }
    } catch (e) {
      out.innerHTML = `<div class="form-err" style="display:block">❌ ${esc(e.message || "Tracking ID not found")}</div>`;
      out.classList.remove("hidden");
    }
  }

  function _initTrackMap(d) {
    if (_trackMap) { _trackMap.remove(); _trackMap = null; }
    const el = document.getElementById("track-mini-map");
    if (!el) return;
    _trackMap = L.map("track-mini-map", { zoomControl: true, attributionControl: false })
      .setView([d.vehicle_lat, d.vehicle_lng], 14);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(_trackMap);

    _trackMarker = L.marker([d.vehicle_lat, d.vehicle_lng], {
      icon: L.divIcon({ className:"", iconSize:[30,30], iconAnchor:[15,15],
        html:'<div style="width:26px;height:26px;border-radius:50%;background:#16a34a;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;font-size:13px">🚚</div>'
      })
    }).addTo(_trackMap).bindPopup(`<b>${esc(d.vehicle_plate)}</b><br/>${d.vehicle_speed||0} km/h`).openPopup();

    if (d.delivery_lat && d.delivery_lng) {
      L.marker([d.delivery_lat, d.delivery_lng], {
        icon: L.divIcon({ className:"", html:'<div style="background:#dc2626;color:#fff;padding:3px 8px;border-radius:5px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.2)">🏁 Destination</div>', iconAnchor:[28,10] })
      }).addTo(_trackMap);

      _fetchAndDrawRoute(d.vehicle_lat, d.vehicle_lng, d.delivery_lat, d.delivery_lng);
    }

    if (typeof io !== "undefined") {
      if (_socket) _socket.disconnect();
      _socket = io();

      const handleGps = data => {
        if (_trackMarker && (data.plate === d.vehicle_plate || data.id === d.vehicle_id)) {
          _trackMarker.setLatLng([data.lat, data.lng]);
          const spd = document.getElementById("track-live-speed");
          if (spd) spd.innerHTML = `${data.speed || 0} km/h <span style="color:#16a34a;font-size:10px">● LIVE</span>`;
          if (data.eta_minutes != null) {
            const etaEl = document.getElementById("track-live-eta");
            if (etaEl) {
              const dtStr = data.estimated_delivery ? new Date(data.estimated_delivery).toLocaleString() : "";
              etaEl.textContent = `${_fmtEta(data.eta_minutes)} (${data.remaining_distance_km} km)${dtStr ? " · " + dtStr : ""}`;
            }
          }
        }
      };

      _socket.on("gps_update", handleGps);
      _socket.on("vehicle_location", handleGps);

      _socket.on("route_update", data => {
        if (data.tracking_id !== d.tracking_id || !_trackMap) return;
        if (_routeLine) _trackMap.removeLayer(_routeLine);
        _routeLine = L.polyline(data.coords, { color: "#16a34a", weight: 4, opacity: 0.9 }).addTo(_trackMap);
        _trackMap.fitBounds(_routeLine.getBounds(), { padding: [30, 30] });
        const etaEl = document.getElementById("track-live-eta");
        if (etaEl) {
          const dtStr = data.estimated_delivery ? new Date(data.estimated_delivery).toLocaleString() : "";
          etaEl.textContent = `${_fmtEta(data.eta_minutes)} (${data.distance_km} km)${dtStr ? " · " + dtStr : ""}`;
        }
      });
    }
  }

  async function _fetchAndDrawRoute(fLat, fLng, tLat, tLng) {
    try {
      const d = await API.get(`/api/routes/calculate?from_lat=${fLat}&from_lng=${fLng}&to_lat=${tLat}&to_lng=${tLng}`);
      if (d && d.coords && _trackMap) {
        if (_routeLine) _trackMap.removeLayer(_routeLine);
        _routeLine = L.polyline(d.coords, { color:"#16a34a", weight:4, opacity:0.9 }).addTo(_trackMap);
        _trackMap.fitBounds(_routeLine.getBounds(), { padding:[30,30] });
      }
    } catch(e) {}
  }

  function _statusLabel(s) {
    return { "pending":"⏳ Pending","in-transit":"🚚 In Transit","delivered":"✅ Delivered" }[s] || s;
  }
  function _sc(s) { return s==="pending"?"b-pending":s==="in-transit"?"b-transit":"b-delivered"; }

  function _html(d) {
    const tl = (d.timeline||[]).map((step,i) => {
      const done = step.done;
      const active = !step.done && (d.timeline[i-1]?.done ?? false);
      return `<div class="tl-step">
        <div class="tl-dot ${done?"done":active?"now":"wait"}"></div>
        <div class="tl-label" style="color:${done?"#16a34a":active?"#0d9488":"#9aabbf"};font-weight:${done||active?700:400}">${step.step}</div>
      </div>`;
    }).join("");

    const hasVehicle = d.vehicle_lat && d.vehicle_lng;
    const etaText = d.eta_minutes != null
      ? `${_fmtEta(d.eta_minutes)} (${d.route_distance_km || 0} km)${d.estimated_delivery ? " · " + new Date(d.estimated_delivery).toLocaleString() : ""}`
      : (d.estimated_delivery ? new Date(d.estimated_delivery).toLocaleString() : "—");

    return `
      <div class="track-result">
        <div class="tr-top">
          <div class="tr-id">${esc(d.tracking_id)}</div>
          <span class="badge ${_sc(d.status)}">${_statusLabel(d.status)}</span>
        </div>
        <div class="tr-row"><span>Customer</span><span>${esc(d.customer_name)}</span></div>
        <div class="tr-row"><span>Items</span><span>${esc(d.items)}</span></div>
        <div class="tr-row"><span>Priority</span><span>${d.priority}</span></div>
        <div class="tr-row"><span>From</span><span style="text-align:right;max-width:60%">${esc(d.pickup_address)}</span></div>
        <div class="tr-row"><span>To</span><span style="text-align:right;max-width:60%">${esc(d.delivery_address)}</span></div>
        <div class="tr-row"><span>Est. Delivery</span><span id="track-live-eta">${etaText}</span></div>
        ${hasVehicle ? `
        <div class="tr-row"><span>Vehicle</span><span>${esc(d.vehicle_plate)}</span></div>
        <div class="tr-row"><span>Speed</span><span id="track-live-speed">${d.vehicle_speed||0} km/h <span style="color:#16a34a;font-size:10px">● LIVE</span></span></div>` : ""}
        <div class="tr-timeline">${tl}</div>
        ${hasVehicle ? `<div id="track-mini-map" style="height:260px;border-radius:10px;margin-top:16px;border:1.5px solid var(--border);overflow:hidden"></div>` : ""}
      </div>`;
  }

  return { search };
})();
