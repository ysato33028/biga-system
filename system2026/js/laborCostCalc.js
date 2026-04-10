// laborCostCalc.js  (Excel方式互換 + 社員人件費テーブル連動 + Firestore設定読込)
// ※このファイルはESMです。HTML側は必ず <script type="module" src=".../laborCostCalc.js"></script> で読み込んでください。

import { initializeApp } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-app.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-firestore.js";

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
  // 0) DEFAULT（固定値の正）
  // ==========================
  const DEFAULT = {
    wagePatternsYenPerHour: {
      A: 1335.85628434713,
      B: 1344.58487267978,
      C: 1289.19017324569,
      G: 1407.35256078066,
      "G'": 1473.39001994365,
      "I'": 1567.69623707864,
    },
    laborHoursByDailySalesRange: [
      { min: 300, max: 350, hours: { "オールセルフ15": 31, "オールセルフ16": 33, "オールセルフ17": 35, "有人15": 31, "有人16": 33, "有人17": 35 } },
      { min: 350, max: 400, hours: { "オールセルフ15": 31, "オールセルフ16": 33, "オールセルフ17": 35, "有人15": 31, "有人16": 33, "有人17": 35 } },
      { min: 400, max: 450, hours: { "オールセルフ15": 31, "オールセルフ16": 33, "オールセルフ17": 35, "有人15": 31, "有人16": 33, "有人17": 35 } },
      { min: 450, max: 500, hours: { "オールセルフ15": 31, "オールセルフ16": 33, "オールセルフ17": 35, "有人15": 31.3, "有人16": 33, "有人17": 35 } },
      { min: 500, max: 550, hours: { "オールセルフ15": 31.3, "オールセルフ16": 33, "オールセルフ17": 35, "有人15": 31.9, "有人16": 33.8, "有人17": 35.2 } },
      { min: 550, max: 600, hours: { "オールセルフ15": 31.3333333333333, "オールセルフ16": 34.1428571428571, "オールセルフ17": 35, "有人15": 32.7, "有人16": 33.9, "有人17": 35.6 } },
      { min: 600, max: 650, hours: { "オールセルフ15": 33.4285714285714, "オールセルフ16": 34.1, "オールセルフ17": 35.65625, "有人15": 34, "有人16": 34.8, "有人17": 36.4 } },
      { min: 650, max: 700, hours: { "オールセルフ15": 33.4, "オールセルフ16": 34.1, "オールセルフ17": 35.7, "有人15": 35.4, "有人16": 35.4, "有人17": 36.8 } },
      { min: 700, max: 750, hours: { "オールセルフ15": 33.4, "オールセルフ16": 35.7, "オールセルフ17": 35.7142857142857, "有人15": 35.8, "有人16": 36.4, "有人17": 38.2 } },
      { min: 750, max: 800, hours: { "オールセルフ15": 35.2142857142857, "オールセルフ16": 35.7, "オールセルフ17": 37.2380952380952, "有人15": 37.3, "有人16": 37.3, "有人17": 38.8 } },
      { min: 800, max: 850, hours: { "オールセルフ15": 35.2, "オールセルフ16": 36.2446428571428, "オールセルフ17": 36.2857142857143, "有人15": 37.3, "有人16": 39.6, "有人17": 39.6 } },
      { min: 850, max: 900, hours: { "オールセルフ15": 35.2, "オールセルフ16": 37.2, "オールセルフ17": 37.2, "有人15": 37.6, "有人16": 39.6, "有人17": 40.7 } },
      { min: 900, max: 950, hours: { "オールセルフ15": 35.2, "オールセルフ16": 37.1607142857143, "オールセルフ17": 38.8244047619048, "有人15": 39.8, "有人16": 40.5, "有人17": 42.3 } },
      { min: 950, max: 1000, hours: { "オールセルフ15": 38.7857142857143, "オールセルフ16": 38.8, "オールセルフ17": 38.8, "有人15": 40.4, "有人16": 40.5, "有人17": 42.5 } },
      { min: 1000, max: null, hours: { "オールセルフ15": 38.8, "オールセルフ16": 38.8, "オールセルフ17": 40.8035714285714, "有人15": 50.9, "有人16": 50.9, "有人17": 50.9 } },
    ],
    employeeCostRanges: [
      { start: 1, end: 12, costK: 330 },
      { start: 13, end: 24, costK: 165 },
      { start: 25, end: 36, costK: 165 },
      { start: 37, end: 48, costK: 165 },
      { start: 49, end: 60, costK: 165 },
      { start: 61, end: 72, costK: 165 },
      { start: 73, end: 84, costK: 165 },
      { start: 85, end: 96, costK: 165 },
      { start: 97, end: 108, costK: 165 },
      { start: 109, end: 120, costK: 165 },
      { start: 121, end: 132, costK: 165 },
      { start: 133, end: 144, costK: 165 },
      { start: 145, end: 156, costK: 165 },
      { start: 157, end: 168, costK: 165 },
      { start: 169, end: 180, costK: 165 },
      { start: 181, end: 192, costK: 165 },
      { start: 193, end: 204, costK: 165 },
      { start: 205, end: 216, costK: 165 },
      { start: 217, end: 228, costK: 165 },
      { start: 229, end: 240, costK: 165 },
      { start: 241, end: 252, costK: 165 },
      { start: 253, end: 264, costK: 165 },
      { start: 265, end: 276, costK: 165 },
      { start: 277, end: 288, costK: 165 },
      { start: 289, end: 300, costK: 165 },
      { start: 301, end: 312, costK: 165 },
      { start: 313, end: 324, costK: 165 },
      { start: 325, end: 336, costK: 165 },
      { start: 337, end: 348, costK: 165 },
      { start: 349, end: 360, costK: 165 },
    ],
    defaults: {
      wagePattern: "B",
      operationMode: "有人15",
      legalRate: 1.25,
      rangeStrategy: "lower",
      debug: false,
    },
  };

  // ==========================
  // 1) 計算で使う「可変」パラメータ
  // ==========================
  let wagePatternsYenPerHour = structuredClone(DEFAULT.wagePatternsYenPerHour);
  let laborHoursByDailySalesRange = structuredClone(DEFAULT.laborHoursByDailySalesRange);
  let employeeCostRanges = structuredClone(DEFAULT.employeeCostRanges);
  let defaults = structuredClone(DEFAULT.defaults);

  // ==========================
  // 2) Firestoreロード（once）
  // ==========================
  async function loadLaborSettingsOnce() {
    try {
      const ref = doc(db, "settings", "laborCostSettings");
      const snap = await getDoc(ref);
      if (!snap.exists()) return { ok: false, reason: "doc not exists" };
      return { ok: true, data: snap.data() || {} };
    } catch (e) {
      return { ok: false, reason: e?.message || String(e) };
    }
  }

  const laborSettingsReady = (async () => {
    const res = await loadLaborSettingsOnce();
    if (res.ok) {
      window.__laborSettings = { source: "firestore", ...res.data };
    } else {
      window.__laborSettings = { source: "default", reason: res.reason };
    }
    return window.__laborSettings;
  })();

  function mergeFixedRanges(defaultRanges, fsRanges) {
    const out = structuredClone(defaultRanges);
    if (!Array.isArray(fsRanges) || fsRanges.length !== out.length) return out;

    for (let i = 0; i < out.length; i++) {
      const fsHours = fsRanges[i]?.hours;
      if (fsHours && typeof fsHours === "object") {
        out[i].hours = { ...out[i].hours, ...fsHours };
      }
    }
    return out;
  }

  function mergeFixedEmp(defaultEmp, fsEmp) {
    const out = structuredClone(defaultEmp);
    if (!Array.isArray(fsEmp) || fsEmp.length !== out.length) return out;

    for (let i = 0; i < out.length; i++) {
      if (fsEmp[i]?.costK !== undefined) out[i].costK = fsEmp[i].costK;
    }
    return out;
  }

  async function ensureLaborSettingsLoaded() {
    const s = await laborSettingsReady;
    const data = s && s.source === "firestore" ? s : null;
    if (!data) return;

    if (data.wagePatternsYenPerHour) wagePatternsYenPerHour = data.wagePatternsYenPerHour;
    laborHoursByDailySalesRange = mergeFixedRanges(DEFAULT.laborHoursByDailySalesRange, data.laborHoursByDailySalesRange);
    employeeCostRanges = mergeFixedEmp(DEFAULT.employeeCostRanges, data.employeeCostRanges);

    if (data.defaults) defaults = { ...defaults, ...data.defaults };

    const lr = Number(defaults.legalRate);
    if (!Number.isFinite(lr)) defaults.legalRate = DEFAULT.defaults.legalRate;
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

  function resolveOpenDateRaw() {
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

  function getResolvedOpenInfo() {
    const raw = resolveOpenDateRaw();
    if (!raw) throw new Error("開店日が取得できません。basicInfo.js の openDate もしくは plannedOpeningDate を確認してください。");
    return parseOpenInput(raw);
  }

  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  function getOpenMonthRemainInfo(openInfo) {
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

  function getInitialMonthFraction() {
    try {
      const openInfo = getResolvedOpenInfo();
      return getOpenMonthRemainInfo(openInfo).fraction;
    } catch (_) {
      return 0.5;
    }
  }

  // ==========================
  // 表示ヘルパ
  // ==========================
  function fmtInt(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return "0";
    return Math.round(n).toLocaleString("ja-JP");
  }

  function fmt3(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return "";
    return n.toLocaleString(undefined, { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  }

  function getDaysForMonth(month) {
    const arr = window.salesCalc?.monthIndices;
    const row = Array.isArray(arr) ? arr.find(x => Number(x.month) === Number(month)) : null;
    return row ? Number(row.days) : null;
  }

  function getSettingsFromUI() {
    const wagePattern = (document.getElementById("wage-pattern")?.value || "").trim() || defaults.wagePattern;
    const operationMode = (document.getElementById("operation-mode")?.value || "").trim() || defaults.operationMode;
    const strategy = (document.getElementById("labor-range-strategy")?.value || "").trim() || defaults.rangeStrategy;
    const legalRate = Number(defaults.legalRate);

    return { wagePattern, operationMode, legalRate, rangeStrategy: strategy, debug: !!defaults.debug };
  }

  function pickRange(dailyK, strategy) {
    const x = Number(dailyK);
    if (!Number.isFinite(x)) return null;

    if (strategy === "upper") {
      for (const r of laborHoursByDailySalesRange) {
        const maxOk = (r.max == null) ? true : (x <= r.max);
        if (maxOk) return r;
      }
      return laborHoursByDailySalesRange[laborHoursByDailySalesRange.length - 1] || null;
    }

    for (const r of laborHoursByDailySalesRange) {
      const minOk = x >= r.min;
      const maxOk = (r.max == null) ? true : (x < r.max);
      if (minOk && maxOk) return r;
    }
    return laborHoursByDailySalesRange[0] || null;
  }

  function getEmployeeCostKByMonthSerial(monthSerial) {
    const ms = Number(monthSerial);
    if (!Number.isFinite(ms) || ms <= 0) return 0;

    for (const r of employeeCostRanges) {
      if (ms >= r.start && ms <= r.end) return Number(r.costK) || 0;
    }
    return employeeCostRanges.length ? Number(employeeCostRanges[employeeCostRanges.length - 1].costK) || 0 : 0;
  }

  function calcLaborCostK(row, settings, idxZeroBase) {
    const { wagePattern, operationMode, legalRate, rangeStrategy } = settings;

    const wage = wagePatternsYenPerHour[wagePattern];
    if (!Number.isFinite(Number(wage))) throw new Error(`時給パターン不正: ${wagePattern}`);

    const dailySalesK = Number(row?.dailySales);
    const days = getDaysForMonth(row?.month);
    if (!Number.isFinite(days)) throw new Error(`日数取得不可: month=${row?.month}`);

    // ★ 修正点：
    // 初月だけ 0.5 固定ではなく、salesCalc.js が持つ fraction をそのまま使う
    // rows 側の fraction があれば最優先、無ければ openDate から再計算
    const fallbackInitialFraction = getInitialMonthFraction();
    const fraction = (idxZeroBase === 0)
      ? Number(row?.fraction ?? fallbackInitialFraction)
      : Number(row?.fraction ?? 1);

    const safeFraction = (Number.isFinite(fraction) && fraction > 0) ? fraction : ((idxZeroBase === 0) ? fallbackInitialFraction : 1);

    const range = pickRange(dailySalesK, rangeStrategy);
    if (!range) throw new Error(`日販レンジ取得不可: daily=${dailySalesK}`);

    const laborCoeff = Number(range.hours?.[operationMode]);
    if (!Number.isFinite(laborCoeff)) throw new Error(`人時係数未定義: mode=${operationMode}`);

    // 変動人件費は月日数ベースで計算し、最後にfractionを掛ける
    const variableKBase = (wage / 1000) * laborCoeff * days * legalRate;

    const monthSerial = idxZeroBase + 1;
    const employeeKBase = getEmployeeCostKByMonthSerial(monthSerial);

    const variableK = variableKBase * safeFraction;
    const employeeK = employeeKBase * safeFraction;
    const totalK = variableK + employeeK;

    return {
      totalK,
      variableK,
      employeeK,
      variableKBase,
      employeeKBase,
      monthSerial,
      dailySalesK,
      laborCoeff,
      wage,
      days,
      legalRate,
      fraction: safeFraction,
      rangeMin: range.min,
      rangeMax: range.max,
    };
  }

  function writeToPL(results) {
    const tbody = document.getElementById("plBody");
    if (!tbody) return;

    const trs = Array.from(tbody.querySelectorAll("tr"));
    trs.forEach((tr, i) => {
      const td = tr.querySelector("td:nth-child(6)");
      if (!td) return;
      td.classList.add("mono");
      td.textContent = fmt3(results[i]?.totalK ?? 0);
    });
  }

  function debugToConsole(rows, results) {
    const head = results.slice(0, 18).map((r, i) => ({
      ym: rows[i]?.ymLabel,
      monthSerial: r.monthSerial,
      daily: r.dailySalesK,
      range: `${r.rangeMin}-${r.rangeMax ?? "～"}`,
      coeff: r.laborCoeff,
      wage: r.wage,
      days: r.days,
      legal: r.legalRate,
      empBaseK: r.employeeKBase,
      empK: r.employeeK,
      frac: r.fraction,
      variableBaseK: r.variableKBase,
      variableK: r.variableK,
      laborK: r.totalK,
    }));
    console.table(head);
  }

  // ==========================
  // 10年サマリー
  // ==========================
  function sumArr(arr, s, e) {
    const a = Array.isArray(arr) ? arr : [];
    const start = Math.max(0, s ?? 0);
    const end = Math.min(a.length - 1, e ?? (a.length - 1));
    if (end < start) return 0;
    let acc = 0;
    for (let i = start; i <= end; i++) acc += Number(a[i] ?? 0);
    return acc;
  }

  function setTextIfExists(id, value, formatter = fmtInt) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = formatter(value);
  }

  function fiscalYearOf(y, m) {
    return (m >= 3) ? y : (y - 1);
  }

  function isYMInRange(y, m, startY, startM, endY, endM) {
    const a = y * 12 + (m - 1);
    const s = startY * 12 + (startM - 1);
    const e = endY * 12 + (endM - 1);
    return a >= s && a <= e;
  }

  function nextYM(y, m) {
    let yy = y, mm = m + 1;
    if (mm > 12) { mm = 1; yy += 1; }
    return { year: yy, month: mm };
  }

  function attachYearMonthIfMissing(rows, openInfo) {
    let y = openInfo.year;
    let m = openInfo.month;

    return (rows || []).map((r) => {
      const yy = Number(r?.year);
      const mm = Number(r?.month);
      const hasYM = Number.isFinite(yy) && Number.isFinite(mm) && mm >= 1 && mm <= 12;

      if (hasYM) {
        return { ...r };
      }

      const out = { ...r, year: y, month: m };
      const n = nextYM(y, m);
      y = n.year;
      m = n.month;
      return out;
    });
  }

  function computeCannibalFiscalYearSingleLabor(monthlyLaborK, rows, openInfo, nthYear) {
    const fy0 = fiscalYearOf(openInfo.year, openInfo.month);
    const targetFY = (nthYear === 5) ? (fy0 + 4)
                    : (nthYear === 10) ? (fy0 + 9)
                    : (fy0 + (nthYear - 1));

    const startY = targetFY, startM = 3;
    const endY = targetFY + 1, endM = 2;

    const rowsWithYM = attachYearMonthIfMissing(rows, openInfo);

    const idxs = [];
    rowsWithYM.forEach((r, i) => {
      const y = Number(r?.year);
      const m = Number(r?.month);
      if (!Number.isFinite(y) || !Number.isFinite(m)) return;
      if (isYMInRange(y, m, startY, startM, endY, endM)) idxs.push(i);
    });

    let sumK = 0;
    idxs.forEach(i => { sumK += Number(monthlyLaborK?.[i] ?? 0); });

    const avgMonthlyK = sumK / 12;

    return {
      startY, startM, endY, endM,
      months: idxs.length,
      sumK,
      avgMonthlyK,
    };
  }

  function renderCannibalLaborNewStore({
    labor10y,
    monthlyLaborK,
    rows
  }) {
    let openInfo = null;
    try {
      openInfo = getResolvedOpenInfo();
    } catch (_) {
      openInfo = null;
    }

    const y5single = openInfo
      ? computeCannibalFiscalYearSingleLabor(monthlyLaborK, rows, openInfo, 5)
      : { avgMonthlyK: 0, months: 0 };

    const y10single = openInfo
      ? computeCannibalFiscalYearSingleLabor(monthlyLaborK, rows, openInfo, 10)
      : { avgMonthlyK: 0, months: 0 };

    const map = [
      { prefix: "cb1",  laborNew: labor10y?.y1 ?? 0 },
      { prefix: "cb3",  laborNew: labor10y?.y3 ?? 0 },
      { prefix: "cb5",  laborNew: y5single.avgMonthlyK ?? 0 },
      { prefix: "cb10", laborNew: y10single.avgMonthlyK ?? 0 },
    ];

    map.forEach(({ prefix, laborNew }) => {
      setTextIfExists(`${prefix}_labor_new`, laborNew, fmtInt);
      setTextIfExists(`${prefix}_labor_total`, laborNew, fmtInt);
    });

    window.__cannibalLaborNewStoreDebug = {
      from10y: labor10y,
      y5single,
      y10single,
      renderedAt: new Date().toISOString(),
    };
  }

  function computeLabor10yExcel(monthlyLaborK, sales10yKey) {
    const key = sales10yKey;
    if (!key?.ranges) return null;

    const { ranges } = key;
    const denoms = key.denoms || {};

    // ★ 初年度だけ salesCalc.js の初月係数込み分母を使う
    const denomY1 = Number(key.salesDenomY1 ?? denoms.denomY1 ?? 0);
    const denomY2 = Number(denoms.denomY2 ?? 12);
    const denomY3 = Number(denoms.denomY3 ?? 12);
    const denomY4 = Number(denoms.denomY4 ?? 12);
    const denomY5 = Number(denoms.denomY5 ?? 0);
    const denom10 = Number(denoms.denom10 ?? 0);

    const sumY1 = sumArr(monthlyLaborK, 0, ranges.y1_end);
    const sumY2 = sumArr(monthlyLaborK, ranges.y2_start, ranges.y2_end);
    const sumY3 = sumArr(monthlyLaborK, ranges.y3_start, ranges.y3_end);
    const sumY4 = sumArr(monthlyLaborK, ranges.y4_start, ranges.y4_end);
    const sumY5 = sumArr(monthlyLaborK, ranges.y5_start, ranges.y10_end);
    const sum10 = sumArr(monthlyLaborK, 0, ranges.y10_end);

    const safeDiv = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b !== 0) ? (a / b) : 0;

    return {
      y1: safeDiv(sumY1, denomY1),
      y2: safeDiv(sumY2, denomY2),
      y3: safeDiv(sumY3, denomY3),
      y4: safeDiv(sumY4, denomY4),
      y5plus: safeDiv(sumY5, denomY5),
      y10total: safeDiv(sum10, denom10),
      sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 },
      key,
    };
  }

  function computeLabor2PlusAvg(monthlyLaborK, sales10yKey) {
    const key = sales10yKey;
    if (!key?.ranges || !key?.denoms) return null;

    const { ranges, denoms } = key;

    const sum2to10 = sumArr(monthlyLaborK, ranges.y2_start, ranges.y10_end);
    const denom2to10 = Number(denoms.denomY2) + Number(denoms.denomY3) + Number(denoms.denomY4) + Number(denoms.denomY5);
    const safeDiv = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b !== 0) ? (a / b) : 0;

    return {
      avgMonthlyK: safeDiv(sum2to10, denom2to10),
      sumK: sum2to10,
      denom: denom2to10,
      key,
    };
  }

  function buildPdfLaborSummary({ labor10y, labor2Plus, settings }) {
    const legalRate = Number(settings?.legalRate);
    const wagePattern = String(settings?.wagePattern || "");
    const wageYenPerHour = Number(wagePatternsYenPerHour?.[wagePattern]);

    const laborY1K = Number(labor10y?.y1 ?? 0);
    const laborY2PlusK = Number(labor2Plus?.avgMonthlyK ?? 0);

    const employeeY1K = 330;
    const employeeY2PlusK = 165;

    const coY1K = laborY1K - employeeY1K;
    const coY2PlusK = laborY2PlusK - employeeY2PlusK;

    const denomHour = (Number.isFinite(wageYenPerHour) ? wageYenPerHour : 0) * 30 * (Number.isFinite(legalRate) ? legalRate : 1.25);
    const needHoursY1 = denomHour > 0 ? (coY1K * 1000) / denomHour : 0;
    const needHoursY2Plus = denomHour > 0 ? (coY2PlusK * 1000) / denomHour : 0;

    return {
      wagePattern,
      wageYenPerHour: Number.isFinite(wageYenPerHour) ? wageYenPerHour : 0,
      legalRate: Number.isFinite(legalRate) ? legalRate : 1.25,
      laborY1K,
      laborY2PlusK,
      employeeY1K,
      employeeY2PlusK,
      coY1K,
      coY2PlusK,
      needHoursY1,
      needHoursY2Plus,
    };
  }

  function renderLabor10yExcel(summary) {
    if (!summary) return;

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = fmtInt(v);
    };

    const setRatio = (id, pct) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = window.salesCalc?.fmtPct1 ? window.salesCalc.fmtPct1(pct) : `${pct.toFixed(1)}%`;
    };

    const base = window.__sales10yBase;
    const ratioPctFn = window.salesCalc?.ratioPct || ((n, d) => (d ? (n / d * 100) : 0));

    setVal("labor10y_y1", summary.y1);
    setVal("labor10y_y2", summary.y2);
    setVal("labor10y_y3", summary.y3);
    setVal("labor10y_y4", summary.y4);
    setVal("labor10y_y5plus", summary.y5plus);
    setVal("labor10y_total", summary.y10total);

    if (base) {
      setRatio("labor10y_y1_ratio", ratioPctFn(summary.y1, base.y1));
      setRatio("labor10y_y2_ratio", ratioPctFn(summary.y2, base.y2));
      setRatio("labor10y_y3_ratio", ratioPctFn(summary.y3, base.y3));
      setRatio("labor10y_y4_ratio", ratioPctFn(summary.y4, base.y4));
      setRatio("labor10y_y5plus_ratio", ratioPctFn(summary.y5plus, base.y5plus));
      setRatio("labor10y_total_ratio", ratioPctFn(summary.y10total, base.y10total));
    }
  }

  // ==========================
  // 6) recalc
  // ==========================
  async function recalc(rowsArg) {
    await ensureLaborSettingsLoaded();

    const rows = rowsArg || window.__plRows || [];
    if (!Array.isArray(rows) || rows.length === 0) return;

    const settings = getSettingsFromUI();
    const results = rows.map((r, i) => calcLaborCostK(r, settings, i));

    writeToPL(results);

    window.__laborK = results.map(x => Number(x?.totalK ?? 0));
    window.__laborVarK = results.map(r => Number(r.variableK ?? 0));
    window.__laborEmpK = results.map(r => Number(r.employeeK ?? 0));

    window.__laborDebug = { settings, results };
    document.dispatchEvent(new CustomEvent("laborcalc:updated", { detail: { settings, results } }));

    if (settings.debug) debugToConsole(rows, results);

    const sales10yKey = window.__sales10yKey;
    const laborMonthlyK = results.map(x => Number(x?.totalK ?? 0));
    const labor10y = computeLabor10yExcel(laborMonthlyK, sales10yKey);

    window.__labor10yExcel = labor10y;
    renderLabor10yExcel(labor10y);

    const labor2Plus = computeLabor2PlusAvg(laborMonthlyK, sales10yKey);
    window.__labor2PlusAvg = labor2Plus;

    const pdfLabor = buildPdfLaborSummary({ labor10y, labor2Plus, settings });
    window.__laborPdf = pdfLabor;

    document.dispatchEvent(new CustomEvent("laborpdf:updated", { detail: { pdfLabor, labor2Plus } }));

    renderCannibalLaborNewStore({
      labor10y,
      monthlyLaborK: laborMonthlyK,
      rows
    });

    document.dispatchEvent(new CustomEvent("labor10y:updated", { detail: { labor10y } }));
  }

  function bootstrap() {
    document.addEventListener("salescalc:updated", (ev) => recalc(ev?.detail?.rows));

    ["wage-pattern", "operation-mode", "labor-range-strategy"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("change", () => recalc());
      if (el.tagName === "INPUT") el.addEventListener("input", () => recalc());
    });

    recalc();
  }

  window.laborCostCalc = {
    recalc,
    getResolvedOpenInfo,
    getOpenMonthRemainInfo,
    getInitialMonthFraction
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();