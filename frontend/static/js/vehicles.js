// vehicles.js
// Renders the vehicle card grid and handles add / status-update.

const Vehicles = (() => {
  let _all = [];

  async function load() {
    try {
      _all = await API.get("/api/vehicles/");
      render();
    } catch (e) { console.error(e); }
  }

  function render() {
    const el = document.getElementById("vehicles-grid");
    if (!_all.length) {
      el.innerHTML = `<p style="color:#5a6a7e">No vehicles found.</p>`;
      return;
    }
    el.innerHTML = _all.map(v => `
      <div class="v-card">
        <div class="v-head">
          <div>
            <div class="v-plate">${esc(v.plate_number)}</div>
            <div class="v-model">${esc(v.vehicle_type)} · ${esc(v.model || "—")}</div>
          </div>
          <span class="badge ${_sc(v.status)}">${v.status}</span>
        </div>
        <div class="v-row"><span>Capacity</span><span>${v.capacity_kg} kg</span></div>
        <div class="v-row"><span>Driver</span><span>${v.driver ? esc(v.driver.name) : "Not assigned"}</span></div>
        <div class="v-row"><span>Fuel</span><span>${v.fuel || 0}%</span></div>
        <div class="v-row"><span>Speed</span><span>${v.speed || 0} km/h</span></div>
        <div class="v-gps">📡 ${v.lat.toFixed(5)}, ${v.lng.toFixed(5)}</div>
        <div class="v-actions">
          <button class="btn-sm" onclick="Vehicles.openEdit('${v.id}')">Edit Status</button>
          <button class="btn-sm btn-del" onclick="Vehicles.remove('${v.id}')">Remove</button>
        </div>
      </div>`).join("");
  }

  function openAdd() {
    Modal.open("Add New Vehicle", `
      <div class="f-row">
        <div class="field"><label>Plate Number</label>
          <input id="vf-plate" placeholder="UP15-XX-0000" /></div>
        <div class="field"><label>Vehicle Type</label>
          <select id="vf-type">
            <option>Truck</option><option>Van</option><option>Bike</option><option>Car</option>
          </select></div>
      </div>
      <div class="f-row">
        <div class="field"><label>Model</label>
          <input id="vf-model" placeholder="e.g. Tata Ace" /></div>
        <div class="field"><label>Capacity (kg)</label>
          <input id="vf-cap" type="number" value="500" min="1" /></div>
      </div>
      <div class="modal-acts">
        <button class="btn-cancel" onclick="Modal.close()">Cancel</button>
        <button class="btn-save" onclick="Vehicles.save('')">Add Vehicle</button>
      </div>`);
  }

  function openEdit(id) {
    const v = _all.find(x => x.id === id);
    if (!v) return;
    Modal.open("Edit Vehicle — " + v.plate_number, `
      <div class="field"><label>Status</label>
        <select id="vf-status">
          <option value="active"   ${v.status==="active"  ?"selected":""}>Active</option>
          <option value="idle"     ${v.status==="idle"    ?"selected":""}>Idle</option>
          <option value="inactive" ${v.status==="inactive"?"selected":""}>Inactive</option>
        </select></div>
      <div class="modal-acts">
        <button class="btn-cancel" onclick="Modal.close()">Cancel</button>
        <button class="btn-save" onclick="Vehicles.save('${id}')">Save</button>
      </div>`);
  }

  async function save(id) {
    try {
      if (id) {
        await API.put(`/api/vehicles/${id}`, { status: document.getElementById("vf-status").value });
      } else {
        await API.post("/api/vehicles/", {
          plate_number: document.getElementById("vf-plate").value,
          vehicle_type: document.getElementById("vf-type").value,
          model:        document.getElementById("vf-model").value,
          capacity_kg:  parseInt(document.getElementById("vf-cap").value),
        });
      }
      Modal.close();
      await load();
    } catch (e) { alert("Error: " + e.message); }
  }

  async function remove(id) {
    if (!confirm("Remove this vehicle from the fleet?")) return;
    try { await API.del(`/api/vehicles/${id}`); await load(); }
    catch (e) { alert("Error: " + e.message); }
  }

  function _sc(s) {
    return s==="active"?"b-active":s==="idle"?"b-idle":"b-inactive";
  }

  function listenSocket() {
    if (typeof io === "undefined") return;
    const socket = io();
    const handleGps = data => {
      const v = _all.find(x => x.id === data.id);
      if (v) { v.lat = data.lat; v.lng = data.lng; v.speed = data.speed; }
    };
    socket.on("gps_update", handleGps);
    socket.on("vehicle_location", handleGps);
  }

  return { load, render, openAdd, openEdit, save, remove, listenSocket };
})();
