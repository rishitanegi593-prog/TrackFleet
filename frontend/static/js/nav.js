// nav.js — role-aware navigation
const Nav = (() => {
  const PAGES = {
    "dashboard":          { title: "Dashboard",        sub: "Overview of your delivery operations" },
    "map":                { title: "Live GPS Map",      sub: "Real-time vehicle tracking — all fleet" },
    "deliveries":         { title: "Deliveries",        sub: "Create, assign and manage all deliveries" },
    "vehicles":           { title: "Vehicles",          sub: "Fleet management — add, edit, assign drivers" },
    "drivers":            { title: "Drivers",           sub: "Add drivers, assign vehicles, manage accounts" },
    "driver-dashboard":   { title: "My Dashboard",      sub: "Your assigned deliveries and stats" },
    "driver-map":         { title: "GPS & Live Map",    sub: "Your real-time location broadcasting" },
    "driver-deliveries":  { title: "My Deliveries",     sub: "View and update your delivery statuses" },
    "track":              { title: "Track Order",       sub: "Public shipment tracking" },
  };

  function go(secId, btnEl) {
    document.querySelectorAll(".sec").forEach(s => s.classList.remove("active"));
    const sec = document.getElementById("sec-" + secId);
    if (sec) sec.classList.add("active");

    document.querySelectorAll(".s-btn").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");

    const pg = PAGES[secId] || {};
    document.getElementById("page-title").textContent = pg.title || secId;
    document.getElementById("page-sub").textContent   = pg.sub   || "";

    switch (secId) {
      case "dashboard":         Dashboard.load();          break;
      case "map":               Map.init();                break;
      case "deliveries":        Deliveries.load();         break;
      case "vehicles":          Vehicles.load();           break;
      case "drivers":           Drivers.load();            break;
      case "driver-dashboard":  DriverDashboard.load();    break;
      case "driver-map":        DriverMap.init();          break;
      case "driver-deliveries": DriverDeliveries.load();   break;
    }
  }

  return { go };
})();
