(function (global) {
  "use strict";
  const U = global.SRB_UTILS;
  const CAL = global.SRB_CALENDAR;
  const ST = global.SRB_STATUS;

  function buildSearchIndex(stationList) {
    return stationList.map((s) => ({
      id: s.id,
      name: s.name,
      keys: [U.normText(s.name), U.normText(s.ascii), ...s.aliases.map(U.normText)].filter(Boolean)
    }));
  }

  function matchStations(searchIndex, rawQuery, limit) {
    const q = U.normText(rawQuery);
    const cap = limit || 20;
    if (!q) return searchIndex.slice(0, Math.min(12, cap));

    const starts = [];
    const contains = [];
    for (const item of searchIndex) {
      if (item.keys.some((k) => k.startsWith(q))) starts.push(item);
      else if (item.keys.some((k) => k.includes(q))) contains.push(item);
    }
    return starts.concat(contains).slice(0, cap);
  }

  function resolveStationId(searchIndex, stationMap, value, datasetId) {
    if (datasetId && stationMap.has(datasetId)) return datasetId;
    const q = U.normText(value);
    if (!q) return null;
    const exact = searchIndex.find((s) => s.keys.some((k) => k === q) || s.id === q);
    if (exact) return exact.id;
    const prefix = searchIndex.find((s) => s.keys.some((k) => k.startsWith(q)));
    return prefix ? prefix.id : null;
  }

  // Precompute stop position map per service for O(1) lookup across repeated queries
  function buildServiceIndex(services) {
    return services.map((svc) => {
      const posMap = new Map();
      const stops = svc.stops || [];
      for (let i = 0; i < stops.length; i++) {
        if (!posMap.has(stops[i].id)) {
          posMap.set(stops[i].id, i);
        }
      }
      return { svc, posMap };
    });
  }

  function searchDirect(serviceIndex, dataset, params, ref) {
    const { fromId, toId, dateISO, minDepMin, showDone, showInactive } = params;
    const hits = [];

    for (const entry of serviceIndex) {
      const fi = entry.posMap.get(fromId);
      const ti = entry.posMap.get(toId);
      if (fi === undefined || ti === undefined || fi >= ti) continue;
      const svc = entry.svc;
      if (svc.stops[fi].dep_min < minDepMin) continue;

      const cal = CAL.evaluateServiceCalendar(svc, dateISO, dataset.holidaySet);
      const status = ST.computeTrainStatus(svc, dateISO, ref, dataset.stationMap);
      if (!cal.runs && !showInactive) continue;
      if (cal.runs && status.state === "done" && !showDone) continue;

      hits.push({ svc, fi, ti, cal, status });
    }

    hits.sort((a, b) => a.svc.stops[a.fi].dep_min - b.svc.stops[b.fi].dep_min);
    return hits;
  }

  function searchStation(serviceIndex, dataset, params, ref) {
    const { stationId, dateISO, minDepMin, showDone, showInactive } = params;
    const hits = [];

    for (const entry of serviceIndex) {
      const idx = entry.posMap.get(stationId);
      if (idx === undefined) continue;
      const svc = entry.svc;
      if (svc.stops[idx].dep_min < minDepMin) continue;

      const cal = CAL.evaluateServiceCalendar(svc, dateISO, dataset.holidaySet);
      const status = ST.computeTrainStatus(svc, dateISO, ref, dataset.stationMap);
      if (!cal.runs && !showInactive) continue;
      if (cal.runs && status.state === "done" && !showDone) continue;

      hits.push({ svc, fi: idx, ti: svc.stops.length - 1, cal, status });
    }

    hits.sort((a, b) => a.svc.stops[a.fi].dep_min - b.svc.stops[b.fi].dep_min);
    return hits;
  }

  global.SRB_SEARCH = {
    buildSearchIndex,
    matchStations,
    resolveStationId,
    buildServiceIndex,
    searchDirect,
    searchStation
  };
})(window);
