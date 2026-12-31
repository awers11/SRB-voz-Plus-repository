(function (global) {
  "use strict";

  const CFG = global.SRB_CONFIG;
  const U = global.SRB_UTILS;
  const CAL = global.SRB_CALENDAR;
  const SEARCH = global.SRB_SEARCH;
  const UI = global.SRB_UI;
  const LOADER = global.SRB_LOADER;
  const GEO = global.SRB_GEO;
  const MAP = global.SRB_MAP;
  const I18N = global.SRB_I18N;

  const state = {
    dataset: null,
    searchIndex: [],
    serviceIndex: [],
    dataSource: "",
    activeView: "search", // "map" | "search" | "results" | "news"
    tripMode: "oneway",   // "oneway" | "roundtrip"
    seatFilter: "2",      // Default to 2nd class (二等座) per V0.1 spec
    selected: {
      from: CFG.defaults.fromId,
      to: CFG.defaults.toId,
      map: null
    },
    openCards: new Set(),
    lastUserPos: null,
    mapInitialized: false,
    timers: { live: null }
  };

  const els = {};

  function cacheDom() {
    [
      "viewMap", "viewSearch", "viewResults", "viewNews",
      "navMap", "navSearch", "navNews",
      "tripOneway", "tripRound",
      "fromInput", "fromSug", "toInput", "toSug", "btnSwap",
      "queryDate", "returnDateWrap", "returnDate", "queryDateDisplay",
      "seat1Btn", "seat2Btn", "btnSearchSubmit",
      "btnBackToSearch", "resultsRouteTitle", "btnSettingsResults",
      "holidayBanner", "summaryBar", "results",
      "btnMapNearest", "mapSearchInput", "mapSearchSug",
      "btnMapLocate", "btnMapLayers", "btnZoomIn", "btnZoomOut",
      "layerDrawer", "btnCloseLayers", "osmStatus", "mapNotice",
      "layerBaseSelect", "chkToggleRail", "chkToggleMinor", "chkToggleUser", "chkOpenRailway",
      "btnReloadOsm", "btnResetMap", "mapToast",
      "btnSettingsSearch", "btnSettingsMap", "settingsDrawer", "btnCloseSettings", "modalBackdrop",
      "chkShowDone", "chkShowInactive",
      "zhPackInput", "btnClearZhPack", "zhPackStatus",
      "coordImportInput", "coordImportStatus",
      "diagList",
      "loaderFallback", "manualFileInput", "fallbackError"
    ].forEach((id) => {
      els[id] = document.getElementById(id);
    });
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function formatDateCN(iso) {
    if (!iso || !iso.includes("-")) return iso || "";
    const [y, m, d] = iso.split("-");
    return `${y}年${Number(m)}月${Number(d)}日`;
  }

  function getLiveClockRef() {
    const now = new Date();
    return {
      date: U.fmtDateISO(now),
      min: now.getHours() * 60 + now.getMinutes(),
      hhmm: `${pad2(now.getHours())}:${pad2(now.getMinutes())}`
    };
  }

  function initDefaultDateAndSeat() {
    const today = U.fmtDateISO(new Date());
    const tomorrow = U.nextDayISO(today);
    els.queryDate.value = today;
    els.returnDate.value = tomorrow;
    updateDateDisplay();
    state.seatFilter = "2";
    els.seat1Btn.classList.remove("active");
    els.seat2Btn.classList.add("active");
  }

  function startLiveRefresh() {
    if (state.timers.live) clearInterval(state.timers.live);
    state.timers.live = setInterval(() => {
      if (state.activeView === "results") {
        renderSearchResults();
      }
    }, 30000);
  }

  function showToast(msg, ms) {
    if (!els.mapToast) return;
    els.mapToast.textContent = msg;
    els.mapToast.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => els.mapToast.classList.remove("show"), ms || 3200);
  }

  function updateDateDisplay() {
    els.queryDateDisplay.textContent = formatDateCN(els.queryDate.value || U.fmtDateISO(new Date()));
  }

  function closeDrawers() {
    els.settingsDrawer.classList.remove("open");
    els.layerDrawer.classList.remove("open");
    els.modalBackdrop.classList.remove("show");
  }

  function openDrawer(drawerEl) {
    closeDrawers();
    drawerEl.classList.add("open");
    els.modalBackdrop.classList.add("show");
  }

  function ensureMapReady() {
    if (state.mapInitialized || !state.dataset) return;
    state.mapInitialized = true;
    MAP.init("osmMap", state.dataset, {
      onStationAction: handleStationAction,
      onOsmStatus: (msg) => {
        if (els.osmStatus) els.osmStatus.textContent = msg;
        showToast(msg, 2800);
      }
    });
  }

  function switchView(view) {
    state.activeView = view;
    const isMap = view === "map";
    const isSearch = view === "search";
    const isResults = view === "results";
    const isNews = view === "news";

    els.viewMap.classList.toggle("active", isMap);
    els.viewSearch.classList.toggle("active", isSearch);
    els.viewResults.classList.toggle("active", isResults);
    els.viewNews.classList.toggle("active", isNews);

    els.navMap.classList.toggle("active", isMap);
    // Keep center timetable pill active for both Search and Results views
    els.navSearch.classList.toggle("active", isSearch || isResults);
    els.navNews.classList.toggle("active", isNews);

    if (isMap) {
      ensureMapReady();
      setTimeout(() => MAP.invalidateSize(), 60);
    }
  }

  function matchesSeatFilter(svc) {
    if (state.seatFilter === "all") return true;
    return String(svc.classes || "").includes(state.seatFilter);
  }

  function runLeg(fromId, toId, dateISO, ref) {
    const raw = SEARCH.searchDirect(state.serviceIndex, state.dataset, {
      fromId,
      toId,
      dateISO,
      minDepMin: 0,
      showDone: els.chkShowDone.checked,
      showInactive: els.chkShowInactive.checked
    }, ref);
    return raw.filter((h) => matchesSeatFilter(h.svc));
  }

  function renderSearchResults() {
    if (!state.dataset) return false;
    const fromId = SEARCH.resolveStationId(state.searchIndex, state.dataset.stationMap, els.fromInput.value, state.selected.from);
    const toId = SEARCH.resolveStationId(state.searchIndex, state.dataset.stationMap, els.toInput.value, state.selected.to);
    if (!fromId || !toId) {
      els.resultsRouteTitle.textContent = "查询结果";
      els.results.innerHTML = `<div class="empty-card">请输入有效的出发站与到达站（支持原名或 ASCII 拼音）。</div>`;
      return false;
    }

    state.selected.from = fromId;
    state.selected.to = toId;
    const fromLabel = UI.labelStation(state.dataset.stationMap, fromId);
    const toLabel = UI.labelStation(state.dataset.stationMap, toId);
    els.fromInput.value = fromLabel;
    els.toInput.value = toLabel;
    els.resultsRouteTitle.textContent = `${fromLabel} → ${toLabel}`;

    const dateISO = els.queryDate.value || U.fmtDateISO(new Date());
    const ref = getLiveClockRef();
    const notes = CAL.buildHolidayNotes(dateISO, state.dataset.holidaySet);
    if (notes.length) {
      els.holidayBanner.classList.remove("hidden");
      els.holidayBanner.textContent = `日期提示：${notes.join(" · ")}`;
    } else {
      els.holidayBanner.classList.add("hidden");
    }

    const outHits = runLeg(fromId, toId, dateISO, ref);
    const activeCnt = outHits.filter((h) => h.cal.runs && h.status.state === "active").length;
    const seatLabel = state.seatFilter === "all" ? "全部席别" : `${state.seatFilter}等座`;

    let html = "";
    if (state.tripMode === "roundtrip") {
      const retISO = els.returnDate.value || dateISO;
      const retHits = runLeg(toId, fromId, retISO, ref);
      els.summaryBar.innerHTML =
        `<span>去程 <strong>${outHits.length}</strong> 班 · 返程 <strong>${retHits.length}</strong> 班（${seatLabel}）</span>` +
        `<span>当前 ${U.escapeHtml(ref.hhmm)}</span>`;

      html += `<div class="section-label">去程 · ${U.escapeHtml(dateISO)}</div>`;
      html += outHits.length
        ? outHits.map((h) => UI.renderCard(h, state.dataset.stationMap, state.openCards, "direct", CFG.ticketUrl)).join("")
        : `<div class="empty-card">去程暂无匹配车次。</div>`;

      html += `<div class="section-label">返程 · ${U.escapeHtml(retISO)}</div>`;
      html += retHits.length
        ? retHits.map((h) => UI.renderCard(h, state.dataset.stationMap, state.openCards, "direct", CFG.ticketUrl)).join("")
        : `<div class="empty-card">返程暂无匹配车次。</div>`;
    } else {
      els.summaryBar.innerHTML =
        `<span>匹配 <strong>${outHits.length}</strong> 班 · 进行中 <strong class="red-num">${activeCnt}</strong>（${seatLabel}）</span>` +
        `<span>当前 ${U.escapeHtml(ref.date)} ${U.escapeHtml(ref.hhmm)}</span>`;
      html = outHits.length
        ? outHits.map((h) => UI.renderCard(h, state.dataset.stationMap, state.openCards, "direct", CFG.ticketUrl)).join("")
        : `<div class="empty-card">当前筛选条件下暂无匹配车次，可在右上角设置(⚙️)中勾选“显示非运行日 / 停运”。</div>`;
    }

    els.summaryBar.classList.remove("hidden");
    els.results.innerHTML = html;
    return true;
  }

  function submitSearchAndNavigate() {
    renderSearchResults();
    switchView("results");
  }

  function handleStationAction(action, sid) {
    if (!state.dataset || !sid || !state.dataset.stationMap.has(sid)) return;
    const label = UI.labelStation(state.dataset.stationMap, sid);
    if (action === "from") {
      state.selected.from = sid;
      els.fromInput.value = label;
      switchView("search");
    } else if (action === "to") {
      state.selected.to = sid;
      els.toInput.value = label;
      switchView("search");
    } else if (action === "station") {
      state.selected.from = sid;
      els.fromInput.value = label;
      submitSearchAndNavigate();
    }
  }

  function findNearestStationFromPool(lat, lng) {
    const livePool = MAP.getActiveStations();
    if (livePool && livePool.length) {
      let best = null;
      let bestDist = Infinity;
      for (const s of livePool) {
        const d = GEO.haversineKm(lat, lng, s.lat, s.lon);
        if (d < bestDist) {
          bestDist = d;
          best = s;
        }
      }
      return best ? { station: best, distKm: bestDist } : null;
    }
    const list = GEO.findNearestStations(lat, lng, state.dataset, 1);
    if (!list.length) return null;
    const top = list[0];
    return { station: Object.assign({}, top, { lon: top.lng }), distKm: top.distKm };
  }

  async function locateMeOnly() {
    showToast("正在获取当前位置…", 4000);
    try {
      const pos = await GEO.requestCurrentPosition();
      state.lastUserPos = pos;
      MAP.setUserLocation(pos.lat, pos.lng, pos.accuracy || 0, null, true);
      showToast(`已定位（精度约 ${Math.round(pos.accuracy || 0)} m）`, 3500);
    } catch (err) {
      showToast(err.message, 4500);
    }
  }

  async function locateNearestStation() {
    showToast("正在定位最近车站…", 4000);
    try {
      const pos = state.lastUserPos || await GEO.requestCurrentPosition();
      state.lastUserPos = pos;
      const found = findNearestStationFromPool(pos.lat, pos.lng);
      if (!found) {
        showToast("暂无可用车站坐标。", 3500);
        return;
      }
      const { station, distKm } = found;
      MAP.setUserLocation(pos.lat, pos.lng, pos.accuracy || 0, station, true);
      showToast(`最近车站：${station.name}（约 ${GEO.formatDistance(distKm)}）`, 5000);
    } catch (err) {
      showToast(err.message, 4500);
    }
  }

  function updateZhPackStatus() {
    const st = I18N.getStats();
    els.zhPackStatus.textContent = st.count > 0
      ? `已加载汉化包：${st.name}（${st.count} 站）`
      : "未加载汉化包（当前保持官方 sr-Latn 原名）。";
  }

  function attachAutocomplete(inputEl, sugEl, key, onPick) {
    const hostField = inputEl.closest(".glass-field, .map-search-wrap");
    let activeIdx = -1;

    const close = () => {
      sugEl.classList.remove("show");
      if (hostField) hostField.classList.remove("sug-open");
      activeIdx = -1;
    };

    const show = () => {
      if (!state.dataset) return;
      const matches = SEARCH.matchStations(state.searchIndex, inputEl.value, 10);
      if (!matches.length) {
        close();
        return;
      }
      sugEl.innerHTML = matches.map((s) =>
        `<div class="sug-item" role="option" data-id="${U.escapeHtml(s.id)}">${U.escapeHtml(UI.labelStation(state.dataset.stationMap, s.id))}</div>`
      ).join("");
      activeIdx = -1;
      sugEl.classList.add("show");
      if (hostField) hostField.classList.add("sug-open");
    };

    const selectItem = (item) => {
      if (!item) return;
      const sid = item.dataset.id;
      if (!state.dataset.stationMap.has(sid)) return;
      state.selected[key] = sid;
      inputEl.value = UI.labelStation(state.dataset.stationMap, sid);
      close();
      if (typeof onPick === "function") onPick(sid);
    };

    const debounced = U.debounce(show, 50);
    inputEl.addEventListener("input", () => {
      state.selected[key] = null;
      debounced();
    });
    inputEl.addEventListener("focus", () => {
      inputEl.select();
      show();
    });
    inputEl.addEventListener("keydown", (e) => {
      const items = sugEl.querySelectorAll(".sug-item");
      if (!items.length || !sugEl.classList.contains("show")) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        activeIdx = (activeIdx + 1) % items.length;
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        activeIdx = (activeIdx - 1 + items.length) % items.length;
      } else if (e.key === "Enter" && activeIdx >= 0) {
        e.preventDefault();
        selectItem(items[activeIdx]);
        return;
      } else if (e.key === "Escape") {
        close();
        return;
      } else {
        return;
      }
      items.forEach((it, idx) => it.classList.toggle("active", idx === activeIdx));
      items[activeIdx].scrollIntoView({ block: "nearest" });
    });
    sugEl.addEventListener("mousedown", (e) => {
      const item = e.target.closest(".sug-item");
      if (item) {
        e.preventDefault();
        selectItem(item);
      }
    });
    inputEl.addEventListener("blur", () => {
      setTimeout(close, 120);
    });
  }

  function bindEvents() {
    els.navMap.addEventListener("click", () => switchView("map"));
    els.navSearch.addEventListener("click", () => switchView("search"));
    els.navNews.addEventListener("click", () => switchView("news"));

    els.tripOneway.addEventListener("click", () => {
      state.tripMode = "oneway";
      els.tripOneway.classList.add("active");
      els.tripRound.classList.remove("active");
      els.returnDateWrap.classList.add("hidden");
    });
    els.tripRound.addEventListener("click", () => {
      state.tripMode = "roundtrip";
      els.tripRound.classList.add("active");
      els.tripOneway.classList.remove("active");
      els.returnDateWrap.classList.remove("hidden");
    });

    const setSeat = (val) => {
      state.seatFilter = state.seatFilter === val ? "all" : val;
      els.seat1Btn.classList.toggle("active", state.seatFilter === "1");
      els.seat2Btn.classList.toggle("active", state.seatFilter === "2");
      if (state.activeView === "results") renderSearchResults();
    };
    els.seat1Btn.addEventListener("click", () => setSeat("1"));
    els.seat2Btn.addEventListener("click", () => setSeat("2"));

    els.btnSwap.addEventListener("click", () => {
      const tmp = state.selected.from;
      state.selected.from = state.selected.to;
      state.selected.to = tmp;
      const tmpVal = els.fromInput.value;
      els.fromInput.value = els.toInput.value;
      els.toInput.value = tmpVal;
    });
    els.queryDate.addEventListener("change", updateDateDisplay);
    els.btnSearchSubmit.addEventListener("click", submitSearchAndNavigate);
    els.btnBackToSearch.addEventListener("click", () => switchView("search"));

    els.results.addEventListener("click", (e) => {
      const head = e.target.closest(".card-head");
      if (!head) return;
      const card = head.closest(".train-card");
      if (!card) return;
      const key = card.dataset.key;
      const isOpen = card.classList.toggle("open");
      if (isOpen) state.openCards.add(key);
      else state.openCards.delete(key);
      const ind = head.querySelector(".expand-ind");
      if (ind) ind.textContent = isOpen ? "收起 ▲" : `停站 ${card.dataset.stops}站 ▼`;
    });

    els.btnMapNearest.addEventListener("click", locateNearestStation);
    els.btnMapLocate.addEventListener("click", locateMeOnly);
    els.btnMapLayers.addEventListener("click", () => openDrawer(els.layerDrawer));
    els.btnCloseLayers.addEventListener("click", closeDrawers);
    els.btnZoomIn.addEventListener("click", () => MAP.zoomIn());
    els.btnZoomOut.addEventListener("click", () => MAP.zoomOut());

    els.layerBaseSelect.addEventListener("change", () => MAP.setBaseLayer(els.layerBaseSelect.value));
    els.chkToggleRail.addEventListener("change", () => MAP.setOptions({ showRail: els.chkToggleRail.checked }));
    els.chkToggleMinor.addEventListener("change", () => MAP.setOptions({ showMinorLowZoom: els.chkToggleMinor.checked }));
    els.chkToggleUser.addEventListener("change", () => MAP.setOptions({ showUser: els.chkToggleUser.checked }));
    els.chkOpenRailway.addEventListener("change", () => MAP.toggleOpenRailwayOverlay(els.chkOpenRailway.checked));
    els.btnReloadOsm.addEventListener("click", () => MAP.loadOSM(true));
    els.btnResetMap.addEventListener("click", () => MAP.resetView());

    els.btnSettingsSearch.addEventListener("click", () => openDrawer(els.settingsDrawer));
    els.btnSettingsResults.addEventListener("click", () => openDrawer(els.settingsDrawer));
    els.btnSettingsMap.addEventListener("click", () => openDrawer(els.settingsDrawer));
    els.btnCloseSettings.addEventListener("click", closeDrawers);
    els.modalBackdrop.addEventListener("click", closeDrawers);

    els.chkShowDone.addEventListener("change", () => {
      if (state.activeView === "results") renderSearchResults();
    });
    els.chkShowInactive.addEventListener("change", () => {
      if (state.activeView === "results") renderSearchResults();
    });

    els.zhPackInput.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const res = await I18N.importPackFile(file);
        updateZhPackStatus();
        els.fromInput.value = UI.labelStation(state.dataset.stationMap, state.selected.from);
        els.toInput.value = UI.labelStation(state.dataset.stationMap, state.selected.to);
        UI.renderDiagnostics(els.diagList, state.dataset, state.dataSource);
        if (state.activeView === "results") renderSearchResults();
        showToast(`已载入汉化包：${res.count} 站`, 3000);
      } catch (err) {
        els.zhPackStatus.textContent = `导入失败：${err.message}`;
      } finally {
        e.target.value = "";
      }
    });
    els.btnClearZhPack.addEventListener("click", () => {
      I18N.clearPack();
      updateZhPackStatus();
      els.fromInput.value = UI.labelStation(state.dataset.stationMap, state.selected.from);
      els.toInput.value = UI.labelStation(state.dataset.stationMap, state.selected.to);
      UI.renderDiagnostics(els.diagList, state.dataset, state.dataSource);
      if (state.activeView === "results") renderSearchResults();
    });

    els.coordImportInput.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file || !state.dataset) return;
      try {
        const res = await LOADER.parseCoordsFile(file, state.dataset.stationMap);
        Object.assign(state.dataset.coords, res.merged);
        els.coordImportStatus.textContent = `已导入 ${res.matched} 个站点坐标（跳过 ${res.skipped} 条）。`;
        MAP.updateDataset(state.dataset);
      } catch (err) {
        els.coordImportStatus.textContent = `导入失败：${err.message}`;
      } finally {
        e.target.value = "";
      }
    });

    els.manualFileInput.addEventListener("change", async (e) => {
      try {
        const ds = await LOADER.loadFromFiles(e.target.files);
        onDatasetReady(ds, "manual");
      } catch (err) {
        els.fallbackError.textContent = err.message;
      }
    });

    window.addEventListener("resize", () => MAP.invalidateSize());

    attachAutocomplete(els.fromInput, els.fromSug, "from");
    attachAutocomplete(els.toInput, els.toSug, "to");
    attachAutocomplete(els.mapSearchInput, els.mapSearchSug, "map", (sid) => {
      ensureMapReady();
      if (!MAP.focusStation(sid)) {
        showToast("当前地图中暂未找到该站点坐标。", 3000);
      }
    });
  }

  function onDatasetReady(dataset, source) {
    state.dataset = dataset;
    state.searchIndex = SEARCH.buildSearchIndex(dataset.stationList);
    state.serviceIndex = SEARCH.buildServiceIndex(dataset.services);
    state.dataSource = source;
    els.loaderFallback.classList.add("hidden");

    els.fromInput.value = UI.labelStation(dataset.stationMap, state.selected.from);
    els.toInput.value = UI.labelStation(dataset.stationMap, state.selected.to);
    updateZhPackStatus();
    UI.renderDiagnostics(els.diagList, dataset, source);
    startLiveRefresh();
  }

  async function init() {
    cacheDom();
    initDefaultDateAndSeat();
    bindEvents();
    try {
      const { dataset, source } = await LOADER.loadAuto();
      onDatasetReady(dataset, source);
    } catch (err) {
      els.loaderFallback.classList.remove("hidden");
      els.fallbackError.textContent = `自动加载失败：${err.message}`;
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})(window);
