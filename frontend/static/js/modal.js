// modal.js
// Generic modal open/close helper used by Deliveries, Vehicles, etc.

const Modal = (() => {
  function open(title, bodyHtml) {
    document.getElementById("modal-title").textContent = title;
    document.getElementById("modal-body").innerHTML    = bodyHtml;
    document.getElementById("modal").classList.remove("hidden");
  }

  function close() {
    document.getElementById("modal").classList.add("hidden");
  }

  return { open, close };
})();
