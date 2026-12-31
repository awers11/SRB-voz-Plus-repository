(function (global) {
  "use strict";

  const STORAGE_KEY = "srb_voz_plus_zh_pack_v1";
  let customMap = {};
  let packName = "";

  function loadSaved() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.stations && typeof parsed.stations === "object") {
        customMap = parsed.stations;
        packName = parsed.name || "已保存汉化包";
        return true;
      }
    } catch {}
    return false;
  }

  async function importPackFile(file) {
    const text = (await file.text()).replace(/^\uFEFF/, "").trim();
    const parsed = JSON.parse(text);
    const dict = (parsed && parsed.stations && typeof parsed.stations === "object") ? parsed.stations : parsed;
    if (!dict || typeof dict !== "object" || Array.isArray(dict)) {
      throw new Error("汉化包格式无效，需为 JSON 对象（例如 {\"stations\": {\"beograd-centar\": \"贝尔格莱德中央站\"}}）。");
    }
    const cleaned = {};
    let count = 0;
    for (const [k, v] of Object.entries(dict)) {
      if (k.startsWith("_")) continue;
      if (typeof v === "string" && v.trim()) {
        cleaned[k.trim()] = v.trim();
        count += 1;
      }
    }
    customMap = cleaned;
    packName = file.name;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ name: packName, stations: cleaned }));
    } catch {}
    return { count, name: packName };
  }

  function clearPack() {
    customMap = {};
    packName = "";
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }

  function getStationLabel(stationId, fallbackName) {
    const custom = stationId && customMap[stationId];
    if (custom) return `${custom}`;
    return fallbackName || stationId || "";
  }

  function getStats() {
    return { count: Object.keys(customMap).length, name: packName };
  }

  loadSaved();

  global.SRB_I18N = {
    importPackFile,
    clearPack,
    getStationLabel,
    getStats
  };
})(window);
