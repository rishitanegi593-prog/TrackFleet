// dashboard.js
// Loads stats, recent deliveries, and active vehicles for the dashboard.

const Dashboard = (() => {

  async function load() {
    try {
      const [stats, deliveries, vehicles] = await Promise.all([
        API.get("/api/deliveries/stats"),
        API.get("/api/deliveries/"),
        API.get("/api/vehicles/"),
      ]);
      _renderStats(stats);
      _renderRecentDeliveries(deliveries.slice(0, 6));
      _renderActiveVehicles(vehicles.filter(v => v.status === "active"));
    } catch (e) { console.error("Dashboard load error:", e); }
  }

  function _renderStats(s) {
    const colours = ["c-teal","c-yellow","c-blue","c-green","c-purple","c-orange"];
    const items = [
      { ico:"📦", val: s.total,           lbl: "Total Deliveries" },
      { ico:"⏳", val: s.pending,          lbl: "Pending" },
      { ico:"🚚", val: s.in_transit,       lbl: "In Transit" },
      { ico:"✅", val: s.delivered,         lbl: "Delivered" },
      { ico:"🚛", val: s.active_vehicles,  lbl: "Active Vehicles" },
      { ico:"👤", val: s.total_drivers,    lbl: "Drivers" },
    ];
    document.getElementById("stat-row").innerHTML = items.map((it, i) => `
      <div class="stat-card ${colours[i]}">
        <div class="stat-ico">${it.ico}</div>
        <div class="stat-num">${it.val}</div>
        <div class="stat-lbl">${it.lbl}</div>
      </div>`).join("");
  }

  function _renderRecentDeliveries(deliveries) {
    const el = document.getElementById("dash-deliveries");
    const sc = s => s==="pending"?"b-pending":s==="in-transit"?"b-transit":"b-delivered";
    el.innerHTML = `
      <table>
        <thead><tr>
          <th>Tracking</th><th>Customer</th><th>Status</th><th>Priority</th>
        </tr></thead>
        <tbody>
          ${deliveries.map(d => `
            <tr>
              <td><code style="font-size:12px">${esc(d.tracking_id)}</code></td>
              <td>${esc(d.customer_name)}</td>
              <td><span class="badge ${sc(d.status)}">${d.status}</span></td>
              <td><span class="badge b-${d.priority}">${d.priority}</span></td>
            </tr>`).join("")}
        </tbody>
      </table>`;
  }

  function _renderActiveVehicles(vehicles) {
    const el = document.getElementById("dash-vehicles");
    if (!vehicles.length) {
      el.innerHTML = `<p style="padding:16px;color:#5a6a7e;font-size:13px">No active vehicles.</p>`;
      return;
    }
    const icos = { Truck: "🚛", Van: "🚐", Bike: "🏍️", Car: "🚗" };
    el.innerHTML = vehicles.map(v => `
      <div class="av-item">
        <div class="av-ico">${icos[v.vehicle_type] || "🚚"}</div>
        <div class="av-info">
          <div class="av-plate">${esc(v.plate_number)}</div>
          <div class="av-driver">${v.driver ? esc(v.driver.name) : "No driver"}</div>
        </div>
        <div class="av-speed">${v.speed || 0} km/h</div>
      </div>`).join("");
  }

  return { load };
})();
