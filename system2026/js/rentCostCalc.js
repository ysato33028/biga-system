// ./js/rentCostCalc.js（地代家賃：PL月別 + Excel10年区分（平均月次）+ 構成比 + カニバリ新店反映）
(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";

  const OPENING_INPUT_ID = "plannedOpeningDate";
  const RENT_START_ID = "rent-start-date";
  const RENT_YEN_ID = "rent-yen";
  const TAX_TYPE_ID = "landlord-tax-type";

  const TARGET_HEADER_TEXT = "うち地代家賃";

  const TAX_COEF = {
    "課税": 1.0,
    "免税": 1.1,
    "非課税(地代)": 1.0,
  };

  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function fmtInt(x) {
    const fn = window.salesCalc?.fmtInt;
    if (typeof fn === "function") return fn(x);
    return Math.round(Number(x || 0)).toLocaleString();
  }

  function fmtPct1(p) {
    const fn = window.salesCalc?.fmtPct1;
    if (typeof fn === "function") return fn(p);
    return `${Number(p || 0).toFixed(1)}%`;
  }

  function ratioPct(num, den) {
    const fn = window.salesCalc?.ratioPct;
    if (typeof fn === "function") return fn(num, den);
    const a = Number(num), b = Number(den);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return 0;
    return (a / b) * 100;
  }

  function formatNumberWithCommas(n, digits = 0) {
    if (!Number.isFinite(n)) return "";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(n);
  }

  function parseYmd(str) {
    const s = String(str || "").trim();
    // yyyy/mm/dd or yyyy-mm-dd or yyyy/mm
    const m = s.match(/^(\d{4})[\/\-](\d{1,2})(?:[\/\-](\d{1,2}))?$/);
    if (!m) return null;

    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3] ?? 1); // 日なしは1日扱い

    if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return new Date(y, mo - 1, d);
  }

  function lastDayOfMonth(year, month1to12) {
    return new Date(year, month1to12, 0);
  }

  function daysInclusive(fromDate, toDate) {
    const f = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate(), 12);
    const t = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate(), 12);
    return Math.floor((t - f) / MS_PER_DAY) + 1;
  }

  function monthStart(dateObj) {
    return new Date(dateObj.getFullYear(), dateObj.getMonth(), 1);
  }

  function addMonths(dateObj, n) {
    return new Date(dateObj.getFullYear(), dateObj.getMonth() + n, 1);
  }

  function nextYM(y, m) {
    let yy = y, mm = m + 1;
    if (mm > 12) { mm = 1; yy += 1; }
    return { year: yy, month: mm };
  }

  function fiscalYearOf(y, m) {
    // 3-12: y年度, 1-2: (y-1)年度
    return (m >= 3) ? y : (y - 1);
  }

  function findColumnIndexByHeaderText(tableEl, headerText) {
    if (!tableEl) return -1;
    const ths = tableEl.querySelectorAll("thead th");
    for (let i = 0; i < ths.length; i++) {
      const t = (ths[i].textContent || "").trim();
      if (t === headerText) return i;
    }
    return -1;
  }

  function ensureCellCount(tr, count) {
    while (tr.children.length < count) {
      const td = document.createElement("td");
      td.textContent = "";
      tr.appendChild(td);
    }
  }

  function parseOpeningDateFallbackFromPL(plBody) {
    const firstRow = plBody.querySelector("tr");
    if (!firstRow) return null;
    const yyyymm = (firstRow.children[0]?.textContent || "").trim();
    const m = yyyymm.match(/^(\d{4})年(\d{1,2})月/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    if (!y || mo < 1 || mo > 12) return null;
    return new Date(y, mo - 1, 1);
  }

  function getOpeningDate(plBody) {
    const openingInput = document.getElementById(OPENING_INPUT_ID);
    const raw = openingInput ? String(openingInput.value || "").trim() : "";

    // ① salesCalcのパーサ優先
    const parseOpenInput = window.salesCalc?.parseOpenInput;
    if (typeof parseOpenInput === "function" && raw) {
      try {
        const o = parseOpenInput(raw); // {year, month, day}
        return new Date(o.year, o.month - 1, o.day || 1);
      } catch (_) {}
    }

    // ② 自前パーサ
    const direct = parseYmd(raw);
    if (direct) return direct;

    // ③ PL先頭行から推定
    const fromPL = parseOpeningDateFallbackFromPL(plBody);
    if (fromPL) return fromPL;

    return null;
  }

  function parseOpenInputSafe(input) {
    const s = String(input || "").trim();

    // yyyy/mm/dd or yyyy-mm-dd or yyyy/mm
    const m = s.match(/^(\d{4})[\/\-](\d{1,2})(?:[\/\-](\d{1,2}))?$/);
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3] ?? 1);
      if (Number.isFinite(y) && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return { year: y, month: mo, day: d };
      }
    }

    // 月だけ入力（"12"など）
    const n = Number(s);
    if (Number.isFinite(n) && n >= 1 && n <= 12) {
      const now = new Date();
      return { year: now.getFullYear(), month: n, day: 1 };
    }

    throw new Error(`開店日フォーマット不正: ${input}`);
  }

  function calcMonthlyRentYenForMonth(year, month1to12, rentStartDate, rentMonthlyYen) {
    if (!(rentStartDate instanceof Date) || Number.isNaN(rentStartDate.getTime())) return 0;
    if (!Number.isFinite(rentMonthlyYen) || rentMonthlyYen <= 0) return 0;

    const mStart = new Date(year, month1to12 - 1, 1);
    const mEnd = lastDayOfMonth(year, month1to12);

    if (mEnd < rentStartDate) return 0;

    if (rentStartDate >= mStart && rentStartDate <= mEnd) {
      const days = daysInclusive(rentStartDate, mEnd);
      return (rentMonthlyYen / 30) * days; // 30日割
    }

    return rentMonthlyYen;
  }

  // ===== Excel 10年区分（平均月次） =====
  function sumArr(arr, s, e) {
    const a = Array.isArray(arr) ? arr : [];
    const start = Math.max(0, s ?? 0);
    const end = Math.min(a.length - 1, e ?? (a.length - 1));
    if (end < start) return 0;
    let acc = 0;
    for (let i = start; i <= end; i++) acc += Number(a[i] ?? 0);
    return acc;
  }

  function safeDiv(a, b) {
    return (Number.isFinite(a) && Number.isFinite(b) && b !== 0) ? (a / b) : 0;
  }

  /**
   * Excel式（地代家賃）
   * 年1: SUM(M2:...)/(15-AT1)
   * 年2-4: /12
   * 年5+: /(12*6-3+AT1)
   * 10年: /120
   */
  function computeRent10yExcel(monthlyK, sales10yKey) {
    const key = sales10yKey;
    if (!key?.ranges) return null;

    const { ranges } = key;
    const mNo = Number(key.mNo); // AT1相当（3..14）
    if (!Number.isFinite(mNo)) return null;

    const sumY1 = sumArr(monthlyK, 0, ranges.y1_end);
    const sumY2 = sumArr(monthlyK, ranges.y2_start, ranges.y2_end);
    const sumY3 = sumArr(monthlyK, ranges.y3_start, ranges.y3_end);
    const sumY4 = sumArr(monthlyK, ranges.y4_start, ranges.y4_end);
    const sumY5 = sumArr(monthlyK, ranges.y5_start, ranges.y10_end);
    const sum10 = sumArr(monthlyK, 0, ranges.y10_end);

    const denomY1 = (15 - mNo);
    const denomY2 = 12;
    const denomY3 = 12;
    const denomY4 = 12;
    const denomY5 = (12 * 6 - 3 + mNo); // = 69 + AT1
    const denom10 = 120;

    return {
      y1: safeDiv(sumY1, denomY1),
      y2: safeDiv(sumY2, denomY2),
      y3: safeDiv(sumY3, denomY3),
      y4: safeDiv(sumY4, denomY4),
      y5plus: safeDiv(sumY5, denomY5),
      y10total: safeDiv(sum10, denom10),
      debug: {
        mNo,
        sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 },
        denoms: { denomY1, denomY2, denomY3, denomY4, denomY5, denom10 },
        ranges
      }
    };
  }

  function renderRent10yExcel(summary) {
    if (!summary) return;

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = fmtInt(v);
    };

    const setRatio = (id, pct) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = fmtPct1(pct);
    };

    const base = window.__sales10yBase; // 売上（分母）

    setVal("rent10y_y1", summary.y1);
    setVal("rent10y_y2", summary.y2);
    setVal("rent10y_y3", summary.y3);
    setVal("rent10y_y4", summary.y4);
    setVal("rent10y_y5plus", summary.y5plus);
    setVal("rent10y_total", summary.y10total);

    if (base) {
      setRatio("rent10y_y1_ratio", ratioPct(summary.y1, base.y1));
      setRatio("rent10y_y2_ratio", ratioPct(summary.y2, base.y2));
      setRatio("rent10y_y3_ratio", ratioPct(summary.y3, base.y3));
      setRatio("rent10y_y4_ratio", ratioPct(summary.y4, base.y4));
      setRatio("rent10y_y5plus_ratio", ratioPct(summary.y5plus, base.y5plus));
      setRatio("rent10y_total_ratio", ratioPct(summary.y10total, base.y10total));
    }
  }

  // ==========================
  // カニバリ新店（rent）反映
  // ==========================
  function setTextIfExists(id, value, formatter = fmtInt) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = formatter(value);
  }

  /**
   * 年度単年（3月〜翌2月）の12か月直計算
   * nthYear:
   *  - 5  => fy0+4年度
   *  - 10 => fy0+10年度（要件準拠）
   */
  function computeCannibalFiscalYearSingleRentByDirectCalc({
    openInfo,
    nthYear,
    rentStartDate,
    rentMonthlyYen,
    coef
  }) {
    const fy0 = fiscalYearOf(openInfo.year, openInfo.month);

    const targetFY = (nthYear === 5) ? (fy0 + 4)
                    : (nthYear === 10) ? (fy0 + 10)
                    : (fy0 + (nthYear - 1));

    const startY = targetFY, startM = 3;
    const endY = targetFY + 1, endM = 2;

    let y = startY;
    let m = startM;
    let sumK = 0;

    for (let i = 0; i < 12; i++) {
      let rentYen = calcMonthlyRentYenForMonth(y, m, rentStartDate, rentMonthlyYen);
      rentYen *= (Number.isFinite(coef) ? coef : 1.0);
      sumK += (rentYen / 1000); // 千円

      const nx = nextYM(y, m);
      y = nx.year;
      m = nx.month;
    }

    return {
      startY, startM, endY, endM,
      months: 12,
      sumK,
      avgMonthlyK: sumK / 12
    };
  }

  function renderCannibalRentNewStore({
    rent10y,
    rentStartDate,
    rentMonthlyYen,
    coef
  }) {
    const openRaw = document.getElementById(OPENING_INPUT_ID)?.value || "";

    let openInfo = null;
    try {
      openInfo = parseOpenInputSafe(openRaw);
    } catch (_) {
      openInfo = null;
    }

    const y5single = openInfo
      ? computeCannibalFiscalYearSingleRentByDirectCalc({
          openInfo, nthYear: 5, rentStartDate, rentMonthlyYen, coef
        })
      : { avgMonthlyK: 0, months: 0, sumK: 0 };

    const y10single = openInfo
      ? computeCannibalFiscalYearSingleRentByDirectCalc({
          openInfo, nthYear: 10, rentStartDate, rentMonthlyYen, coef
        })
      : { avgMonthlyK: 0, months: 0, sumK: 0 };

    const map = [
      { prefix: "cb1",  rentNew: rent10y?.y1 ?? 0 },
      { prefix: "cb3",  rentNew: rent10y?.y3 ?? 0 },
      { prefix: "cb5",  rentNew: y5single.avgMonthlyK ?? 0 },   // 年度単年
      { prefix: "cb10", rentNew: y10single.avgMonthlyK ?? 0 },  // 年度単年（2036/3〜2037/2）
    ];

    map.forEach(({ prefix, rentNew }) => {
      setTextIfExists(`${prefix}_rent_new`, rentNew, fmtInt);
      setTextIfExists(`${prefix}_rent_total`, rentNew, fmtInt); // 既存店加算は別ロジックで上書き可
    });

    window.__cannibalRentNewStoreDebug = {
      from10y: rent10y,
      y5single,
      y10single,
      inputs: { rentStartDate, rentMonthlyYen, coef, openRaw },
      renderedAt: new Date().toISOString(),
    };
  }

  // ===== メイン（PL反映 + 10年区分 + カニバリ） =====
  function applyRentToPL() {
    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const tableEl = plBody.closest("table");
    const colIdx = findColumnIndexByHeaderText(tableEl, TARGET_HEADER_TEXT);
    if (colIdx < 0) {
      console.warn(`[rentCostCalc] ヘッダ「${TARGET_HEADER_TEXT}」列が見つかりません`);
      return;
    }

    const rentStartEl = document.getElementById(RENT_START_ID);
    const rentYenEl = document.getElementById(RENT_YEN_ID);
    const taxTypeEl = document.getElementById(TAX_TYPE_ID);

    const rentStartDate = parseYmd(rentStartEl?.value);
    const rentMonthlyKInput = toNumber(rentYenEl?.value); // 千円/月（入力）
    const rentMonthlyYen = rentMonthlyKInput * 1000;      // 円/月（内部）
    const taxType = (taxTypeEl?.value || "課税").trim();
    const coef = TAX_COEF[taxType] ?? 1.0;

    const rows = Array.from(plBody.querySelectorAll("tr"));
    if (rows.length === 0) return;

    const openingDate = getOpeningDate(plBody);
    if (!openingDate) {
      console.warn("[rentCostCalc] 開店日を取得できませんでした");
      return;
    }

    const rentKArr = new Array(rows.length).fill(0);

    // 初月（PL先頭行）の年月
    const firstYmText = (rows[0].children[0]?.textContent || "").trim();
    const mFirst = firstYmText.match(/^(\d{4})年(\d{1,2})月/);
    if (!mFirst) {
      console.warn("[rentCostCalc] PL先頭行の年月が解析できません");
      return;
    }
    const openingYear = Number(mFirst[1]);
    const openingMonth = Number(mFirst[2]);
    const openingMonthStart = new Date(openingYear, openingMonth - 1, 1);

    // 開店日前賃料の初月まとめ
    let arrearsYen = 0;
    if (
      rentStartDate instanceof Date &&
      !Number.isNaN(rentStartDate.getTime()) &&
      rentStartDate < openingDate
    ) {
      let cur = monthStart(rentStartDate);
      while (cur < openingMonthStart) {
        const y = cur.getFullYear();
        const mo = cur.getMonth() + 1;
        arrearsYen += calcMonthlyRentYenForMonth(y, mo, rentStartDate, rentMonthlyYen);
        cur = addMonths(cur, 1);
      }
    }

    // 各月反映
    rows.forEach((tr, idx) => {
      const ym = (tr.children[0]?.textContent || "").trim();
      const mm = ym.match(/^(\d{4})年(\d{1,2})月/);
      if (!mm) return;

      const y = Number(mm[1]);
      const mo = Number(mm[2]);

      let rentYen = calcMonthlyRentYenForMonth(y, mo, rentStartDate, rentMonthlyYen);
      if (idx === 0 && arrearsYen > 0) rentYen += arrearsYen;
      rentYen *= coef;

      const rentK = rentYen / 1000; // 円→千円
      rentKArr[idx] = rentK;

      ensureCellCount(tr, colIdx + 1);
      tr.children[colIdx].textContent = formatNumberWithCommas(rentK, 0);
      tr.children[colIdx].dataset.raw = String(rentK);
    });

    // 公開
    window.__rentK = rentKArr.map(toNumber);

    // Excel10年区分
    const key = window.__sales10yKey;
    const rent10y = computeRent10yExcel(window.__rentK, key);
    window.__rent10yExcel = rent10y;
    renderRent10yExcel(rent10y);

    // ★カニバリ新店へ反映（これが必須）
    renderCannibalRentNewStore({
      rent10y,
      rentStartDate,
      rentMonthlyYen,
      coef
    });

    // 通知
    document.dispatchEvent(new CustomEvent("rent10y:updated", { detail: { rent10y } }));

    // Debug
    window.__rentDebugK = {
      taxType, coef,
      rentMonthlyKInput,
      rentMonthlyYen,
      rentStartDate,
      openingDate,
      arrearsYen,
      rent10y
    };
    document.dispatchEvent(new CustomEvent("rentcalc:updated", { detail: window.__rentDebugK }));
  }

  function bootstrap() {
    const btn = document.getElementById(BTN_ID);
    if (btn) {
      btn.addEventListener("click", () => requestAnimationFrame(applyRentToPL));
    }

    document.addEventListener("salescalc:updated", () => requestAnimationFrame(applyRentToPL));

    [RENT_START_ID, RENT_YEN_ID, TAX_TYPE_ID, OPENING_INPUT_ID].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", () => applyRentToPL());
      el.addEventListener("change", () => applyRentToPL());
    });

    applyRentToPL();
    setTimeout(applyRentToPL, 0);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();
