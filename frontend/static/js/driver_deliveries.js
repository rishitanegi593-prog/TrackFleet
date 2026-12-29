// driver_deliveries.js — Driver can view own deliveries and update status/notes
const DriverDeliveries = (() => {
  let _all = [];

  async function load() {
    try { _all = await API.get("/api/deliveries/"); render(_all); }
    catch (e) { console.error(e); }
  }

  function filter() {
    const st = document.getElementById("driver-del-status").value;
    render(st ? _all.filter(d => d.status === st) : _all);
  }

  function render(list) {
    const el = document.getElementById("driver-deliveries-table");
    if (!list.length) {
      el.innerHTML = `<p style="padding:24px;color:#5a6a7e;text-align:center">No deliveries found.</p>`;
      return;
    }
    const sc = s => s==="pending"?"b-pending":s==="in-transit"?"b-transit":"b-delivered";
    el.innerHTML = `
      <table>
        <thead><tr>
          <th>Tracking ID</th><th>Customer</th><th>Pickup</th><th>Deliver To</th>
          <th>Items</th><th>Status</th><th>Priority</th><th>Update</th>
        </tr></thead>
        <tbody>${list.map(d => `
          <tr>
            <td><code style="font-size:12px">${esc(d.tracking_id)}</code></td>
            <td>
              <div style="font-weight:600">${esc(d.customer_name)}</div>
              <div style="font-size:11px;color:#5a6a7e">${esc(d.customer_phone)}</div>
            </td>
            <td style="font-size:12px;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(d.pickup_address)}">${esc(d.pickup_address)}</td>
            <td style="font-size:12px;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(d.delivery_address)}">${esc(d.delivery_address)}</td>
            <td style="font-size:12px">${esc(d.items)}</td>
            <td><span class="badge ${sc(d.status)}">${d.status}</span></td>
            <td><span class="badge b-${d.priority}">${d.priority}</span></td>
            <td>
              ${d.status !== "delivered"
                ? `<div class="gap-8">
                    ${d.status === "pending"
                      ? `<button class="btn-sm" style="background:#0d9488;color:#fff;border:none" onclick="DriverDeliveries.updateStatus('${d.id}','in-transit')">▶ Start</button>`
                      : `<button class="btn-sm" style="background:#16a34a;color:#fff;border:none" onclick="DriverDeliveries.updateStatus('${d.id}','delivered')">✓ Done</button>`}
                   </div>`
                : `<span style="color:#16a34a;font-size:12px">✅ Delivered</span>`}
            </td>
          </tr>`).join("")}
        </tbody>
      </table>`;
  }

  async function updateStatus(id, newStatus) {
    const labels = { "in-transit": "mark as In-Transit (started)", "delivered": "mark as Delivered" };
    if (!confirm(`Are you sure you want to ${labels[newStatus]}?`)) return;
    try {
      await API.put(`/api/deliveries/${id}`, { status: newStatus });
      await load();
      // Also refresh driver dashboard
      if (typeof DriverDashboard !== "undefined") DriverDashboard.load();
    } catch (e) { alert("Error: " + e.message); }
  }

  return { load, filter, updateStatus };
})();

// ── Driver Dashboard ────────────────────────────────────────────────────────
const DriverDashboard = (() => {
  async function load() {
    try {
      const [stats, deliveries] = await Promise.all([
        API.get("/api/deliveries/stats"),
        API.get("/api/deliveries/"),
      ]);
      _renderStats(stats, deliveries);
      _renderActive(deliveries.filter(d => d.status !== "delivered"));
    } catch (e) { console.error(e); }
  }

  function _renderStats(s, deliveries) {
    const done   = deliveries.filter(d => d.status === "delivered").length;
    const active = deliveries.filter(d => d.status === "in-transit").length;
    const pend   = deliveries.filter(d => d.status === "pending").length;
    const colours = ["c-teal","c-blue","c-green"];
    const items = [
      { ico:"📦", val: deliveries.length,  lbl: "My Deliveries" },
      { ico:"🚚", val: active,             lbl: "In Transit" },
      { ico:"✅", val: done,               lbl: "Delivered" },
      { ico:"⏳", val: pend,               lbl: "Pending" },
    ];
    const row = document.getElementById("driver-stat-row");
    if (!row) return;
    row.innerHTML = items.map((it, i) => `
      <div class="stat-card ${colours[i % colours.length]}">
        <div class="stat-ico">${it.ico}</div>
        <div class="stat-num">${it.val}</div>
        <div class="stat-lbl">${it.lbl}</div>
      </div>`).join("");
  }

  function _renderActive(deliveries) {
    const el = document.getElementById("driver-active-deliveries");
    if (!el) return;
    if (!deliveries.length) {
      el.innerHTML = `<p style="padding:20px;color:#5a6a7e;text-align:center">No active deliveries right now.</p>`;
      return;
    }
    const sc = s => s==="pending"?"b-pending":s==="in-transit"?"b-transit":"b-delivered";
    el.innerHTML = `<table>
      <thead><tr><th>Tracking</th><th>Customer</th><th>Deliver To</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>${deliveries.map(d => `
        <tr>
          <td><code style="font-size:12px">${esc(d.tracking_id)}</code></td>
          <td>${esc(d.customer_name)}</td>
          <td style="font-size:12px">${esc(d.delivery_address)}</td>
          <td><span class="badge ${sc(d.status)}">${d.status}</span></td>
          <td>${d.status === "pending"
            ? `<button class="btn-sm" style="background:#0d9488;color:#fff;border:none" onclick="DriverDeliveries.updateStatus('${d.id}','in-transit')">▶ Start</button>`
            : `<button class="btn-sm" style="background:#16a34a;color:#fff;border:none" onclick="DriverDeliveries.updateStatus('${d.id}','delivered')">✓ Delivered</button>`}
          </td>
        </tr>`).join("")}
      </tbody>
    </table>`;
  }

  return { load };
})();
