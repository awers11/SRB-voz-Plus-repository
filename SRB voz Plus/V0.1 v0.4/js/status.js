(function (global) {
  "use strict";
  const U = global.SRB_UTILS;

  function computeTrainStatus(svc, queryDateISO, ref, stationMap) {
    const stops = svc.stops || [];
    if (!stops.length) {
      return { state: "unknown", label: "无时刻数据", departedIdx: -1, atStationIdx: -1 };
    }

    const qDay = U.parseDateLocal(queryDateISO);
    const rDay = U.parseDateLocal(ref.date);
    const dayDiff = Math.round((rDay - qDay) / 86400000);
    const relMin = dayDiff * 1440 + ref.min;

    const firstDep = stops[0].dep_min;
    const lastArr = stops[stops.length - 1].arr_min;

    if (relMin < firstDep) {
      const wait = firstDep - relMin;
      const waitStr = wait <= 180 ? `（约 ${U.fmtDur(wait)} 后发车）` : "";
      return { state: "upcoming", label: `待发车${waitStr}`, departedIdx: -1, atStationIdx: -1 };
    }

    if (relMin >= lastArr) {
      return { state: "done", label: "已到达终点站", departedIdx: stops.length - 1, atStationIdx: -1 };
    }

    // Active train: already departed origin, NOT yet reached final terminus
    let lastDepIdx = 0;
    for (let i = 0; i < stops.length; i++) {
      const st = stops[i];
      if (relMin >= st.dep_min) {
        lastDepIdx = i;
      } else if (relMin >= st.arr_min && relMin < st.dep_min) {
        const stName = stationMap.get(st.id)?.name || st.id;
        return {
          state: "active",
          label: `停靠中：${stName}（${st.arr} 到 / ${st.dep} 发）`,
          departedIdx: i - 1,
          atStationIdx: i
        };
      } else {
        break;
      }
    }

    const nextIdx = Math.min(lastDepIdx + 1, stops.length - 1);
    const fromName = stationMap.get(stops[lastDepIdx].id)?.name || stops[lastDepIdx].id;
    const toName = stationMap.get(stops[nextIdx].id)?.name || stops[nextIdx].id;
    return {
      state: "active",
      label: `运行中：${fromName} → ${toName}（已离站 ${lastDepIdx + 1}/${stops.length}）`,
      departedIdx: lastDepIdx,
      atStationIdx: -1
    };
  }

  global.SRB_STATUS = {
    computeTrainStatus
  };
})(window);
