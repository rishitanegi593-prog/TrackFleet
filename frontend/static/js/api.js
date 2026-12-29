// api.js
// Centralized API helper.
// Every backend call goes through API.get / API.post / API.put / API.del
// so we only manage the base URL and auth token in one place.

// HTML-escape any untrusted value before putting it into an innerHTML template.
function esc(value) {
  return String(value ?? "").replace(/[&<>"'`]/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" }[c]
  ));
}

const API = (() => {
  const BASE = "";   // same origin — Flask serves both frontend and backend

  function _headers() {
    const token = localStorage.getItem("dms_token");
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  async function _req(method, path, body) {
    const opts = { method, headers: _headers() };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(BASE + path, opts);
    let data = {};
    try { data = await res.json(); } catch (_) { /* non-JSON error body */ }
    if (res.status === 401 && localStorage.getItem("dms_token") && path !== "/api/auth/login") {
      // Token expired/revoked: clear session and return to login.
      localStorage.removeItem("dms_token");
      localStorage.removeItem("dms_user");
      location.reload();
    }
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  return {
    get:  (path)        => _req("GET",    path),
    post: (path, body)  => _req("POST",   path, body),
    put:  (path, body)  => _req("PUT",    path, body),
    del:  (path)        => _req("DELETE", path),
  };
})();
