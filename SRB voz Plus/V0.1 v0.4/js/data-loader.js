(function (global) {
  "use strict";

  async function fetchJson(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${url}`);
    }
    return res.json();
  }

  function normalizeDataset(stationsJson, timetableJson, metaJson, coordsJson) {
    const rawStations = (stationsJson && stationsJson.stations) || {};
    const stationMap = new Map();
    const stationList = [];

    for (const [sid, rec] of Object.entries(rawStations)) {
      const normalized = {
        id: sid,
        name: rec.name_sr || sid,
        ascii: rec.name_ascii || sid.replace(/-/g, " "),
        aliases: Array.isArray(rec.aliases) ? rec.aliases : [],
        sources: Array.isArray(rec.sources) ? rec.sources : []
      };
      stationMap.set(sid, normalized);
      stationList.push(normalized);
    }
    stationList.sort((a, b) => a.name.localeCompare(b.name, "sr"));

    const services = (timetableJson && Array.isArray(timetableJson.services)) ? timetableJson.services : [];
    const meta = metaJson || {};
    const holidaySet = new Set(meta.holidays_2027 || []);

    const cj = coordsJson || {};
    const coords = (cj.coords && typeof cj.coords === "object") ? Object.assign({}, cj.coords) : {};
    const tiers = (cj.tiers && typeof cj.tiers === "object") ? cj.tiers : {};
    const tierLabels = cj.tier_labels || { 1: "总站", 2: "大型站点", 3: "普通站点", 4: "小型站点" };

    return {
      stationMap,
      stationList,
      services,
      meta,
      holidaySet,
      coords,
      tiers,
      tierLabels
    };
  }

  function loadFromGlobals() {
    const st = global.SRB_STATIONS_DATA;
    const tt = global.SRB_TIMETABLE_DATA;
    const meta = global.SRB_META_DATA;
    const coords = global.SRB_COORDS_DATA;
    if (st && st.stations && tt && Array.isArray(tt.services)) {
      return normalizeDataset(st, tt, meta || {}, coords || {});
    }
    return null;
  }

  async function loadFromServer() {
    const paths = global.SRB_CONFIG.dataPaths;
    const [stationsJson, timetableJson, metaJson, coordsJson] = await Promise.all([
      fetchJson(paths.stations),
      fetchJson(paths.timetable),
      fetchJson(paths.meta),
      fetchJson(paths.coords).catch(() => ({}))
    ]);
    return normalizeDataset(stationsJson, timetableJson, metaJson, coordsJson);
  }

  async function loadAuto() {
    const fromJs = loadFromGlobals();
    if (fromJs) return { dataset: fromJs, source: "script_js" };
    const fromHttp = await loadFromServer();
    return { dataset: fromHttp, source: "fetch_json" };
  }

  async function loadFromFiles(fileList) {
    const files = Array.from(fileList || []);
    let stationsJson = null;
    let timetableJson = null;
    let metaJson = null;
    let coordsJson = null;

    for (const file of files) {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const lower = file.name.toLowerCase();
      if (lower.includes("coord") || parsed.coords) {
        coordsJson = parsed;
      } else if (lower.includes("station") || parsed.stations) {
        stationsJson = parsed;
      } else if (lower.includes("timetable") || parsed.services) {
        timetableJson = parsed;
      } else if (lower.includes("meta") || parsed.holidays_2027) {
        metaJson = parsed;
      }
    }

    if (!stationsJson || !timetableJson) {
      throw new Error("请至少同时选择 stations.json 和 timetable.json");
    }
    return normalizeDataset(stationsJson, timetableJson, metaJson || {}, coordsJson || global.SRB_COORDS_DATA || {});
  }

  /**
   * Parse user-imported CSV or JSON coordinate export and merge into dataset.coords.
   * Accepts:
   *  - JSON: { coords: { id: { lat, lng } } }, { id: { lat, lng } }, or [{ id, lat, lng }]
   *  - CSV: header containing id/station_id/name and lat/latitude and lng/lon/longitude
   */
  async function parseCoordsFile(file, stationMap) {
    const raw = (await file.text()).replace(/^\uFEFF/, "").trim();
    const merged = {};
    let matched = 0;
    let skipped = 0;

    function addPoint(idOrName, latVal, lngVal) {
      const lat = Number(latVal);
      const lng = Number(lngVal);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        skipped += 1;
        return;
      }
      const key = String(idOrName || "").trim();
      if (!key) {
        skipped += 1;
        return;
      }
      let sid = stationMap.has(key) ? key : null;
      if (!sid) {
        const lower = key.toLowerCase();
        for (const st of stationMap.values()) {
          if (st.name.toLowerCase() === lower || st.ascii.toLowerCase() === lower || st.id.toLowerCase() === lower) {
            sid = st.id;
            break;
          }
        }
      }
      if (!sid) {
        skipped += 1;
        return;
      }
      merged[sid] = { lat, lng, precision: "imported", source: file.name };
      matched += 1;
    }

    if (file.name.toLowerCase().endsWith(".json") || raw.startsWith("{") || raw.startsWith("[")) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const row of parsed) {
          addPoint(row.id || row.station_id || row.name_sr || row.name, row.lat ?? row.latitude, row.lng ?? row.lon ?? row.longitude);
        }
      } else {
        const src = (parsed.coords && typeof parsed.coords === "object") ? parsed.coords : parsed;
        for (const [k, v] of Object.entries(src)) {
          if (v && typeof v === "object") {
            addPoint(k, v.lat ?? v.latitude, v.lng ?? v.lon ?? v.longitude);
          }
        }
      }
    } else {
      const lines = raw.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length < 2) throw new Error("CSV 文件内容为空或缺少表头。");
      const sep = lines[0].includes(";") && !lines[0].includes(",") ? ";" : ",";
      const headers = lines[0].split(sep).map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ""));
      const idIdx = headers.findIndex((h) => ["id", "station_id", "sid", "name", "name_sr"].includes(h));
      const latIdx = headers.findIndex((h) => ["lat", "latitude"].includes(h));
      const lngIdx = headers.findIndex((h) => ["lng", "lon", "longitude"].includes(h));
      if (idIdx < 0 || latIdx < 0 || lngIdx < 0) {
        throw new Error("CSV 表头需包含 id/station_id/name、lat、lng（或 lon）。");
      }
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
        addPoint(cols[idIdx], cols[latIdx], cols[lngIdx]);
      }
    }

    return { merged, matched, skipped };
  }

  global.SRB_LOADER = {
    loadFromGlobals,
    loadFromServer,
    loadAuto,
    loadFromFiles,
    parseCoordsFile
  };
})(window);
