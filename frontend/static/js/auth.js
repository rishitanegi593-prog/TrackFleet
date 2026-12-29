// auth.js — role-aware login
const Auth = (() => {
  async function login() {
    const email = document.getElementById("l-email").value.trim();
    const pass  = document.getElementById("l-pass").value;
    const err   = document.getElementById("login-err");
    err.classList.add("hidden");
    try {
      const data = await API.post("/api/auth/login", { email, password: pass });
      localStorage.setItem("dms_token", data.token);
      localStorage.setItem("dms_user",  JSON.stringify(data.user));
      _applyUser(data.user);
      _showApp(data.user.role);
    } catch (e) {
      err.textContent = e.message || "Login failed. Check credentials.";
      err.classList.remove("hidden");
    }
  }

  function logout() {
    localStorage.removeItem("dms_token");
    localStorage.removeItem("dms_user");
    document.getElementById("login-screen").classList.add("active");
    document.getElementById("main-app").classList.remove("active");
    document.getElementById("l-pass").value = "";
  }

  function _applyUser(user) {
    document.getElementById("s-uname").textContent  = user.name;
    document.getElementById("s-urole").textContent  = user.role === "admin" ? "Administrator" : "Driver";
    document.getElementById("s-avatar").textContent = user.name.charAt(0).toUpperCase();
  }

  function _showApp(role) {
    document.getElementById("login-screen").classList.remove("active");
    document.getElementById("main-app").classList.add("active");
    // Show correct nav
    document.getElementById("admin-nav").style.display  = role === "admin"  ? "" : "none";
    document.getElementById("driver-nav").style.display = role === "driver" ? "" : "none";
    App.init(role);
  }

  function autoLogin() {
    const token = localStorage.getItem("dms_token");
    const user  = JSON.parse(localStorage.getItem("dms_user") || "null");
    if (token && user) { _applyUser(user); _showApp(user.role); }
  }

  function currentUser() {
    return JSON.parse(localStorage.getItem("dms_user") || "null");
  }

  function isAdmin() {
    const u = currentUser();
    return u && u.role === "admin";
  }

  return { login, logout, autoLogin, currentUser, isAdmin };
})();
