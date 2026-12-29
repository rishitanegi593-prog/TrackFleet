// main.js
const App = (() => {
  function init(role) {
    _startClock();
    if (role === "admin") {
      Dashboard.load();
      Vehicles.listenSocket();
    } else {
      DriverDashboard.load();
    }
  }

  function _startClock() {
    const tick = () => {
      const el = document.getElementById("clock");
      if (el) el.textContent = new Date().toLocaleTimeString();
    };
    tick(); setInterval(tick, 1000);
  }

  return { init };
})();

window.addEventListener("DOMContentLoaded", () => { Auth.autoLogin(); });

document.addEventListener("keydown", e => {
  if (e.key === "Enter") {
    const ls = document.getElementById("login-screen");
    if (ls && ls.classList.contains("active")) Auth.login();
  }
});
