// deliveries.js — with workload-based driver suggestion, auto-geocoding, and Dijkstra routing
const Deliveries = (() => {
  let _all = [];
  let _suggestedDriverId = null;

  function _fmtEta(mins) {
    const m = Math.round(Number(mins) || 0);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r > 0 ? `${h} hr ${r} min` : `${h} hr`;
  }

  async function load() {
    try { _all = await API.get("/api/deliveries/"); render(_all); }
    catch (e) { console.error(e); }
  }

  function render(list) {
    const el = document.getElementById("deliveries-table");
    if (!list.length) { el.innerHTML = `<p style="padding:24px;color:#5a6a7e;text-align:center">No deliveries found.</p>`; return; }
    el.innerHTML = `
      <table>
        <thead><tr>
          <th>Tracking ID</th><th>Customer</th><th>Items</th>
          <th>Pickup</th><th>Delivery</th><th>Status</th><th>Priority</th><th>Actions</th>
        </tr></thead>
        <tbody>${list.map(d => `
          <tr>
            <td><code style="font-size:12px">${esc(d.tracking_id)}</code></td>
            <td><div style="font-weight:600">${esc(d.customer_name)}</div>
                <div style="font-size:11px;color:#5a6a7e">${esc(d.customer_phone)}</div></td>
            <td>${esc(d.items)}</td>
            <td style="font-size:12px;max-width:140px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(d.pickup_address)}">${esc(d.pickup_address)}</td>
            <td style="font-size:12px;max-width:140px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(d.delivery_address)}">${esc(d.delivery_address)}</td>
            <td><span class="badge ${_sc(d.status)}">${d.status}</span></td>
            <td><span class="badge ${_pc(d.priority)}">${d.priority}</span></td>
            <td><div class="gap-8">
              <button class="btn-sm" onclick="Deliveries.openEdit('${d.id}')">Edit</button>
              <button class="btn-sm" onclick="Deliveries.showRoute('${d.id}')">🗺</button>
              <button class="btn-sm btn-del" onclick="Deliveries.remove('${d.id}')">Del</button>
            </div></td>
          </tr>`).join("")}
        </tbody>
      </table>`;
  }

  function filter() {
    const q  = document.getElementById("del-search").value.toLowerCase();
    const st = document.getElementById("del-status").value;
    render(_all.filter(d =>
      (!q  || d.customer_name.toLowerCase().includes(q) || d.tracking_id.toLowerCase().includes(q)) &&
      (!st || d.status === st)
    ));
  }

  async function _dropdowns() {
    const [vehicles, drivers, suggestion] = await Promise.all([
      API.get("/api/vehicles/"),
      API.get("/api/drivers/"),
      API.get("/api/drivers/suggest").catch(() => ({ suggested_driver: null })),
    ]);
    _suggestedDriverId = suggestion?.suggested_driver?.id || null;
    drivers.sort((a, b) => (a.distance_covered || 0) - (b.distance_covered || 0));
    return { vehicles, drivers, suggested: suggestion?.suggested_driver || null };
  }

  function _addressField(id, label, value, latId, lngId, latVal, lngVal) {
    return `
      <div class="field" style="position:relative">
        <label>${esc(label)}</label>
        <div style="display:flex;gap:6px">
          <input id="${id}" value="${esc(value)}" placeholder="Full address, City, State" style="flex:1" />
          <button type="button" id="${id}-geo-btn" title="Geocode address"
            onclick="Map.geocodeField('${id}','${latId}','${lngId}')"
            style="padding:0 12px;background:var(--teal);color:#fff;border:none;border-radius:var(--r);cursor:pointer;font-size:14px;flex-shrink:0">📍</button>
        </div>
        <div style="display:flex;gap:6px;margin-top:4px">
          <input id="${latId}" value="${latVal}" placeholder="Latitude" style="font-size:11px;font-family:monospace" />
          <input id="${lngId}" value="${lngVal}" placeholder="Longitude" style="font-size:11px;font-family:monospace" />
        </div>
      </div>`;
  }

  function _form(d, vehicles, drivers, suggested) {
    const isEdit = !!d;
    const v = (f, def = "") => d ? (d[f] ?? def) : def;
    const selectedDriver = isEdit ? v("driver_id") : (suggested ? suggested.id : "");
    const selectedVehicle = isEdit ? v("vehicle_id") : (suggested?.vehicle_id || "");
    return `
      <div class="f-row">
        <div class="field"><label>Customer Name</label><input id="f-cname" value="${esc(v("customer_name"))}" placeholder="Full name" /></div>
        <div class="field"><label>Customer Phone</label><input id="f-cphone" value="${esc(v("customer_phone"))}" placeholder="10-digit number" /></div>
      </div>
      ${_addressField("f-pickup","Pickup Address",v("pickup_address"),"f-plat","f-plng",v("pickup_lat",28.3670),v("pickup_lng",79.4304))}
      ${_addressField("f-delivery","Delivery Address",v("delivery_address"),"f-dlat","f-dlng",v("delivery_lat",28.3900),v("delivery_lng",79.4500))}
      <div class="f-row">
        <div class="field"><label>Items</label><input id="f-items" value="${esc(v("items"))}" placeholder="e.g. Electronics, Clothing" /></div>
        <div class="field"><label>Weight (kg)</label><input id="f-weight" type="number" value="${v("weight_kg",1)}" min="0.1" step="0.1" /></div>
      </div>
      <div class="f-row">
        <div class="field"><label>Priority</label>
          <select id="f-prio">
            <option value="low" ${v("priority")==="low"?"selected":""}>Low</option>
            <option value="medium" ${v("priority","medium")==="medium"?"selected":""}>Medium</option>
            <option value="high" ${v("priority")==="high"?"selected":""}>High</option>
          </select></div>
        <div class="field"><label>Status</label>
          <select id="f-status" ${!isEdit?"disabled":""}>
            <option value="pending" ${v("status","pending")==="pending"?"selected":""}>Pending</option>
            <option value="in-transit" ${v("status")==="in-transit"?"selected":""}>In Transit</option>
            <option value="delivered" ${v("status")==="delivered"?"selected":""}>Delivered</option>
          </select></div>
      </div>
      <div class="f-row">
        <div class="field"><label>Assign Vehicle</label>
          <select id="f-vehicle">
            <option value="">— None —</option>
            ${vehicles.map(x => `<option value="${x.id}" ${selectedVehicle===x.id?"selected":""}>${esc(x.plate_number)} (${esc(x.vehicle_type)})</option>`).join("")}
          </select></div>
        <div class="field"><label>Assign Driver</label>
          <select id="f-driver">
            <option value="">— None —</option>
            ${drivers.map(x => {
              const dist = (x.distance_covered || 0).toFixed(1);
              const tag = suggested && x.id === suggested.id ? " ★ Suggested" : (!x.is_available ? " (Busy)" : "");
              return `<option value="${x.id}" ${selectedDriver===x.id?"selected":""}>${esc(x.name)} (${dist} km${tag})</option>`;
            }).join("")}
          </select>
          ${suggested ? `<div style="font-size:11px;color:#0d9488;margin-top:4px">⚖️ Least workload: <b>${esc(suggested.name)}</b> (${(suggested.distance_covered||0).toFixed(1)} km) <button type="button" onclick="Deliveries.applySuggested('${suggested.id}','${suggested.vehicle_id||""}')" style="margin-left:4px;padding:1px 6px;font-size:10px;border:1px solid #0d9488;background:transparent;color:#0d9488;border-radius:4px;cursor:pointer">Use</button></div>` : ""}
        </div>
      </div>
      <div class="field"><label>Estimated Delivery <small style="font-weight:400;color:#5a6a7e">(auto-computed via Dijkstra if blank)</small></label>
        <input id="f-eta" type="datetime-local" value="${v("estimated_delivery","").replace("Z","")}" /></div>
      <div class="field"><label>Notes</label><textarea id="f-notes" rows="2">${esc(v("notes"))}</textarea></div>
      <div class="modal-acts">
        <button class="btn-cancel" onclick="Modal.close()">Cancel</button>
        <button class="btn-save" onclick="Deliveries.save('${isEdit ? d.id : ""}')">${isEdit?"Save Changes":"Create Delivery"}</button>
      </div>`;
  }

  function applySuggested(driverId, vehicleId) {
    const drvEl = document.getElementById("f-driver");
    const vehEl = document.getElementById("f-vehicle");
    if (drvEl) drvEl.value = driverId;
    if (vehEl && vehicleId) vehEl.value = vehicleId;
  }

  async function openAdd() {
    const { vehicles, drivers, suggested } = await _dropdowns();
    Modal.open("New Delivery", _form(null, vehicles, drivers, suggested));
  }

  async function openEdit(id) {
    const d = _all.find(x => x.id === id);
    if (!d) return;
    const { vehicles, drivers, suggested } = await _dropdowns();
    Modal.open("Edit Delivery — " + d.tracking_id, _form(d, vehicles, drivers, suggested));
  }

  async function save(id) {
    const pickupAddr = document.getElementById("f-pickup").value.trim();
    const deliveryAddr = document.getElementById("f-delivery").value.trim();
    let plat = parseFloat(document.getElementById("f-plat").value) || 28.3670;
    let plng = parseFloat(document.getElementById("f-plng").value) || 79.4304;
    let dlat = parseFloat(document.getElementById("f-dlat").value) || 28.3900;
    let dlng = parseFloat(document.getElementById("f-dlng").value) || 79.4500;

    if (!id && pickupAddr && plat === 28.3670 && plng === 79.4304) {
      const g = await Map.geocode(pickupAddr);
      if (g) { plat = g.lat; plng = g.lng; }
    }
    if (!id && deliveryAddr && dlat === 28.3900 && dlng === 79.4500) {
      const g = await Map.geocode(deliveryAddr);
      if (g) { dlat = g.lat; dlng = g.lng; }
    }

    const body = {
      customer_name:    document.getElementById("f-cname").value,
      customer_phone:   document.getElementById("f-cphone").value,
      pickup_address:   pickupAddr,
      pickup_lat:       plat,
      pickup_lng:       plng,
      delivery_address: deliveryAddr,
      delivery_lat:     dlat,
      delivery_lng:     dlng,
      items:            document.getElementById("f-items").value,
      weight_kg:        parseFloat(document.getElementById("f-weight").value),
      priority:         document.getElementById("f-prio").value,
      status:           document.getElementById("f-status").value,
      vehicle_id:       document.getElementById("f-vehicle").value || null,
      driver_id:        document.getElementById("f-driver").value  || null,
      notes:            document.getElementById("f-notes").value,
      estimated_delivery: document.getElementById("f-eta").value || null,
    };
    try {
      if (id) await API.put(`/api/deliveries/${id}`, body);
      else     await API.post("/api/deliveries/", body);
      Modal.close(); await load();
    } catch (e) { alert("Save failed: " + e.message); }
  }

  async function remove(id) {
    if (!confirm("Delete this delivery?")) return;
    try { await API.del(`/api/deliveries/${id}`); await load(); }
    catch (e) { alert("Delete failed: " + e.message); }
  }

  // Show Dijkstra route on map for a delivery (Green line)
  async function showRoute(id) {
    const d = _all.find(x => x.id === id);
    if (!d) return;
    if (!d.pickup_lat || !d.delivery_lat) { alert("No coordinates on this delivery. Edit it and geocode the addresses first."); return; }
    Nav.go("map", document.querySelector('[data-sec="map"]'));
    await new Promise(r => setTimeout(r, 300));
    const route = await API.get(`/api/routes/delivery/${id}`).catch(() => null);
    if (!route || !route.coords) { alert("Could not compute route."); return; }

    window._activeRouteDeliveryId = id;
    if (window._deliveryRouteLine) window._deliveryRouteLine.remove();

    const L2 = window.L;
    const line = L2.polyline(route.coords, { color: "#16a34a", weight: 4, opacity: 0.9 }).addTo(window._leafletMap);

    L2.marker([d.pickup_lat, d.pickup_lng], {
      icon: L2.divIcon({ className:"", html:'<div style="background:#16a34a;color:#fff;padding:3px 7px;border-radius:4px;font-size:11px;font-weight:700;white-space:nowrap">📦 Pickup</div>', iconAnchor:[28,10] })
    }).addTo(line._map).bindPopup(d.pickup_address);
    L2.marker([d.delivery_lat, d.delivery_lng], {
      icon: L2.divIcon({ className:"", html:'<div style="background:#dc2626;color:#fff;padding:3px 7px;border-radius:4px;font-size:11px;font-weight:700;white-space:nowrap">🏁 Deliver</div>', iconAnchor:[28,10] })
    }).addTo(line._map).bindPopup(d.delivery_address);

    line._map.fitBounds(line.getBounds(), { padding: [40, 40] });
    window._deliveryRouteLine = line;

    const box = document.getElementById("map-info");
    document.getElementById("map-info-content").innerHTML = `
      <div style="font-family:'Manrope',sans-serif">
        <div style="font-family:'Syne',sans-serif;font-size:15px;font-weight:800;margin-bottom:8px">${esc(d.tracking_id)}</div>
        <div style="font-size:13px;margin-bottom:5px"><b>Distance:</b> ${route.distance_km} km</div>
        <div style="font-size:13px;margin-bottom:5px"><b>Est. Drive:</b> ${_fmtEta(route.eta_minutes)}</div>
        <div style="font-size:12px;color:#5a6a7e;margin-bottom:4px">📦 ${esc(d.pickup_address)}</div>
        <div style="font-size:12px;color:#5a6a7e">🏁 ${esc(d.delivery_address)}</div>
      </div>`;
    box.classList.remove("hidden");
  }

  function _sc(s) { return s==="pending"?"b-pending":s==="in-transit"?"b-transit":"b-delivered"; }
  function _pc(p) { return p==="high"?"b-high":p==="medium"?"b-medium":"b-low"; }

  return { load, render, filter, openAdd, openEdit, save, remove, showRoute, applySuggested };
})();
