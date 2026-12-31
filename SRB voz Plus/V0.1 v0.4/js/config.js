(function (global) {
  "use strict";
  global.SRB_CONFIG = {
    version: "V0.1",
    internalVersion: "v0.4",
    ticketUrl: "https://webapi1.srbvoz.rs/ekarta/",
    officialSiteUrl: "https://srbijavoz.rs/",
    dataPaths: {
      stations: "./data/stations.json",
      timetable: "./data/timetable.json",
      meta: "./data/meta.json",
      coords: "./data/coords.json"
    },
    map: {
      center: [44.0165, 20.4659],
      zoom: 7,
      minZoom: 5,
      maxZoom: 19,
      overpassCacheKey: "srb_rail_osm_v04",
      overpassCacheTtlMs: 12 * 60 * 60 * 1000,
      overpassEndpoints: [
        "https://overpass-api.de/api/interpreter",
        "https://overpass.kumi.systems/api/interpreter"
      ],
      tiles: {
        osm: {
          label: "OpenStreetMap 标准",
          url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
          attribution: "&copy; OpenStreetMap contributors",
          maxZoom: 19
        },
        arcgis: {
          label: "ArcGIS 浅灰底图",
          url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
          attribution: "Tiles &copy; Esri",
          maxZoom: 16
        },
        openrailway: {
          label: "OpenRailwayMap 铁路叠层",
          url: "https://tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png",
          attribution: "&copy; OpenRailwayMap",
          maxZoom: 19,
          opacity: 0.85
        }
      },
      railGlowColor: "#38bdf8",
      railCoreColor: "#0055ff",
      railNarrowGlowColor: "#60a5fa",
      railNarrowCoreColor: "#2563eb",
      tierStyles: {
        1: { label: "总站 / 终点站", radius: 10,  outerRadius: 14.5, fill: "#facc15", stroke: "#111827", ring: "#0055ff", weight: 2.6, zIndex: 720 },
        2: { label: "大型站点",      radius: 7.5, outerRadius: 11.2, fill: "#facc15", stroke: "#0f172a", ring: "#0284c7", weight: 2.2, zIndex: 690 },
        3: { label: "普通站点",      radius: 5.5, outerRadius: 0,    fill: "#fbbf24", stroke: "#0f172a", ring: "",        weight: 1.8, zIndex: 660 },
        4: { label: "小型站点",      radius: 3.8, outerRadius: 0,    fill: "#fef08a", stroke: "#475569", ring: "",        weight: 1.4, zIndex: 630 }
      }
    },
    defaults: {
      fromId: "beograd-centar",
      toId: "lapovo",
      stationId: "ruma",
      date: "2027-01-01",
      queryTime: "00:00",
      simTime: "14:30"
    },
    quickPresets: [
      { label: "Beograd ↔ Lapovo", from: "beograd-centar", to: "lapovo", date: "2027-01-01", time: "00:00", sim: "14:30" },
      { label: "Subotica → Szeged", from: "subotica", to: "szeged", date: "2027-02-01", time: "00:00", sim: "08:15" },
      { label: "Niš → Lapovo", from: "nis", to: "lapovo", date: "2027-02-01", time: "00:00", sim: "22:10" }
    ]
  };
})(window);
