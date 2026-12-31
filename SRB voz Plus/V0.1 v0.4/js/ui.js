(function (global) {
  "use strict";
  const U = global.SRB_UTILS;
  const esc = U.escapeHtml;

  function labelStation(stationMap, sid) {
    const raw = stationMap.get(sid)?.name || sid;
    if (global.SRB_I18N && typeof global.SRB_I18N.getStationLabel === "function") {
      return global.SRB_I18N.getStationLabel(sid, raw);
    }
    return raw;
  }

  function renderCard(hit, stationMap, openCards, modeLabel, ticketUrl) {
    const { svc, fi, ti, cal, status } = hit;
    const stops = svc.stops;
    const fStop = stops[fi];
    const tStop = stops[ti];
    const fName = labelStation(stationMap, fStop.id);
    const tName = labelStation(stationMap, tStop.id);
    const durMin = tStop.arr_min - fStop.dep_min;
    const cardKey = `${svc.code}-${fi}-${ti}`;
    const isOpen = openCards.has(cardKey);

    // Highlight departed stops in RED strictly when the train is active (not reached terminus)
    const isActiveHighlight = cal.runs && status.state === "active";

    const tags = [];
    if (svc.classes) tags.push(`<span class="tag">${esc(svc.classes)}等座</span>`);
    if (svc.reservation) tags.push(`<span class="tag">需订座</span>`);
    if (!cal.runs) {
      tags.push(`<span class="tag tag-muted">${esc(cal.reason)}</span>`);
    } else if (status.state === "active") {
      tags.push(`<span class="tag tag-red">进行中</span>`);
    } else if (status.state === "done") {
      tags.push(`<span class="tag tag-muted">已终到</span>`);
    } else {
      tags.push(`<span class="tag tag-green">待发</span>`);
    }

    const statusClass = !cal.runs
      ? "status-done"
      : status.state === "active"
        ? "status-active"
        : status.state === "done"
          ? "status-done"
          : "status-upcoming";
    const statusText = !cal.runs ? `非运行日：${cal.reason}` : status.label;

    const stopRows = stops.map((st, idx) => {
      const sName = labelStation(stationMap, st.id);
      const isQueryStop = idx === fi || idx === ti;
      const isDeparted = isActiveHighlight && idx <= status.departedIdx;
      const isCurrentLeg = isActiveHighlight && idx === status.departedIdx;
      const isAtSt = isActiveHighlight && status.atStationIdx === idx;
      const rowCls = [
        isDeparted ? "stop-departed" : "",
        isQueryStop ? "stop-query" : "",
        isCurrentLeg ? "stop-current-leg" : ""
      ].filter(Boolean).join(" ");

      let badge = "";
      if (isDeparted) badge = "已离站";
      else if (isAtSt) badge = "停靠中";
      else if (idx === fi) badge = modeLabel === "station" ? "本站" : "出发";
      else if (idx === ti && modeLabel !== "station") badge = "到达";

      return `
        <tr class="${rowCls}">
          <td class="tcol">${esc(U.formatArrDep(st.arr, st.dep, st.day || 0))}</td>
          <td>${esc(sName)}${isQueryStop ? " ★" : ""}</td>
          <td class="scol">${esc(badge)}</td>
        </tr>
      `;
    }).join("");

    const cardCls = [
      "train-card",
      isOpen ? "open" : "",
      !cal.runs ? "inactive-train" : status.state === "active" ? "active-train" : status.state === "done" ? "done-train" : ""
    ].filter(Boolean).join(" ");

    const buyLink = ticketUrl || (global.SRB_CONFIG && global.SRB_CONFIG.ticketUrl) || "https://webapi1.srbvoz.rs/ekarta/";

    return `
      <article class="${cardCls}" data-key="${esc(cardKey)}" data-stops="${stops.length}">
        <div class="card-head">
          <div class="card-main">
            <div class="train-title">
              <span class="train-no">${esc(svc.type)} ${esc(svc.code)}</span>
              ${tags.join("")}
            </div>
            <div class="times-line">
              <span class="time-big">${esc(fStop.dep)}${fStop.day > 0 ? "<sup class=\"day-sup\">+1</sup>" : ""}</span>
              <span class="time-arrow">→</span>
              <span class="time-big">${esc(tStop.arr)}${tStop.day > 0 ? "<sup class=\"day-sup\">+1</sup>" : ""}</span>
              <span class="dur-inline">${U.fmtDur(durMin)}</span>
            </div>
            <div class="route-line">${esc(fName)} → ${esc(tName)}</div>
            <div class="status-line ${statusClass}">${esc(statusText)}</div>
          </div>
          <div class="card-side">
            <a class="buy-btn" href="${esc(buyLink)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">官网查价购票 ↗</a>
            <div class="expand-ind">${isOpen ? "收起 ▲" : `停站 ${stops.length}站 ▼`}</div>
          </div>
        </div>
        <div class="stops-body">
          <div class="stops-note">
            <span>${isActiveHighlight ? "红底红字表示该站已离站（列车尚未到达终点站）" : "到/发时间不同时以 到达 / 发车 显示"}</span>
            <span>来源: ${esc((svc.sources || []).join(", "))}</span>
          </div>
          <table class="stops-tbl">
            <thead>
              <tr>
                <th>到达 / 发车</th>
                <th>站点</th>
                <th class="scol-h">状态</th>
              </tr>
            </thead>
            <tbody>${stopRows}</tbody>
          </table>
        </div>
      </article>
    `;
  }

  function renderDiagnostics(listEl, dataset, dataSource) {
    const meta = dataset.meta || {};
    const pack = global.SRB_I18N ? global.SRB_I18N.getStats() : { count: 0, name: "" };
    const cfg = global.SRB_CONFIG || {};
    const items = [
      `版本：SRB Воз Plus 中文版 ${cfg.version || "V0.1"}（内部版本 ${cfg.internalVersion || "v0.4"}）`,
      `数据加载：${dataSource === "script_js" ? "data/*.js 直载（支持双击 file:// 打开）" : dataSource === "fetch_json" ? "HTTP JSON" : "手动导入"}`,
      `官方数据：${dataset.stationList.length} 站（原始 sr-Latn 未修改） · ${dataset.services.length} 班车次`,
      `可选汉化包：${pack.count > 0 ? `${pack.name}（已覆盖 ${pack.count} 站）` : "未加载（当前显示原始站点名）"}`,
      `官网购票入口：${cfg.ticketUrl || "https://webapi1.srbvoz.rs/ekarta/"}`
    ];
    listEl.innerHTML = items.map((x) => `<li>${esc(x)}</li>`).join("");
  }

  global.SRB_UI = {
    labelStation,
    renderCard,
    renderDiagnostics
  };
})(window);
