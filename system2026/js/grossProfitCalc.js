// grossProfitCalc.js（丸ごと差し替え）
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  collection,
  addDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/9.6.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyB6W5BFWF2F4N9PAMAPFQCZgeHzs0mQZgs",
  authDomain: "biga-1151f.firebaseapp.com",
  projectId: "biga-1151f",
  storageBucket: "biga-1151f.firebasestorage.app",
  messagingSenderId: "143231196199",
  appId: "1:143231196199:web:e77ea690698a5e2c1f4202"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

(function () {
  "use strict";

  // ==========================
  // 1) デフォルト（fallback）
  // ==========================
  const DEFAULT_THRESHOLDS = [1, 300, 350, 400, 450, 500, 550, 600, 650, 700, 750, 800, 850, 900, 950, 1000];

  const DEFAULT_RATES = [
    0.239200587084653,
    0.243118074769024,
    0.250344744568232,
    0.25593586285458,
    0.258318755433606,
    0.261738304099147,
    0.264081857278864,
    0.264967099211757,
    0.266610683959993,
    0.269012670130005,
    0.2706292153865,
    0.27423584706001,
    0.274813983588319,
    0.274813983588319,
    0.274813983588319,
    0.2777,
  ];

  let thresholds = DEFAULT_THRESHOLDS.slice();
  let rates = DEFAULT_RATES.slice();

  // ==========================
  // 2) Firestore から読み込み（任意）
  // ==========================
  async function loadRateTableFromFirestoreOnce() {
    try {
      const db = window.__db;
      if (!db) return { ok: false, reason: "window.__db not found" };

      const { doc, getDoc } = window.__fs || {};
      if (!doc || !getDoc) return { ok: false, reason: "window.__fs(doc/getDoc) not found" };

      const ref = doc(db, "settings", "grossProfitRateTable");
      const snap = await getDoc(ref);
      if (!snap.exists()) return { ok: false, reason: "doc not exists" };

      const data = snap.data() || {};
      const th = Array.isArray(data.thresholds) ? data.thresholds.map(Number) : null;
      const rt = Array.isArray(data.rates) ? data.rates.map(Number) : null;

      if (!th || !rt || th.length !== rt.length || th.length === 0) {
        return { ok: false, reason: "invalid data shape" };
      }
      for (let i = 1; i < th.length; i++) {
        if (!(th[i] > th[i - 1])) return { ok: false, reason: "thresholds not ascending" };
      }
      for (let i = 0; i < rt.length; i++) {
        if (!Number.isFinite(rt[i]) || rt[i] < 0 || rt[i] > 1) return { ok: false, reason: "rates out of range" };
      }

      thresholds = th;
      rates = rt;

      window.__gpRateTable = { thresholds, rates, source: "firestore" };
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: e?.message || String(e) };
    }
  }

  const rateTableReady = (async () => {
    const res = await loadRateTableFromFirestoreOnce();
    if (!res.ok) {
      window.__gpRateTable = { thresholds, rates, source: "default", reason: res.reason };
    }
    return window.__gpRateTable;
  })();

  // ========= format =========
  function fmtInt(v) {
    const n = Number(v || 0);
    if (!Number.isFinite(n)) return "0";
    return Math.round(n).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  }

  function fmtPct1(v) {
    const n = Number(v || 0);
    if (!Number.isFinite(n)) return "0.0%";
    return `${n.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  }

  function ratioPct(num, den) {
    const a = Number(num), b = Number(den);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return 0;
    return (a / b) * 100;
  }

  function safeDiv(a, b) {
    return (Number.isFinite(a) && Number.isFinite(b) && b !== 0) ? (a / b) : 0;
  }

  // ========= gross profit rate lookup =========
  function matchApproxIndex(x) {
    const v = Number(x);
    if (!Number.isFinite(v) || v < thresholds[0]) return -1;
    let idx = 0;
    for (let i = 0; i < thresholds.length; i++) {
      if (thresholds[i] <= v) idx = i;
      else break;
    }
    return idx;
  }

  function getRateByDailySales(dailySales) {
    const i = matchApproxIndex(dailySales);
    if (i < 0) return 0;
    return rates[i] ?? 0;
  }

  // ===== salesCalc と同じ月日数定義 =====
  const monthIndicesForGp = [
    { month: 3,  index: 0.973253301320528, days: 31 },
    { month: 4,  index: 0.999759903961585, days: 30 },
    { month: 5,  index: 1.00091236494598,  days: 31 },
    { month: 6,  index: 1.02223289315726,  days: 30 },
    { month: 7,  index: 1.04182472989196,  days: 31 },
    { month: 8,  index: 1.01358943577431,  days: 31 },
    { month: 9,  index: 1.02626650660264,  days: 30 },
    { month: 10, index: 1.00955582232893,  days: 31 },
    { month: 11, index: 0.985354141656663, days: 30 },
    { month: 12, index: 0.962304921968787, days: 31 },
    { month: 1,  index: 0.962304921968787, days: 31 },
    { month: 2,  index: 1.00264105642257,  days: 28 },
  ];
  const monthMapGp = new Map(monthIndicesForGp.map(x => [x.month, x]));
  const fiscalMonthsGp = monthIndicesForGp.map(x => x.month);

  // salesCalc と同じ年度係数
  const yearIndicesGp = {
    existing: [0.815077566555265, 0.853743166275528, 1.0, 1.01849224334447, 1.01849224334447, 1.01849224334447, 1.01849224334447],
    new:      [0.75, 0.88, 1.0, 1.10, 1.18, 1.18, 1.18],
  };

  function getYearCoefGp(areaType, yearNo) {
    const arr = yearIndicesGp[areaType] || yearIndicesGp.existing;
    return arr[yearNo - 1] ?? arr[arr.length - 1] ?? 1;
  }

  function nextYMGp(y, m) {
    let yy = y, mm = m + 1;
    if (mm > 12) {
      mm = 1;
      yy += 1;
    }
    return { year: yy, month: mm };
  }

  // ==========================
  // salesCalc.js と同じ開店日取得
  // ==========================
  function getDomValue(selectors) {
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (!el) continue;

      if ("value" in el && String(el.value || "").trim()) {
        return String(el.value).trim();
      }
      const text = String(el.textContent || "").trim();
      if (text) return text;
    }
    return "";
  }

  function normalizeDateText(s) {
    return String(s || "")
      .replace(/[年月]/g, "/")
      .replace(/日/g, "")
      .replace(/\./g, "/")
      .replace(/\s+/g, "")
      .trim();
  }

  function parseOpenInput(input) {
    const raw = normalizeDateText(input);
    const s = String(raw || "").trim();

    const n = Number(s);
    if (Number.isFinite(n) && n >= 1 && n <= 12) {
      const now = new Date();
      return { year: now.getFullYear(), month: n, day: 1, source: "month" };
    }

    const m1 = s.match(/^(\d{4})[\/\-](\d{1,2})(?:[\/\-](\d{1,2}))?$/);
    if (!m1) throw new Error(`開店日の形式が不正です: ${input}`);

    const yy = Number(m1[1]);
    const mm = Number(m1[2]);
    const dd = Number(m1[3] ?? 1);

    if (!(mm >= 1 && mm <= 12)) throw new Error(`開店月が不正です: ${mm}`);
    if (!(dd >= 1 && dd <= 31)) throw new Error(`開店日が不正です: ${dd}`);

    return { year: yy, month: mm, day: dd, source: (m1[3] ? "date" : "month") };
  }

  function resolveOpenDateRawLikeSales() {
    const basicInfoCandidates = [
      "#openDate",
      'input[name="openDate"]',
      '[data-key="openDate"]',
      '[data-field="openDate"]',
      '[data-basic-info-key="openDate"]',
      '[data-label="開店日"]',
      '[aria-label="開店日"]',
    ];

    const basicInfoDomValue = getDomValue(basicInfoCandidates);
    if (basicInfoDomValue) return basicInfoDomValue;

    const globalCandidates = [
      window.basicInfoData?.openDate,
      window.currentBasicInfo?.openDate,
      window.storeBasicInfo?.openDate,
      window.selectedStoreData?.openDate,
      window.spotData?.openDate,
    ];
    for (const v of globalCandidates) {
      if (String(v || "").trim()) return String(v).trim();
    }

    return String(document.getElementById("plannedOpeningDate")?.value || "").trim();
  }

  function getResolvedOpenInfoLikeSales() {
    const raw = resolveOpenDateRawLikeSales();
    if (!raw) return null;
    try {
      return parseOpenInput(raw);
    } catch (_) {
      return null;
    }
  }

  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  function getOpenMonthRemainInfoLikeSales(openInfo) {
    const y = Number(openInfo?.year);
    const m = Number(openInfo?.month);
    const d = Number(openInfo?.day || 1);

    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
      return {
        year: y,
        month: m,
        openDay: d,
        daysInMonth: 0,
        remainDays: 0,
        fraction: 0.5,
      };
    }

    const dim = daysInMonth(y, m);
    const openDay = Math.min(Math.max(1, d), dim);
    const remainDays = dim - openDay + 1;
    const fraction = Math.max(0, Math.min(1, remainDays / dim));

    return {
      year: y,
      month: m,
      openDay,
      daysInMonth: dim,
      remainDays,
      fraction,
    };
  }

  function getInitialMonthFractionLikeSales(openInfo) {
    return getOpenMonthRemainInfoLikeSales(openInfo).fraction;
  }

  function parseOpenDateFromInput() {
    const openInfo = getResolvedOpenInfoLikeSales();
    if (!openInfo) return null;
    return { y: openInfo.year, m: openInfo.month, d: openInfo.day };
  }

  function parseOpenInputLikeSales() {
    return getResolvedOpenInfoLikeSales();
  }

  function getBaseDailySalesFromUI() {
    const v = Number(document.getElementById("testSales")?.value || 0);
    return Number.isFinite(v) ? v : 0;
  }

  function getAreaTypeFromUI() {
    const v = String(document.getElementById("area-type")?.value || "existing");
    return (v === "new") ? "new" : "existing";
  }

  // salesCalcと同じロジックで必要月数ぶん rows 相当を生成（不足時の補完用）
  function buildMonthlyRowsForGpFallback({ years, baseDailySales, areaType, openYear, openMonth, openDay }) {
    const openIdx = fiscalMonthsGp.indexOf(openMonth);
    if (openIdx === -1) return [];

    const totalMonths = Math.max(0, Number(years) * 12);
    const rows = [];

    let curYear = openYear;
    let curMonth = openMonth;
    let fiscalYearNo = 1;

    const initialRemain = getOpenMonthRemainInfoLikeSales({ year: openYear, month: openMonth, day: openDay });
    const initialFraction = initialRemain.fraction;
    const initialRemainDays = initialRemain.remainDays;

    for (let i = 0; i < totalMonths; i++) {
      const md = monthMapGp.get(curMonth);
      if (!md) break;

      if (curMonth === 3 && i > 0) fiscalYearNo += 1;

      const fiscalIdx = fiscalMonthsGp.indexOf(curMonth);
      let yearCoefNo = (fiscalIdx < openIdx) ? (fiscalYearNo - 1) : fiscalYearNo;
      if (yearCoefNo < 1) yearCoefNo = 1;

      const yearCoef = getYearCoefGp(areaType, yearCoefNo);
      const fraction = (i === 0) ? initialFraction : 1.0;
      const effectiveDays = (i === 0) ? initialRemainDays : md.days;

      const dailySales = baseDailySales * yearCoef * md.index;
      const monthlySales = dailySales * effectiveDays;

      const rate = getRateByDailySales(dailySales);
      const gpK = monthlySales * rate;

      rows.push({
        year: curYear,
        month: curMonth,
        ymLabel: `${curYear}年${curMonth}月`,
        dailySales,
        monthlySales,
        fraction,
        days: effectiveDays,
        fullMonthDays: md.days,
        gpK,
      });

      ({ year: curYear, month: curMonth } = nextYMGp(curYear, curMonth));
    }
    return rows;
  }

  function isYMInRangeGp(y, m, startY, startM, endY, endM) {
    const a = y * 12 + (m - 1);
    const s = startY * 12 + (startM - 1);
    const e = endY * 12 + (endM - 1);
    return a >= s && a <= e;
  }

  function computeCannibalFiscalYearSingleGp({ rows, nthYear }) {
    const openInfo = parseOpenInputLikeSales();
    if (!openInfo) return { avgGpMonthly: 0, months: 0, sumGp: 0, reason: "openInfo not found" };

    const areaType = getAreaTypeFromUI();
    const baseDailySales = getBaseDailySalesFromUI();

    const fy0 = (openInfo.month >= 3) ? openInfo.year : (openInfo.year - 1);
    const targetFY = (nthYear === 5) ? (fy0 + 4)
                    : (nthYear === 10) ? (fy0 + 10)
                    : (fy0 + (nthYear - 1));

    const startY = targetFY, startM = 3;
    const endY = targetFY + 1, endM = 2;

    const openAbs = openInfo.year * 12 + (openInfo.month - 1);
    const endAbs = endY * 12 + (endM - 1);
    const needMonths = Math.max(0, endAbs - openAbs + 1);
    const needYears = Math.ceil(needMonths / 12);

    let workRows = Array.isArray(rows) ? rows.map((r, i) => ({
      year: Number(r?.year),
      month: Number(r?.month),
      fraction: Number(r?.fraction),
      gpK: Number(window.__gpK?.[i] ?? 0),
    })) : [];

    const hasYM = workRows.length > 0 && Number.isFinite(workRows[0].year) && Number.isFinite(workRows[0].month);
    if (!hasYM || workRows.length < needMonths) {
      workRows = buildMonthlyRowsForGpFallback({
        years: needYears,
        baseDailySales,
        areaType,
        openYear: openInfo.year,
        openMonth: openInfo.month,
        openDay: openInfo.day
      });
    }

    const picked = workRows.filter(r => isYMInRangeGp(r.year, r.month, startY, startM, endY, endM));

    let sumGp = 0;
    let months = 0;
    for (const r of picked) {
      sumGp += Number(r.gpK || 0);
      const frac = Number(r.fraction);
      months += (Number.isFinite(frac) && frac > 0) ? frac : 1;
    }

    return {
      startY, startM, endY, endM,
      months,
      sumGp,
      avgGpMonthly: (months > 0) ? (sumGp / months) : 0
    };
  }

  /** plBody に営業総利益（月次）を書き込む & 生値配列を返す */
  function applyGrossProfitToTable(rows) {
    const tbody = document.getElementById("plBody");
    if (!tbody) return [];

    const trs = tbody.querySelectorAll("tr");

    const results = rows.map((r) => {
      const rate = getRateByDailySales(r.dailySales);
      const gpK = Number(r.monthlySales) * Number(rate);
      return { gpK, rate };
    });

    trs.forEach((tr, idx) => {
      const tdGp = tr.querySelector('td[data-col="gp"]');
      if (tdGp) {
        tdGp.textContent = fmtInt(results[idx]?.gpK ?? 0);
        tdGp.dataset.raw = String(results[idx]?.gpK ?? 0);
      }
    });

    return results;
  }

  function renderDebugBreakdown(rows) {
    const bd = document.getElementById("breakdownBody");
    if (!bd) return;

    bd.innerHTML = "";
    const first = rows.slice(0, 12);
    first.forEach(r => {
      const rate = getRateByDailySales(r.dailySales);
      const gp = r.monthlySales * rate;

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${r.ymLabel}</td>
        <td class="mono">${r.month}</td>
        <td class="mono">${r.fraction ?? ""}</td>
        <td class="mono">${Number(r.dailySales).toFixed(3)}</td>
        <td class="mono">${Math.round(r.monthlySales).toLocaleString()}</td>
        <td class="mono">${fmtInt(gp)}</td>
      `;
      bd.appendChild(tr);
    });
  }

  function sumRange(arr, s, e) {
    const start = Math.max(0, Number(s));
    const end = Math.min(arr.length - 1, Number(e));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;

    let acc = 0;
    for (let i = start; i <= end; i++) acc += Number(arr[i] ?? 0);
    return acc;
  }

  function fiscalYearOf(dateObj) {
    const y = dateObj.getFullYear();
    const m = dateObj.getMonth() + 1;
    return m >= 3 ? y : y - 1;
  }

  function ymLabelOf(dateObj) {
    const y = dateObj.getFullYear();
    const m = dateObj.getMonth() + 1;
    return `${y}/${String(m).padStart(2, "0")}`;
  }

  function addMonths(dateObj, n) {
    const d = new Date(dateObj.getTime());
    d.setMonth(d.getMonth() + n);
    return d;
  }

  function toYmKey(v) {
    const s = String(v || "").trim().replace(/-/g, "/");
    const m = s.match(/^(\d{4})\/(\d{1,2})$/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    if (!Number.isFinite(y) || !Number.isFinite(mo) || mo < 1 || mo > 12) return null;
    return y * 100 + mo;
  }

  function findRowRangeByYm(rows, startYm, endYm) {
    if (!Array.isArray(rows) || !rows.length) return null;

    const startKey = toYmKey(startYm);
    const endKey = toYmKey(endYm);
    if (!Number.isFinite(startKey) || !Number.isFinite(endKey) || endKey < startKey) return null;

    let s = -1;
    let e = -1;

    for (let i = 0; i < rows.length; i++) {
      const rawYm = rows[i]?.ymLabel;
      let key = toYmKey(rawYm);

      if (!Number.isFinite(key) && Number.isFinite(rows[i]?.year) && Number.isFinite(rows[i]?.month)) {
        key = Number(rows[i].year) * 100 + Number(rows[i].month);
      }
      if (!Number.isFinite(key)) continue;

      if (s < 0 && key >= startKey) s = i;
      if (key <= endKey) e = i;
    }

    if (s < 0 || e < 0 || e < s) return null;
    return { s, e };
  }

  function buildCannibalNewRanges(rows, sales10yKey) {
    const r = sales10yKey?.ranges;
    if (!r || !Array.isArray(rows) || !rows.length) return null;

    const y1 = { s: 0, e: r.y1_end };
    const y3 = { s: r.y3_start, e: r.y3_end };

    const open = parseOpenDateFromInput();
    if (!open) {
      const y5Fallback = {
        s: r.y5_start,
        e: Math.min((r.y5_start ?? 0) + 11, rows.length - 1)
      };
      const y10Start = Number.isFinite(r.y10_start) ? r.y10_start : (rows.length - 12);
      const y10Fallback = {
        s: Math.max(0, y10Start),
        e: Math.min(Math.max(0, y10Start) + 11, rows.length - 1)
      };
      return { y1, y3, y5_cannibal: y5Fallback, y10_cannibal: y10Fallback, partial: true };
    }

    const openDate = new Date(open.y, open.m - 1, 1);
    const fyOpen = fiscalYearOf(openDate);

    const y5Start = new Date(fyOpen + 4, 2, 1);
    const y5End = addMonths(y5Start, 11);

    const y10Start = new Date(fyOpen + 10, 2, 1);
    const y10End = addMonths(y10Start, 11);

    const y5Range = findRowRangeByYm(rows, ymLabelOf(y5Start), ymLabelOf(y5End));
    const y10Range = findRowRangeByYm(rows, ymLabelOf(y10Start), ymLabelOf(y10End));

    const maxIdx = rows.length - 1;

    const y5Safe = y5Range || (() => {
      const s = findRowRangeByYm(rows, ymLabelOf(y5Start), ymLabelOf(addMonths(y5Start, 120)))?.s;
      if (!Number.isFinite(s)) return null;
      return { s, e: Math.min(s + 11, maxIdx) };
    })();

    const y10Safe = y10Range || (() => {
      const s = findRowRangeByYm(rows, ymLabelOf(y10Start), ymLabelOf(addMonths(y10Start, 120)))?.s;
      if (!Number.isFinite(s)) return null;
      return { s, e: Math.min(s + 11, maxIdx) };
    })();

    return {
      y1,
      y3,
      y5_cannibal: y5Safe,
      y10_cannibal: y10Safe,
      partial: !y5Range || !y10Range
    };
  }

  function computeCannibalNewGp(rows, gpKArr, range) {
    if (!range || !Number.isFinite(range.s) || !Number.isFinite(range.e) || range.e < range.s) return 0;

    let sumGp = 0;
    let months = 0;

    for (let i = range.s; i <= range.e; i++) {
      sumGp += Number(gpKArr[i] || 0);

      let frac = Number(rows[i]?.fraction);
      if (!Number.isFinite(frac) || frac <= 0) {
        frac = 1;
      }
      months += frac;
    }

    if (!Number.isFinite(months) || months <= 0) return 0;
    return sumGp / months;
  }

  function computeGrossProfit10yExcel(gpKArr, sales10yKey) {
    if (!sales10yKey?.ranges) {
      return { y1: 0, y2: 0, y3: 0, y4: 0, y5plus: 0, y10total: 0, key: null };
    }

    const r = sales10yKey.ranges;
    const denoms = sales10yKey.denoms || {};
    const denomY1 = Number(sales10yKey.salesDenomY1 ?? denoms.denomY1 ?? 0);
    const denomY2 = Number(denoms.denomY2 ?? 12);
    const denomY3 = Number(denoms.denomY3 ?? 12);
    const denomY4 = Number(denoms.denomY4 ?? 12);
    const denomY5 = Number(denoms.denomY5 ?? 0);
    const denom10 = Number(denoms.denom10 ?? 0);

    const sumY1 = sumRange(gpKArr, 0, r.y1_end);
    const sumY2 = sumRange(gpKArr, r.y2_start, r.y2_end);
    const sumY3 = sumRange(gpKArr, r.y3_start, r.y3_end);
    const sumY4 = sumRange(gpKArr, r.y4_start, r.y4_end);
    const sumY5 = sumRange(gpKArr, r.y5_start, r.y10_end);
    const sum10 = sumRange(gpKArr, 0, r.y10_end);

    return {
      y1: safeDiv(sumY1, denomY1),
      y2: safeDiv(sumY2, denomY2),
      y3: safeDiv(sumY3, denomY3),
      y4: safeDiv(sumY4, denomY4),
      y5plus: safeDiv(sumY5, denomY5),
      y10total: safeDiv(sum10, denom10),
      key: sales10yKey
    };
  }

  function setTextIfExists(ids, text) {
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    }
  }

  function renderGrossProfit10yExcel(gp10y, salesBase) {
    const val = {
      y1: gp10y.y1, y2: gp10y.y2, y3: gp10y.y3, y4: gp10y.y4, y5plus: gp10y.y5plus, y10total: gp10y.y10total
    };

    setTextIfExists(["gp10y_y1", "grossProfit10y_y1"], fmtInt(val.y1));
    setTextIfExists(["gp10y_y2", "grossProfit10y_y2"], fmtInt(val.y2));
    setTextIfExists(["gp10y_y3", "grossProfit10y_y3"], fmtInt(val.y3));
    setTextIfExists(["gp10y_y4", "grossProfit10y_y4"], fmtInt(val.y4));
    setTextIfExists(["gp10y_y5plus", "grossProfit10y_y5plus"], fmtInt(val.y5plus));
    setTextIfExists(["gp10y_total", "grossProfit10y_total"], fmtInt(val.y10total));

    const base = salesBase || {};
    setTextIfExists(["gp10y_y1_ratio", "grossProfit10y_y1_ratio"], fmtPct1(ratioPct(val.y1, base.y1)));
    setTextIfExists(["gp10y_y2_ratio", "grossProfit10y_y2_ratio"], fmtPct1(ratioPct(val.y2, base.y2)));
    setTextIfExists(["gp10y_y3_ratio", "grossProfit10y_y3_ratio"], fmtPct1(ratioPct(val.y3, base.y3)));
    setTextIfExists(["gp10y_y4_ratio", "grossProfit10y_y4_ratio"], fmtPct1(ratioPct(val.y4, base.y4)));
    setTextIfExists(["gp10y_y5plus_ratio", "grossProfit10y_y5plus_ratio"], fmtPct1(ratioPct(val.y5plus, base.y5plus)));
    setTextIfExists(["gp10y_total_ratio", "grossProfit10y_total_ratio"], fmtPct1(ratioPct(val.y10total, base.y10total)));
  }

  function setCellIntById(id, v) {
    const el = document.getElementById(id);
    if (el) el.textContent = fmtInt(v);
  }

  function renderCannibalNewGpCells(rows, gpKArr, sales10yKey) {
    const ranges = buildCannibalNewRanges(rows, sales10yKey);

    const gpNewY1 = computeCannibalNewGp(rows, gpKArr, ranges?.y1);
    const gpNewY3 = computeCannibalNewGp(rows, gpKArr, ranges?.y3);

    const y5single = computeCannibalFiscalYearSingleGp({ rows, nthYear: 5 });
    const y10single = computeCannibalFiscalYearSingleGp({ rows, nthYear: 10 });

    const gpNewY5 = Number(y5single?.avgGpMonthly || 0);
    const gpNewY10 = Number(y10single?.avgGpMonthly || 0);

    setCellIntById("cb1_gp_new", gpNewY1);
    setCellIntById("cb3_gp_new", gpNewY3);
    setCellIntById("cb5_gp_new", gpNewY5);
    setCellIntById("cb10_gp_new", gpNewY10);

    window.__cannibalNewGp = {
      y1: gpNewY1,
      y3: gpNewY3,
      y5: gpNewY5,
      y10: gpNewY10,
      ranges,
      y5single,
      y10single
    };
  }

  // ========== 初期ロード・イベント連携 ==========
  async function applyIfReady() {
    await rateTableReady;

    const rows = window.__plRows || [];
    if (!rows.length) return;

    const tbody = document.getElementById("plBody");
    const hasRows = tbody && tbody.querySelectorAll("tr").length > 0;
    if (!hasRows) return;

    const results = applyGrossProfitToTable(rows);
    renderDebugBreakdown(rows);

    window.__gpK = results.map(x => x.gpK);
    window.__gpRate = results.map(x => x.rate);

    const key = window.__sales10yKey;
    const base = window.__sales10yBase;
    const gp10y = computeGrossProfit10yExcel(window.__gpK, key);

    window.__gp10yExcel = gp10y;
    window.__gp10yKey = key;

    renderGrossProfit10yExcel(gp10y, base);
    renderCannibalNewGpCells(rows, window.__gpK, key);
  }

  function bootstrap() {
    document.addEventListener("salescalc:updated", async (e) => {
      await rateTableReady;

      const rows = e?.detail?.rows || window.__plRows || [];
      if (!rows.length) return;

      const results = applyGrossProfitToTable(rows);
      renderDebugBreakdown(rows);

      window.__gpK = results.map(x => x.gpK);
      window.__gpRate = results.map(x => x.rate);

      const key = window.__sales10yKey;
      const base = window.__sales10yBase;
      const gp10y = computeGrossProfit10yExcel(window.__gpK, key);

      window.__gp10yExcel = gp10y;
      window.__gp10yKey = key;

      renderGrossProfit10yExcel(gp10y, base);
      renderCannibalNewGpCells(rows, window.__gpK, key);

      document.dispatchEvent(new CustomEvent("gpcalc:updated", { detail: { gp10y, results } }));
      document.dispatchEvent(new CustomEvent("gpcacl:updated", { detail: { gp10y, results } })); // 旧スペル互換
    });

    applyIfReady();
    setTimeout(applyIfReady, 0);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();