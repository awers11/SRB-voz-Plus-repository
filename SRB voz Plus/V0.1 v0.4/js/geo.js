(function (global) {
  "use strict";

  const EARTH_RADIUS_KM = 6371.0088;

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function formatDistance(km) {
    if (!Number.isFinite(km)) return "-";
    if (km < 1) return `${Math.round(km * 1000)} m`;
    return `${km.toFixed(km < 10 ? 2 : 1)} km`;
  }

  /**
   * Find nearest stations among those that have valid [lat, lng] coordinates.
   * Breaks ties in favor of higher-priority stations (smaller tier number).
   */
  function findNearestStations(lat, lng, dataset, limit = 5) {
    const coords = dataset.coords || {};
    const tiers = dataset.tiers || {};
    const results = [];

    for (const [sid, c] of Object.entries(coords)) {
      if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
      const st = dataset.stationMap.get(sid);
      if (!st) continue;
      const tInfo = tiers[sid] || { tier: 4, services: 0, corridors: 0 };
      const distKm = haversineKm(lat, lng, c.lat, c.lng);
      results.push({
        id: sid,
        name: st.name,
        lat: c.lat,
        lng: c.lng,
        precision: c.precision || "imported",
        tier: tInfo.tier || 4,
        services: tInfo.services || 0,
        distKm
      });
    }

    results.sort((a, b) => {
      const diff = a.distKm - b.distKm;
      if (Math.abs(diff) > 0.05) return diff;
      return a.tier - b.tier;
    });

    return results.slice(0, limit);
  }

  function requestCurrentPosition(options) {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("当前浏览器不支持地理定位（Geolocation API）。"));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy || 0,
            source: "gps"
          });
        },
        (err) => {
          const map = {
            1: "定位权限被拒绝，请允许浏览器访问位置或开启“点击地图选点”。",
            2: "无法获取位置信息（GPS/网络定位不可用）。",
            3: "获取当前位置超时，请重试或手动点击地图。"
          };
          reject(new Error(map[err.code] || err.message || "定位失败"));
        },
        Object.assign({ enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }, options || {})
      );
    });
  }

  global.SRB_GEO = {
    haversineKm,
    formatDistance,
    findNearestStations,
    requestCurrentPosition
  };
})(window);
