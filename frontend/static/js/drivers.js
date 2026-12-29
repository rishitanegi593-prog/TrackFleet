// drivers.js — Full CRUD for admin, read-only for drivers
// Includes: Create Driver Login (admin), Show Credentials modal, distance_covered workload
const Drivers = (() => {
  let _all = [];

  async function load() {
    try { _all = await API.get("/api/drivers/"); render(); }
    catch (e) { console.error(e); }
  }

  function render() {
    const el = document.getElementById("drivers-grid");
    if (!_all.length) { el.innerHTML = `<p style="color:#5a6a7e;padding:24px">No drivers found.</p>`; return; }
    el.innerHTML = _all.map(d => `
      <div class="d-card">
        <div class="d-av">${esc(d.name.charAt(0))}</div>
        <div class="d-name">${esc(d.name)}</div>
        <div class="d-email">${esc(d.email)}</div>
        <div style="font-size:12px;color:#5a6a7e;margin-bottom:4px">📞 ${esc(d.phone || "—")}</div>
        <div style="font-size:12px;color:#5a6a7e;margin-bottom:12px">🪪 ${esc(d.license || "—")}</div>
        ${d.vehicle
          ? `<div style="margin-bottom:10px"><span class="badge b-active" style="font-size:10px">🚛 ${esc(d.vehicle.plate_number)} (${esc(d.vehicle.vehicle_type)})</span></div>`
          : `<div style="font-size:12px;color:#dc2626;margin-bottom:10px">⚠️ No vehicle assigned</div>`}
        <div class="d-stat">
          <div><span>${d.total_deliveries}</span>Total</div>
          <div><span>${d.completed}</span>Done</div>
          <div><span>${(d.distance_covered || 0).toFixed(1)}</span>km</div>
        </div>
        <div class="v-actions" style="margin-top:12px">
          <button class="btn-sm" onclick="Drivers.showCredentials('${d.id}')">🔑 Login ID</button>
          <button class="btn-sm" onclick="Drivers.openEdit('${d.id}')">✏️ Edit</button>
          <button class="btn-sm" onclick="Drivers.openAssign('${d.id}')">🚛 Assign</button>
          <button class="btn-sm btn-del" onclick="Drivers.remove('${d.id}')">🗑 Delete</button>
        </div>
      </div>`).join("");
  }

  function showCredentials(id) {
    const d = _all.find(x => x.id === id);
    if (!d) return;
    Modal.open("🔑 Driver Login Credentials — " + d.name, `
      <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:10px;padding:16px;margin-bottom:16px">
        <p style="color:#166534;font-size:13px;margin-bottom:12px;font-weight:600">Share these credentials with the driver to let them log in:</p>
        <div style="display:flex;flex-direction:column;gap:10px">
          <div style="background:#fff;border:1px solid #d1fae5;border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <div>
              <div style="font-size:11px;color:#5a6a7e;text-transform:uppercase;letter-spacing:.5px">Email / Login</div>
              <div style="font-size:15px;font-weight:700;color:#0f172a;font-family:monospace" id="cred-email">${esc(d.email)}</div>
            </div>
            <button class="btn-sm" onclick="copyText('cred-email')" style="min-width:60px">📋 Copy</button>
          </div>
          <div style="background:#fff;border:1px solid #d1fae5;border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <div>
              <div style="font-size:11px;color:#5a6a7e;text-transform:uppercase;letter-spacing:.5px">Password</div>
              <div style="font-size:13px;color:#0f172a" id="cred-pass">Passwords are stored encrypted and cannot be viewed. Use <b>Edit</b> to set a new one.</div>
            </div>
          </div>
          <div style="background:#fff;border:1px solid #d1fae5;border-radius:8px;padding:10px 14px">
            <div style="font-size:11px;color:#5a6a7e;text-transform:uppercase;letter-spacing:.5px">Driver ID</div>
            <div style="font-size:13px;font-weight:600;color:#0f172a;font-family:monospace">${d.id}</div>
          </div>
        </div>
        
      </div>
      <div style="background:#fefce8;border:1px solid #fde047;border-radius:8px;padding:10px 14px;font-size:12px;color:#713f12">
        💡 The driver can log in at the main app URL using their email and password. They will only see their own deliveries and GPS panel.
      </div>
      <div class="modal-acts" style="margin-top:16px">
        <button class="btn-save" onclick="Modal.close()">Done</button>
      </div>`);
  }

  function openAdd() {
    Modal.open("➕ Create Driver Login", `
      <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:10px 14px;font-size:12px;color:#1e40af;margin-bottom:16px">
        🔐 This will create a login account for the driver. Share the email & password with them so they can sign in.
      </div>
      <div class="f-row">
        <div class="field"><label>Full Name</label><input id="df-name" placeholder="e.g. Ravi Kumar"/></div>
        <div class="field"><label>Phone Number</label><input id="df-phone" placeholder="10-digit mobile"/></div>
      </div>
      <div class="f-row">
        <div class="field"><label>Email Address <small style="color:#dc2626">(used to log in)</small></label><input id="df-email" type="email" placeholder="driver@example.com"/></div>
        <div class="field"><label>Password</label><input id="df-pass" type="password" placeholder="min 8 characters" autocomplete="new-password"/></div>
      </div>
      <div class="field"><label>Driving License Number</label><input id="df-license" placeholder="e.g. UP15-DL-001"/></div>
      <div class="modal-acts">
        <button class="btn-cancel" onclick="Modal.close()">Cancel</button>
        <button class="btn-save" onclick="Drivers.saveNew()">✅ Create Login</button>
      </div>`);
  }

  function openEdit(id) {
    const d = _all.find(x => x.id === id);
    if (!d) return;
    Modal.open("Edit Driver — " + d.name, `
      <div class="f-row">
        <div class="field"><label>Full Name</label><input id="df-name" value="${esc(d.name)}"/></div>
        <div class="field"><label>Phone Number</label><input id="df-phone" value="${esc(d.phone||"")}"/></div>
      </div>
      <div class="f-row">
        <div class="field"><label>Email Address</label><input id="df-email" value="${esc(d.email)}"/></div>
        <div class="field"><label>New Password <small style="font-weight:400">(leave blank to keep)</small></label><input id="df-pass" type="password" placeholder="leave blank"/></div>
      </div>
      <div class="field"><label>Driving License Number</label><input id="df-license" value="${esc(d.license||"")}"/></div>
      <div class="modal-acts">
        <button class="btn-cancel" onclick="Modal.close()">Cancel</button>
        <button class="btn-save" onclick="Drivers.saveEdit('${id}')">Save Changes</button>
      </div>`);
  }

  async function openAssign(driverId) {
    const d = _all.find(x => x.id === driverId);
    if (!d) return;
    const vehicles = await API.get("/api/vehicles/");
    Modal.open("Assign Vehicle to " + d.name, `
      <p style="color:#5a6a7e;margin-bottom:16px;font-size:13px">Select a vehicle to assign to this driver. Any previous assignment will be replaced.</p>
      <div class="field"><label>Select Vehicle</label>
        <select id="assign-vid">
          <option value="">— Unassign (no vehicle) —</option>
          ${vehicles.map(v => `<option value="${esc(v.id)}" ${d.vehicle_id===v.id?"selected":""}>${esc(v.plate_number)} — ${esc(v.vehicle_type)} ${esc(v.model||"")} ${v.driver&&v.driver_id!==driverId?"(assigned to "+esc(v.driver.name)+")":""}</option>`).join("")}
        </select>
      </div>
      <div class="modal-acts">
        <button class="btn-cancel" onclick="Modal.close()">Cancel</button>
        <button class="btn-save" onclick="Drivers.doAssign('${driverId}')">Assign</button>
      </div>`);
  }

  async function saveNew() {
    const name  = document.getElementById("df-name").value.trim();
    const email = document.getElementById("df-email").value.trim();
    const pass  = document.getElementById("df-pass").value.trim();
    const body = {
      name,
      phone:    document.getElementById("df-phone").value.trim(),
      email,
      password: pass,
      license:  document.getElementById("df-license").value.trim(),
    };
    if (!name || !email) { alert("Name and email are required."); return; }
    if (pass.length < 8) { alert("Password must be at least 8 characters."); return; }
    try {
      const created = await API.post("/api/drivers/", body);
      Modal.close();
      await load();
      setTimeout(() => {
        Modal.open("✅ Driver Login Created!", `
          <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:10px;padding:16px;margin-bottom:16px">
            <p style="color:#166534;font-weight:700;font-size:14px;margin-bottom:14px">🎉 Account created for <strong>${esc(created.name || name)}</strong>. Share these login details:</p>
            <div style="display:flex;flex-direction:column;gap:10px">
              <div style="background:#fff;border:1px solid #d1fae5;border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
                <div>
                  <div style="font-size:11px;color:#5a6a7e;text-transform:uppercase;letter-spacing:.5px">Email / Login</div>
                  <div style="font-size:16px;font-weight:700;color:#0f172a;font-family:monospace" id="nc-email">${esc(email)}</div>
                </div>
                <button class="btn-sm" onclick="copyText('nc-email')">📋 Copy</button>
              </div>
              <div style="background:#fff;border:1px solid #d1fae5;border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
                <div>
                  <div style="font-size:11px;color:#5a6a7e;text-transform:uppercase;letter-spacing:.5px">Password</div>
                  <div style="font-size:16px;font-weight:700;color:#0f172a;font-family:monospace" id="nc-pass">${esc(pass)}</div>
                </div>
                <button class="btn-sm" onclick="copyText('nc-pass')">📋 Copy</button>
              </div>
            </div>
            <p style="color:#6b7280;font-size:11px;margin-top:10px">⚠️ Save these credentials now — passwords are not shown again after this screen.</p>
          </div>
          <div class="modal-acts">
            <button class="btn-save" onclick="Modal.close()">Done</button>
          </div>`);
      }, 200);
    }
    catch (e) { alert("Error: " + e.message); }
  }

  async function saveEdit(id) {
    const pass = document.getElementById("df-pass").value;
    const body = {
      name:    document.getElementById("df-name").value,
      phone:   document.getElementById("df-phone").value,
      email:   document.getElementById("df-email").value,
      license: document.getElementById("df-license").value,
      ...(pass ? { password: pass } : {}),
    };
    try { await API.put(`/api/drivers/${id}`, body); Modal.close(); await load(); }
    catch (e) { alert("Error: " + e.message); }
  }

  async function doAssign(driverId) {
    const vid = document.getElementById("assign-vid").value;
    try {
      await API.post(`/api/drivers/${driverId}/assign-vehicle`, { vehicle_id: vid || null });
      Modal.close(); await load();
    } catch (e) { alert("Error: " + e.message); }
  }

  async function remove(id) {
    const d = _all.find(x => x.id === id);
    if (!confirm(`Delete driver "${d?.name}"? This cannot be undone.`)) return;
    try { await API.del(`/api/drivers/${id}`); await load(); }
    catch (e) { alert("Error: " + e.message); }
  }

  return { load, openAdd, openEdit, openAssign, saveNew, saveEdit, doAssign, remove, showCredentials };
})();

function copyText(elemId) {
  const el = document.getElementById(elemId);
  if (!el) return;
  navigator.clipboard.writeText(el.innerText).then(() => {
    const orig = el.style.background;
    el.style.background = "#bbf7d0";
    setTimeout(() => el.style.background = orig, 800);
  });
}
