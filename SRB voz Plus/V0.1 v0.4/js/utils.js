(function (global) {
  "use strict";

  function normText(str) {
    return (str || "")
      .toLowerCase()
      .replace(/đ/g, "dj")
      .replace(/š/g, "s")
      .replace(/č/g, "c")
      .replace(/ć/g, "c")
      .replace(/ž/g, "z")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function parseDateLocal(iso) {
    const parts = (iso || "2027-01-01").split("-").map(Number);
    return new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
  }

  function fmtDateISO(dt) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function nextDayISO(iso) {
    const dt = parseDateLocal(iso);
    dt.setDate(dt.getDate() + 1);
    return fmtDateISO(dt);
  }

  function hmToMin(hm) {
    const parts = (hm || "00:00").split(":").map(Number);
    return (parts[0] || 0) * 60 + (parts[1] || 0);
  }

  function fmtDur(min) {
    let total = Number(min) || 0;
    if (total < 0) total += 1440;
    const h = Math.floor(total / 60);
    const m = total % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  function formatArrDep(arr, dep, day) {
    const dTag = day > 0 ? " (+1)" : "";
    if (arr === dep) return `${dep}${dTag}`;
    return `${arr} / ${dep}${dTag}`;
  }

  function debounce(fn, waitMs) {
    let timer = null;
    return function (...args) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), waitMs);
    };
  }

  global.SRB_UTILS = {
    normText,
    escapeHtml,
    parseDateLocal,
    fmtDateISO,
    nextDayISO,
    hmToMin,
    fmtDur,
    formatArrDep,
    debounce
  };
})(window);
