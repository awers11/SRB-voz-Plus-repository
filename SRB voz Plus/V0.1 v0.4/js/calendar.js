(function (global) {
  "use strict";
  const U = global.SRB_UTILS;

  function evaluateServiceCalendar(svc, dateISO, holidaySet) {
    if (svc.suspended) {
      return { runs: false, reason: "官方临时停运 (*)" };
    }
    const dt = U.parseDateLocal(dateISO);
    const dow = dt.getDay(); // 0=Sun, 6=Sat
    const isHoliday = holidaySet.has(dateISO);
    const isPreHoliday = holidaySet.has(U.nextDayISO(dateISO));

    let runsTo = null;
    let runsFrom = null;
    for (const rule of (svc.cal_rules || [])) {
      if (rule === "no_sat_sun_holiday") {
        if (dow === 0 || dow === 6 || isHoliday) {
          return { runs: false, reason: "周六/周日/法定假日停开 (❶)" };
        }
      } else if (rule === "no_sun_holiday") {
        if (dow === 0 || isHoliday) {
          return { runs: false, reason: "周日/法定假日停开 (❶)" };
        }
      } else if (rule === "no_sat_preholiday") {
        if (dow === 6 || isPreHoliday) {
          return { runs: false, reason: "周六/假日前一日停开 (❷)" };
        }
      } else if (rule.startsWith("runs_period:")) {
        const [start, end] = rule.slice(12).split("..");
        if (dateISO < start || dateISO > end) {
          return { runs: false, reason: `仅季节运行 ${start} ~ ${end}` };
        }
      } else if (rule.startsWith("range:")) {
        const parts = rule.slice(6).split("|");
        const matched = parts.some((p) => {
          const [start, end] = p.split("..");
          return dateISO >= start && dateISO <= end;
        });
        if (!matched) {
          return { runs: false, reason: `不在运行日期段内 (${rule.slice(6)})` };
        }
      } else if (rule.startsWith("runs_to:")) {
        runsTo = rule.slice(8);
      } else if (rule.startsWith("runs_from:")) {
        runsFrom = rule.slice(10);
      }
    }

    if (runsTo && runsFrom && dateISO > runsTo && dateISO < runsFrom) {
      return { runs: false, reason: `停开时段（至 ${runsTo} 及自 ${runsFrom} 起运行）` };
    }
    return { runs: true, reason: "" };
  }

  function buildHolidayNotes(dateISO, holidaySet) {
    const notes = [];
    const dow = U.parseDateLocal(dateISO).getDay();
    if (holidaySet.has(dateISO)) {
      notes.push(`当日 (${dateISO}) 为塞尔维亚法定节假日，标注 ❶ 的车次停开。`);
    }
    if (holidaySet.has(U.nextDayISO(dateISO))) {
      notes.push("次日为法定节假日，标注 ❷ 的车次当日停开。");
    }
    if (dow === 0) notes.push("当日为周日，标注 ❶ 的车次停开。");
    if (dow === 6) notes.push("当日为周六，标注 ❷ 及部分 ❶ 车次停开。");
    return notes;
  }

  global.SRB_CALENDAR = {
    evaluateServiceCalendar,
    buildHolidayNotes
  };
})(window);
