(function (global) {
  "use strict";
  const U = global.SRB_UTILS;
  const esc = U.escapeHtml;

  let map = null;
  let datasetRef = null;
  let callbacksRef = {};
  let baseLayers = {};
  let overlayRail = null;

  let glowRenderer = null;
  let coreRenderer = null;
  let tierRenderers = {};

  let railGroup = null;
  let stationGroup = null;
  let userGroup = null;
  let linkGroup = null;

  let allWays = [];
  let allStations = [];
  let userLocation = null; // { lat, lon, accuracy }
  let pinnedStation = null;
  let activeController = null;
  let requestSeq = 0;
  let renderTimer = null;
  let pickMode = false;

  let options = {
    showRail: true,
    showMinorLowZoom: false,
    showUser: true
  };

  const TIER_RANK = { 1: 4, 2: 3, 3: 2, 4: 1 };
  const TIER_LABELS = { 1: "总站 / 终点站", 2: "大型站点", 3: "普通站点", 4: "小型站点" };

  function isAvailable() {
    return typeof global.L !== "undefined";
  }

  function showNotice(msg, isError) {
    const el = document.getElementById("mapNotice");
    if (!el) return;
    if (!msg) {
      el.classList.add("hidden");
      el.textContent = "";
      return;
    }
    el.classList.remove("hidden");
    el.classList.toggle("error", Boolean(isError));
    el.textContent = msg;
  }

  function emitStatus(msg) {
    if (typeof callbacksRef.onOsmStatus === "function") {
      callbacksRef.onOsmStatus(msg);
    }
  }

  function makePaneCanvas(name, zIndex) {
    if (!map.getPane(name)) {
      const pane = map.createPane(name);
      pane.style.zIndex = String(zIndex);
    }
    return L.canvas({ pane: name, padding: 0.25 });
  }

  function simplifyCoords(coords, step) {
    if (step <= 1 || coords.length <= 4) return coords;
    const out = [coords[0]];
    for (let i = step; i < coords.length - 1; i += step) out.push(coords[i]);
    out.push(coords[coords.length - 1]);
    return out;
  }

  /**
   * Build a lookup map from normalized Serbian/ASCII station names to official station IDs
   * so live OSM Overpass stations automatically link to the 2026/2027 timetable.
   */
  function buildNameToIdMap(dataset) {
    const mapByName = new Map();
    if (!dataset || !dataset.stationList) return mapByName;
    for (const s of dataset.stationList) {
      const keys = [U.normText(s.name), U.normText(s.ascii), ...(s.aliases || []).map(U.normText)];
      for (const k of keys) {
        if (k && !mapByName.has(k)) mapByName.set(k, s.id);
      }
    }
    return mapByName;
  }

  function matchOfficialStationId(name, tags, nameMap) {
    const candidates = [
      tags && tags["name:sr-Latn"],
      tags && tags.name,
      tags && tags["name:en"],
      name
    ].filter(Boolean);
    for (const c of candidates) {
      const norm = U.normText(c).replace(/\b(zeleznicka stanica|stanica|railway station|station|stajaliste)\b/g, "").trim();
      if (nameMap.has(norm)) return nameMap.get(norm);
      const rawNorm = U.normText(c);
      if (nameMap.has(rawNorm)) return nameMap.get(rawNorm);
    }
    return null;
  }

  function classifyStation(name, tags, matchedId, dataset) {
    const lower = (name || "").toLowerCase();
    // Respect official 2026/2027 timetable hub tiering first
    if (matchedId && dataset && dataset.tiers && dataset.tiers[matchedId]) {
      return dataset.tiers[matchedId].tier;
    }
    if (lower.includes("beograd centar") || lower.includes("belgrade centre") || lower.includes("prokop")) return 1;
    if (tags && (tags.station === "terminus" || tags["railway:station_category"] === "terminus")) return 1;
    if (lower.includes("novi sad") || lower.includes("subotica") || lower === "niš" || lower === "nis") return 1;
    if (tags && (tags.station === "hub" || Number(tags.platforms) >= 6)) return 2;
    if (tags && tags.railway === "halt") return 4;
    if (lower.includes("mokra gora") || lower.includes("šargan") || lower.includes("sargan")) return 4;
    return 3;
  }

  function buildFallbackDataset(dataset) {
    const coords = (dataset && dataset.coords) || {};
    const tiers = (dataset && dataset.tiers) || {};
    const stations = [];
    for (const [sid, c] of Object.entries(coords)) {
      if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
      const st = dataset.stationMap.get(sid);
      const tInfo = tiers[sid] || { tier: 3, services: 0, corridors: 0 };
      stations.push({
        id: sid,
        name: st ? st.name : sid,
        lat: c.lat,
        lon: c.lng,
        tier: tInfo.tier || 3,
        services: tInfo.services || 0,
        source: "verified_fallback"
      });
    }

    const edgeSet = new Set();
    const ways = [];
    for (const svc of ((dataset && dataset.services) || [])) {
      const mapped = [];
      for (const st of (svc.stops || [])) {
        const c = coords[st.id];
        if (c && Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
          if (!mapped.length || mapped[mapped.length - 1].id !== st.id) {
            mapped.push({ id: st.id, lat: c.lat, lon: c.lng });
          }
        }
      }
      for (let i = 0; i < mapped.length - 1; i++) {
        const a = mapped[i], b = mapped[i + 1];
        const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        if (edgeSet.has(key)) continue;
        edgeSet.add(key);
        ways.push({
          name: `${a.id}–${b.id}`,
          narrow: false,
          coords: [[a.lat, a.lon], [b.lat, b.lon]]
        });
      }
    }
    return { ways, stations };
  }

  function init(containerId, dataset, callbacks) {
    datasetRef = dataset;
    callbacksRef = callbacks || {};

    if (!isAvailable()) {
      showNotice("离线模式：未能加载 Leaflet 地图库（需要联网）。左侧 2026/2027 时刻表查询仍可 100% 离线使用。", true);
      emitStatus("Leaflet 未加载（离线模式）");
      return false;
    }

    const cfg = global.SRB_CONFIG.map;
    map = L.map(containerId, {
      center: cfg.center,
      zoom: cfg.zoom,
      minZoom: cfg.minZoom,
      maxZoom: cfg.maxZoom,
      zoomControl: false,
      preferCanvas: true,
      updateWhenIdle: true,
      updateWhenZooming: false
    });
    L.control.zoom({ position: "bottomright" }).addTo(map);

    const osmLayer = L.tileLayer(cfg.tiles.osm.url, {
      attribution: cfg.tiles.osm.attribution,
      maxZoom: cfg.tiles.osm.maxZoom,
      keepBuffer: 2,
      updateWhenIdle: true
    });
    const arcgisLayer = L.tileLayer(cfg.tiles.arcgis.url, {
      attribution: cfg.tiles.arcgis.attribution,
      maxZoom: cfg.tiles.arcgis.maxZoom,
      keepBuffer: 2,
      updateWhenIdle: true
    });
    overlayRail = L.tileLayer(cfg.tiles.openrailway.url, {
      attribution: cfg.tiles.openrailway.attribution,
      maxZoom: cfg.tiles.openrailway.maxZoom,
      opacity: cfg.tiles.openrailway.opacity
    });

    let tileErrors = 0;
    osmLayer.on("tileerror", () => {
      tileErrors += 1;
      if (tileErrors === 4) {
        showNotice("当前环境无法加载 OSM 瓦片，可切换底图为“ArcGIS 浅灰底图”。", false);
      }
    });
    osmLayer.on("tileload", () => {
      if (tileErrors > 0) tileErrors = 0;
    });

    osmLayer.addTo(map);
    // Slightly desaturate basemap so blue rail lines & yellow stations pop sharply
    map.getPane("tilePane").style.filter = "saturate(0.42) brightness(0.96) contrast(1.04)";
    baseLayers = { osm: osmLayer, arcgis: arcgisLayer };

    glowRenderer = makePaneCanvas("railGlowPane", 430);
    coreRenderer = makePaneCanvas("railCorePane", 440);
    tierRenderers = {
      4: makePaneCanvas("tier4Pane", cfg.tierStyles[4].zIndex),
      3: makePaneCanvas("tier3Pane", cfg.tierStyles[3].zIndex),
      2: makePaneCanvas("tier2Pane", cfg.tierStyles[2].zIndex),
      1: makePaneCanvas("tier1Pane", cfg.tierStyles[1].zIndex)
    };
    if (!map.getPane("userPane")) {
      const up = map.createPane("userPane");
      up.style.zIndex = "740";
    }

    railGroup = L.layerGroup().addTo(map);
    stationGroup = L.layerGroup().addTo(map);
    userGroup = L.layerGroup().addTo(map);
    linkGroup = L.layerGroup().addTo(map);

    map.on("moveend zoomend", scheduleRender);
    map.on("click", (ev) => {
      if (!pickMode) return;
      pickMode = false;
      map.getContainer().style.cursor = "";
      if (typeof callbacksRef.onMapPick === "function") {
        callbacksRef.onMapPick(ev.latlng.lat, ev.latlng.lng);
      }
    });

    // Render verified fallback immediately so the map is never blank while Overpass loads
    const fb = buildFallbackDataset(dataset);
    ingestDataset(fb.ways, fb.stations, "内置核验骨架");
    loadOSM(false);
    return true;
  }

  function scheduleRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(renderViewport, 80);
  }

  function renderViewport() {
    if (!map) return;
    const cfg = global.SRB_CONFIG.map;
    const zoom = map.getZoom();
    const bounds = map.getBounds().pad(0.15);

    railGroup.clearLayers();
    stationGroup.clearLayers();

    // 1. Glowing vivid BLUE railway lines (normal + narrow gauge dashed)
    if (options.showRail) {
      const step = zoom <= 7 ? 4 : zoom <= 9 ? 2 : 1;
      for (const w of allWays) {
        if (!bounds.intersects(w.bounds)) continue;
        const pts = simplifyCoords(w.coords, step);
        const isNarrow = Boolean(w.narrow);

        L.polyline(pts, {
          renderer: glowRenderer,
          color: isNarrow ? cfg.railNarrowGlowColor : cfg.railGlowColor,
          weight: isNarrow ? 6 : (zoom <= 7 ? 7 : 9),
          opacity: isNarrow ? 0.28 : 0.36,
          interactive: false
        }).addTo(railGroup);

        L.polyline(pts, {
          renderer: coreRenderer,
          color: isNarrow ? cfg.railNarrowCoreColor : cfg.railCoreColor,
          weight: isNarrow ? 2.4 : (zoom <= 7 ? 3 : 4.2),
          dashArray: isNarrow ? "6 5" : null,
          opacity: 0.96,
          interactive: false
        }).addTo(railGroup);
      }
    }

    // 2. Yellow station markers with strict priority & zoom-gated viewport culling
    const limits = {
      1: Infinity,
      2: zoom <= 6 ? 20 : 120,
      3: zoom < 8 ? 0 : (zoom < 10 ? 160 : 450),
      4: (!options.showMinorLowZoom && zoom < 10) ? 0 : 400
    };
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    const toDraw = [];

    const sourceList = pinnedStation && !allStations.includes(pinnedStation)
      ? [pinnedStation, ...allStations]
      : allStations;

    for (const s of sourceList) {
      const isPinned = pinnedStation === s;
      if (!isPinned && !bounds.contains([s.lat, s.lon])) continue;
      if (!isPinned && counts[s.tier] >= limits[s.tier]) continue;
      counts[s.tier] += 1;
      toDraw.push({ s, isPinned });
    }

    // Draw T4 -> T1 so higher priority markers sit strictly on top
    toDraw.sort((a, b) => b.s.tier - a.s.tier);

    for (const { s, isPinned } of toDraw) {
      const style = cfg.tierStyles[s.tier] || cfg.tierStyles[4];
      const renderer = tierRenderers[s.tier] || tierRenderers[4];

      if (style.outerRadius > 0) {
        L.circleMarker([s.lat, s.lon], {
          renderer,
          radius: style.outerRadius,
          color: style.ring,
          weight: s.tier === 1 ? 2.6 : 2.1,
          fill: false,
          opacity: 0.95,
          interactive: false
        }).addTo(stationGroup);
      }

      const marker = L.circleMarker([s.lat, s.lon], {
        renderer,
        radius: style.radius,
        color: style.stroke,
        weight: style.weight,
        fillColor: style.fill,
        fillOpacity: 0.98
      });

      const matchTag = s.id ? `已关联 2026/2027 时刻表` : `OSM 站点（未直接匹配官方站名）`;
      const actionBtns = s.id
        ? `<div class="mp-actions">
             <button type="button" class="mp-btn" data-action="from" data-sid="${esc(s.id)}">设为出发</button>
             <button type="button" class="mp-btn" data-action="to" data-sid="${esc(s.id)}">设为到达</button>
             <button type="button" class="mp-btn primary" data-action="station" data-sid="${esc(s.id)}">查时刻</button>
           </div>`
        : `<div class="mp-note">可在左侧查站栏手动搜索邻近官方站。</div>`;

      marker.bindPopup(
        `<div class="map-popup">
           <div class="mp-title">${esc(s.name)}</div>
           <div class="mp-meta">等级：T${s.tier} ${esc(TIER_LABELS[s.tier] || "")}</div>
           <div class="mp-meta">坐标：${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}</div>
           <div class="mp-meta">${esc(matchTag)}</div>
           ${actionBtns}
         </div>`,
        { maxWidth: 260 }
      );

      marker.on("popupopen", (ev) => {
        const el = ev.popup.getElement();
        if (!el) return;
        el.querySelectorAll(".mp-btn").forEach((btn) => {
          btn.onclick = () => {
            if (typeof callbacksRef.onStationAction === "function") {
              callbacksRef.onStationAction(btn.dataset.action, btn.dataset.sid);
            }
          };
        });
      });

      marker.addTo(stationGroup);

      if (isPinned) {
        L.circleMarker([s.lat, s.lon], {
          pane: "userPane",
          radius: 17,
          color: "#0055ff",
          weight: 3,
          dashArray: "4 3",
          fill: false,
          interactive: false
        }).addTo(stationGroup);
      }
    }
  }

  function renderUserLocation() {
    if (!map) return;
    userGroup.clearLayers();
    if (!userLocation || !options.showUser) return;

    const { lat, lon, accuracy } = userLocation;
    L.circle([lat, lon], {
      pane: "userPane",
      radius: Math.min(Math.max(accuracy || 60, 25), 2500),
      color: "#0284c7",
      weight: 1.5,
      fillColor: "#38bdf8",
      fillOpacity: 0.16,
      interactive: false
    }).addTo(userGroup);

    L.circleMarker([lat, lon], {
      pane: "userPane",
      radius: 8,
      color: "#ffffff",
      weight: 3,
      fillColor: "#0055ff",
      fillOpacity: 1
    }).bindPopup("当前位置").addTo(userGroup);
  }

  function setUserLocation(lat, lon, accuracy, nearest, shouldFly) {
    userLocation = { lat, lon, accuracy: accuracy || 0 };
    pinnedStation = nearest || null;
    if (!map) return;

    renderUserLocation();
    linkGroup.clearLayers();

    if (nearest) {
      L.polyline([[lat, lon], [nearest.lat, nearest.lon]], {
        pane: "userPane",
        color: "#0055ff",
        weight: 3,
        dashArray: "6 6",
        opacity: 0.85,
        interactive: false
      }).addTo(linkGroup);
    }

    renderViewport();
    if (shouldFly !== false) {
      if (nearest) {
        const tb = L.latLngBounds([[lat, lon], [nearest.lat, nearest.lon]]).pad(0.35);
        map.fitBounds(tb, { maxZoom: 13, duration: 0.65 });
      } else {
        map.flyTo([lat, lon], Math.max(map.getZoom(), 11), { duration: 0.65 });
      }
    }
  }

  function getActiveStations() {
    return allStations;
  }

  function ingestDataset(ways, stations, label) {
    allWays = (ways || [])
      .filter((w) => Array.isArray(w.coords) && w.coords.length >= 2)
      .map((w) => Object.assign({}, w, { bounds: map ? L.latLngBounds(w.coords) : null }));
    allStations = [...(stations || [])].sort((a, b) => (TIER_RANK[b.tier] || 0) - (TIER_RANK[a.tier] || 0));
    emitStatus(`${label}：${allWays.length} 段铁路，${allStations.length} 个站点`);
    renderViewport();
  }

  function readCache() {
    const cfg = global.SRB_CONFIG.map;
    try {
      const raw = localStorage.getItem(cfg.overpassCacheKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || Date.now() - parsed.ts > cfg.overpassCacheTtlMs) return null;
      return parsed.data;
    } catch {
      return null;
    }
  }

  function writeCache(data) {
    const cfg = global.SRB_CONFIG.map;
    try {
      localStorage.setItem(cfg.overpassCacheKey, JSON.stringify({ ts: Date.now(), data }));
    } catch {}
  }

  async function loadOSM(force) {
    const seq = ++requestSeq;
    const cfg = global.SRB_CONFIG.map;

    if (!force) {
      const cached = readCache();
      if (cached && ((cached.ways && cached.ways.length) || (cached.stations && cached.stations.length))) {
        ingestDataset(cached.ways, cached.stations, "本地缓存 OSM");
        showNotice("", false);
        return;
      }
    }

    if (activeController) activeController.abort();
    activeController = new AbortController();

    emitStatus("正在从 Overpass API 拉取塞尔维亚实时 OSM 铁路与站点…");

    const query = `
      [out:json][timeout:40];
      area["ISO3166-1"="RS"][admin_level=2]->.serbia;
      (
        way["railway"~"rail|narrow_gauge"]["service"!~"yard|siding|spur"](area.serbia);
        node["railway"~"station|halt"](area.serbia);
      );
      out body geom;
    `;
    const nameMap = buildNameToIdMap(datasetRef);

    for (const url of cfg.overpassEndpoints) {
      try {
        const resp = await fetch(url, {
          method: "POST",
          signal: activeController.signal,
          headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
          body: "data=" + encodeURIComponent(query)
        });
        if (seq !== requestSeq) return;
        if (!resp.ok) continue;
        const json = await resp.json();
        if (!json.elements || !json.elements.length) continue;

        const ways = [];
        const stations = [];
        for (const el of json.elements) {
          if (el.type === "way" && Array.isArray(el.geometry) && el.geometry.length >= 2) {
            ways.push({
              name: (el.tags && (el.tags.name || el.tags["name:sr"])) || "铁路区段",
              narrow: Boolean(el.tags && el.tags.railway === "narrow_gauge"),
              coords: el.geometry.map((p) => [p.lat, p.lon])
            });
          } else if (el.type === "node" && typeof el.lat === "number" && typeof el.lon === "number") {
            const tags = el.tags || {};
            const name = tags["name:sr-Latn"] || tags.name || tags["name:sr"] || "未命名站点";
            const matchedId = matchOfficialStationId(name, tags, nameMap);
            stations.push({
              id: matchedId,
              name,
              lat: el.lat,
              lon: el.lon,
              tier: classifyStation(name, tags, matchedId, datasetRef),
              source: "osm_live"
            });
          }
        }

        if (ways.length || stations.length) {
          const payload = { ways, stations };
          writeCache(payload);
          ingestDataset(ways, stations, "实时 OSM（已缓存 12h）");
          showNotice("", false);
          return;
        }
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }

    if (seq === requestSeq) {
      const fb = buildFallbackDataset(datasetRef);
      ingestDataset(fb.ways, fb.stations, "内置核验骨架回退");
      showNotice("实时 Overpass 接口暂不可用，已回退到内置 49 站核验骨架（可点击“刷新 OSM”重试）。", false);
    }
  }

  function setOptions(patch) {
    Object.assign(options, patch || {});
    renderUserLocation();
    scheduleRender();
  }

  function setBaseLayer(key) {
    if (!map || !baseLayers[key]) return;
    Object.values(baseLayers).forEach((lyr) => {
      if (map.hasLayer(lyr)) map.removeLayer(lyr);
    });
    baseLayers[key].addTo(map);
    showNotice("", false);
  }

  function toggleOpenRailwayOverlay(enabled) {
    if (!map || !overlayRail) return;
    if (enabled) overlayRail.addTo(map);
    else if (map.hasLayer(overlayRail)) map.removeLayer(overlayRail);
  }

  function setPickMode(enabled) {
    pickMode = Boolean(enabled);
    if (!map) return;
    map.getContainer().style.cursor = pickMode ? "crosshair" : "";
  }

  function focusStation(sidOrObj) {
    if (!map) return false;
    let target = null;
    if (typeof sidOrObj === "string") {
      target = allStations.find((s) => s.id === sidOrObj);
      if (!target && datasetRef && datasetRef.coords && datasetRef.coords[sidOrObj]) {
        const c = datasetRef.coords[sidOrObj];
        target = { lat: c.lat, lon: c.lng };
      }
    } else if (sidOrObj && Number.isFinite(sidOrObj.lat) && Number.isFinite(sidOrObj.lon)) {
      target = sidOrObj;
    }
    if (!target) return false;
    pinnedStation = target;
    map.flyTo([target.lat, target.lon], Math.max(map.getZoom(), 12), { duration: 0.55 });
    scheduleRender();
    return true;
  }

  function updateDataset(dataset) {
    datasetRef = dataset;
    if (!map) return;
    const fb = buildFallbackDataset(dataset);
    // Keep live OSM ways if already loaded; otherwise refresh fallback stations
    if (!allWays.length) ingestDataset(fb.ways, fb.stations, "内置核验骨架");
    else renderViewport();
  }

  function resetView() {
    if (!map) return;
    pinnedStation = null;
    linkGroup.clearLayers();
    map.setView(global.SRB_CONFIG.map.center, global.SRB_CONFIG.map.zoom);
  }

  function zoomIn() {
    if (map) map.zoomIn();
  }

  function zoomOut() {
    if (map) map.zoomOut();
  }

  function invalidateSize() {
    if (map) map.invalidateSize();
  }

  global.SRB_MAP = {
    isAvailable,
    init,
    loadOSM,
    setOptions,
    setBaseLayer,
    toggleOpenRailwayOverlay,
    setPickMode,
    setUserLocation,
    getActiveStations,
    focusStation,
    updateDataset,
    resetView,
    zoomIn,
    zoomOut,
    invalidateSize,
    showNotice
  };
})(window);
