// ./js/cannibalTable10.js
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.4/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc,
  collection,
  query,
  where,
  limit,
  getDocs,
} from "https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js";

(() => {
  "use strict";

  const MAX_STORES = 5;
  const DEFAULT_GROWTH_RATE = 102.0; // %
  // 「Lで(1-impact)、Tで(g^2)、ABでさらに(g^2)」を再現 => g^4
  const YEAR_GROWTH_POWER = 4;

  // ===== Firebase =====
  const firebaseConfig = {
    apiKey: "AIzaSyB6W5BFWF2F4N9PAMAPFQCZgeHzs0mQZgs",
    authDomain: "biga-1151f.firebaseapp.com",
    projectId: "biga-1151f",
    storageBucket: "biga-1151f.firebasestorage.app",
    messagingSenderId: "143231196199",
    appId: "1:143231196199:web:e77ea690698a5e2c1f4202"
  };

  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  const db = getFirestore(app);

  const IDS = {
    btnApply: "btnApplyCannibal",
    storeCount: "cbTargetStoreCount",
    storeInputWrap: "cbStoreInputContainer",

    // 参照元: cannibalPlTable（cb_）
    srcPrefix: "cb_",

    // 出力先: 10年目
    dstPrefix: "cb10_",
    dstTable: "cannibalPlTable10",
    dstTopRow: "cbHdrTopRow10",
    dstLabelsRow: "cbHdrLabelsRow10",
  };

  const METRICS = [
    "avgDaily",
    "sales",
    "gp",
    "labor",
    "rent",
    "utility",
    "depr",
    "otherSga",
    "sgaTotal",
    "op",
  ];

  // 0:項目, 1:合計, 2:新店, 3:store1 ... 7:store5
  const COL = { storeStart: 3 };

  const $ = (id) => document.getElementById(id);

  // cache
  const shopCacheByName = new Map();
  let gpTableCache = null;
  let laborSettingsCache = null;
  let otherCoefCache = null;

  let isApplying = false;
  let hasCalculated = false;

  // salesCalc.js と同じ月日数
  const MONTH_DAYS = new Map([
    [1, 31], [2, 28], [3, 31], [4, 30], [5, 31], [6, 30],
    [7, 31], [8, 31], [9, 30], [10, 31], [11, 30], [12, 31],
  ]);

  // -----------------------------
  // Utils
  // -----------------------------
  function toNumber(v) {
    if (v == null) return 0;
    const s = String(v).trim();
    if (!s) return 0;
    const n = Number(s.replace(/[,\s%％]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }

  function safeNumber(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function pickFinite(...vals) {
    for (const v of vals) {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
    return NaN;
  }

  function formatNumber(n, digits = 0) {
    const v = safeNumber(n, 0);
    return v.toLocaleString("ja-JP", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  function parseCellNumber(id) {
    const el = $(id);
    if (!el) return 0;
    return toNumber(el.textContent);
  }

  function setCellNumber(id, value, digits = 0) {
    const el = $(id);
    if (!el) return;
    if (!Number.isFinite(value)) {
      el.textContent = "";
      return;
    }
    el.textContent = formatNumber(value, digits);
  }

  function setText(id, text) {
    const el = $(id);
    if (el) el.textContent = text;
  }

  function getSelectedStoreCount() {
    const sel = $(IDS.storeCount);
    if (!sel) return MAX_STORES;
    const n = Number(sel.value || MAX_STORES);
    if (!Number.isFinite(n)) return MAX_STORES;
    return Math.max(1, Math.min(MAX_STORES, n));
  }

  function getStoreInputValue(idBase, i) {
    const el = $(`${idBase}_${i}`);
    return el ? el.value : "";
  }

  function getStoreName(i) {
    return String(getStoreInputValue("cb_store_name", i) || "").trim();
  }

  // D10 既存店伸長率（%） -> 係数
  function getGrowthFactor(i) {
    const raw = String(getStoreInputValue("cb_store_growth_rate", i) || "").trim();
    const pct = raw === "" ? DEFAULT_GROWTH_RATE : toNumber(raw);
    if (!Number.isFinite(pct) || pct <= 0) return DEFAULT_GROWTH_RATE / 100;
    return pct / 100;
  }

  // D15 店舗利用会員影響度（impact/total）
  function getImpactRatio(i) {
    const total = toNumber(getStoreInputValue("cb_store_users_total", i));
    const impact = toNumber(getStoreInputValue("cb_store_users_impact", i));
    if (total <= 0) return 0;
    return Math.max(0, Math.min(1, impact / total));
  }

  function showCell(cell, show) {
    if (!cell) return;
    cell.style.display = show ? "table-cell" : "none";
  }

  function getCellByRowCol(table, rowIndex, colIndex) {
    if (!table || !table.rows || !table.rows[rowIndex]) return null;
    return table.rows[rowIndex].cells[colIndex] || null;
  }

  function fiscalYearOf(y, m) {
    return (m >= 3) ? y : (y - 1);
  }

  function normalizeDateText(s) {
    return String(s || "")
      .replace(/[年月]/g, "/")
      .replace(/日/g, "")
      .replace(/\./g, "/")
      .replace(/\s+/g, "")
      .trim();
  }

  function parseYmd(str) {
    const s = normalizeDateText(str);
    const m = s.match(/^(\d{4})[\/\-](\d{1,2})(?:[\/\-](\d{1,2}))?$/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3] ?? 1);
    if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return { year: y, month: mo, day: d };
  }

  function parseOpenInputSafe(input) {
    const s = String(input || "").trim();

    const parseOpenInput = window.salesCalc?.parseOpenInput;
    if (typeof parseOpenInput === "function" && s) {
      try {
        const o = parseOpenInput(s);
        return { year: o.year, month: o.month, day: o.day || 1 };
      } catch (_) {}
    }

    const ymd = parseYmd(s);
    if (ymd) return ymd;

    const n = Number(s);
    if (Number.isFinite(n) && n >= 1 && n <= 12) {
      const now = new Date();
      return { year: now.getFullYear(), month: n, day: 1 };
    }

    return null;
  }

  function parseOpeningDateFallbackFromPL(plRows) {
    const first = Array.isArray(plRows) ? plRows[0] : null;
    const y = Number(first?.year);
    const m = Number(first?.month);
    if (Number.isFinite(y) && Number.isFinite(m)) {
      return { year: y, month: m, day: 1 };
    }
    return null;
  }

  function getOpenInfoSafe() {
    try {
      if (typeof window.salesCalc?.getResolvedOpenInfo === "function") {
        return window.salesCalc.getResolvedOpenInfo();
      }
    } catch (_) {}

    const raw = String(document.getElementById("plannedOpeningDate")?.value || "").trim();
    const parsed = parseOpenInputSafe(raw);
    if (parsed) return parsed;

    return parseOpeningDateFallbackFromPL(window.__plRows);
  }

  function getPlRowsSafe() {
    const rows = window.__plRows;
    return Array.isArray(rows) ? rows : [];
  }

  function getRawArrayOrNull(key) {
    const arr = window[key];
    return Array.isArray(arr) ? arr.map((v) => Number(v ?? 0)) : null;
  }

  function buildDeprTotalArray() {
    const total = getRawArrayOrNull("__deprTotalK");
    if (total) return total;

    const d10 = getRawArrayOrNull("__depr10K");
    const d20 = getRawArrayOrNull("__depr20K");
    if (d10 || d20) {
      const len = Math.max(d10?.length || 0, d20?.length || 0);
      const out = new Array(len).fill(0);
      for (let i = 0; i < len; i++) {
        out[i] = safeNumber(d10?.[i], 0) + safeNumber(d20?.[i], 0);
      }
      return out;
    }
    return null;
  }

  function valueWithBackfill(arr, offset) {
    if (!Array.isArray(arr) || arr.length === 0) return 0;
    if (offset >= 0 && offset < arr.length) return safeNumber(arr[offset], 0);

    let k = offset - 12;
    while (k >= 0) {
      if (k < arr.length) return safeNumber(arr[k], 0);
      k -= 12;
    }
    return 0;
  }

  /**
   * 開店年度基準の「年度単年」12ヶ月（3月〜翌2月）
   * 10年目: fy0 + 10
   * 配列外は同月前年で補完
   */
  function computeSingleFiscalYearFromArray(monthlyArr, openInfo, fiscalOffsetFromFy0) {
    const arr = Array.isArray(monthlyArr) ? monthlyArr.map((v) => Number(v ?? 0)) : [];
    if (!openInfo) {
      return {
        startY: 0, startM: 0, endY: 0, endM: 0,
        months: 0, sum: 0, avgMonthly: 0, detail: []
      };
    }

    const fy0 = fiscalYearOf(openInfo.year, openInfo.month);
    const targetFY = fy0 + Number(fiscalOffsetFromFy0 || 0);

    const toOffset = (y, m) => (y - openInfo.year) * 12 + (m - openInfo.month);

    let y = targetFY;
    let m = 3;
    let sum = 0;
    const detail = [];

    for (let i = 0; i < 12; i++) {
      const off = toOffset(y, m);
      const val = valueWithBackfill(arr, off);
      sum += val;

      detail.push({
        y, m, offset: off, value: val,
        inRange: (off >= 0 && off < arr.length)
      });

      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }

    return {
      startY: targetFY,
      startM: 3,
      endY: targetFY + 1,
      endM: 2,
      months: 12,
      sum,
      avgMonthly: sum / 12,
      detail
    };
  }

  function computeYear10AvgDailyAndSales(openInfo) {
    const rows = getPlRowsSafe();
    if (!rows.length || !openInfo) {
      return { avgDaily: NaN, sales: NaN, detail: [] };
    }

    const fy0 = fiscalYearOf(openInfo.year, openInfo.month);
    const targetFY = fy0 + 10;

    const toOffset = (y, m) => (y - openInfo.year) * 12 + (m - openInfo.month);

    let y = targetFY;
    let m = 3;
    let sumSales = 0;
    let sumDays = 0;
    const detail = [];

    function rowWithBackfill(offset) {
      if (offset >= 0 && offset < rows.length) return rows[offset] || null;
      let k = offset - 12;
      while (k >= 0) {
        if (k < rows.length) return rows[k] || null;
        k -= 12;
      }
      return null;
    }

    for (let i = 0; i < 12; i++) {
      const off = toOffset(y, m);
      const row = rowWithBackfill(off);
      const sales = Number(row?.monthlySales ?? 0);
      const days = MONTH_DAYS.get(m) ?? 30;

      sumSales += sales;
      sumDays += days;

      detail.push({
        y, m, offset: off,
        sales,
        days,
        inRange: (off >= 0 && off < rows.length)
      });

      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }

    return {
      avgDaily: sumDays > 0 ? (sumSales / sumDays) : 0,
      sales: sumSales / 12,
      detail
    };
  }

  function readExistingNewFallback() {
    const p = IDS.dstPrefix;
    const src = IDS.srcPrefix;

    return {
      avgDaily: pickFinite(parseCellNumber(`${p}avgDaily_new`), parseCellNumber(`${src}avgDaily_new`), 0),
      sales: pickFinite(parseCellNumber(`${p}sales_new`), parseCellNumber(`${src}sales_new`), 0),
      gp: pickFinite(parseCellNumber(`${p}gp_new`), parseCellNumber(`${src}gp_new`), 0),
      labor: pickFinite(parseCellNumber(`${p}labor_new`), parseCellNumber(`${src}labor_new`), 0),
      rent: pickFinite(parseCellNumber(`${p}rent_new`), parseCellNumber(`${src}rent_new`), 0),
      utility: pickFinite(parseCellNumber(`${p}utility_new`), parseCellNumber(`${src}utility_new`), 0),
      depr: pickFinite(parseCellNumber(`${p}depr_new`), parseCellNumber(`${src}depr_new`), 0),
      otherSga: pickFinite(parseCellNumber(`${p}otherSga_new`), parseCellNumber(`${src}otherSga_new`), 0),
      sgaTotal: pickFinite(parseCellNumber(`${p}sgaTotal_new`), parseCellNumber(`${src}sgaTotal_new`), 0),
      op: pickFinite(parseCellNumber(`${p}op_new`), parseCellNumber(`${src}op_new`), 0),
    };
  }

  function readNewValuesFromPlYear10() {
    const openInfo = getOpenInfoSafe();
    const fallback = readExistingNewFallback();

    if (!openInfo) return fallback;

    const salesYear = computeYear10AvgDailyAndSales(openInfo);

    const gpYear = computeSingleFiscalYearFromArray(getRawArrayOrNull("__gpK"), openInfo, 10);
    const laborYear = computeSingleFiscalYearFromArray(getRawArrayOrNull("__laborK"), openInfo, 10);
    const rentYear = computeSingleFiscalYearFromArray(getRawArrayOrNull("__rentK"), openInfo, 10);
    const utilityYear = computeSingleFiscalYearFromArray(getRawArrayOrNull("__utilityK"), openInfo, 10);
    const deprYear = computeSingleFiscalYearFromArray(buildDeprTotalArray(), openInfo, 10);
    const sgaTotalYear = computeSingleFiscalYearFromArray(getRawArrayOrNull("__sgaTotalK"), openInfo, 10);
    const opYear = computeSingleFiscalYearFromArray(getRawArrayOrNull("__storeOpProfitK"), openInfo, 10);

    const avgDaily = pickFinite(salesYear.avgDaily, fallback.avgDaily);
    const sales = pickFinite(salesYear.sales, fallback.sales);
    const gp = pickFinite(gpYear.avgMonthly, fallback.gp);
    const labor = pickFinite(laborYear.avgMonthly, fallback.labor);
    const rent = pickFinite(rentYear.avgMonthly, fallback.rent);
    const utility = pickFinite(utilityYear.avgMonthly, fallback.utility);
    const depr = pickFinite(deprYear.avgMonthly, fallback.depr);
    const sgaTotal = pickFinite(sgaTotalYear.avgMonthly, fallback.sgaTotal);
    const otherSga = pickFinite(
      (Number.isFinite(sgaTotal) && Number.isFinite(labor) && Number.isFinite(rent) && Number.isFinite(utility) && Number.isFinite(depr))
        ? (sgaTotal - labor - rent - utility - depr)
        : NaN,
      fallback.otherSga
    );
    const op = pickFinite(
      opYear.avgMonthly,
      (Number.isFinite(gp) && Number.isFinite(sgaTotal)) ? (gp - sgaTotal) : NaN,
      fallback.op
    );

    window.__cannibalTable10NewFromPlDebug = {
      openInfo,
      salesYear,
      gpYear,
      laborYear,
      rentYear,
      utilityYear,
      deprYear,
      sgaTotalYear,
      opYear,
      resolved: { avgDaily, sales, gp, labor, rent, utility, depr, otherSga, sgaTotal, op }
    };

    return {
      avgDaily: safeNumber(avgDaily, 0),
      sales: safeNumber(sales, 0),
      gp: safeNumber(gp, 0),
      labor: safeNumber(labor, 0),
      rent: safeNumber(rent, 0),
      utility: safeNumber(utility, 0),
      depr: safeNumber(depr, 0),
      otherSga: safeNumber(otherSga, 0),
      sgaTotal: safeNumber(sgaTotal, 0),
      op: safeNumber(op, 0),
    };
  }

  // -----------------------------
  // Firestore
  // -----------------------------
  async function fetchSettingsDoc(col, docId) {
    const ref = doc(db, col, docId);
    const snap = await getDoc(ref);
    return snap.exists() ? snap.data() : null;
  }

  async function ensureSettings() {
    if (!gpTableCache) {
      const gp = await fetchSettingsDoc("settings", "grossProfitRateTable");
      gpTableCache = {
        thresholds: Array.isArray(gp?.thresholds) ? gp.thresholds.map(toNumber) : [],
        rates: Array.isArray(gp?.rates) ? gp.rates.map(toNumber) : [],
      };
    }

    if (!laborSettingsCache) {
      const labor = await fetchSettingsDoc("settings", "laborCostSettings");
      laborSettingsCache = {
        legalRate: safeNumber(labor?.defaults?.legalRate, 1),
        rangesMap: labor?.laborHoursByDailySalesRange || {},
      };
    }

    if (!otherCoefCache) {
      const other = await fetchSettingsDoc("settings", "otherCoefSettings");
      otherCoefCache = {
        sgaRate: safeNumber(other?.sgaRate, 0),
        facilityBaseRegularK: safeNumber(other?.facilityBaseRegularK, 0),
        generalBaseK: safeNumber(other?.generalBaseK, 0),
      };
    }
  }

  function normalizeShopDoc(data, fallbackName = "") {
    return {
      storeName: String(data?.storeName ?? fallbackName),
      registerPattern: String(data?.registerPattern ?? ""),
      hourlyWage: safeNumber(data?.hourlyWage, 0),
      operatingDays: safeNumber(data?.operatingDays, 0),
    };
  }

  async function fetchShopByStoreName(storeName) {
    const key = String(storeName || "").trim();
    if (!key) return null;
    if (shopCacheByName.has(key)) return shopCacheByName.get(key);

    const q = query(collection(db, "shop"), where("storeName", "==", key), limit(1));
    const snap = await getDocs(q);

    if (snap.empty) {
      shopCacheByName.set(key, null);
      return null;
    }

    const d = snap.docs[0].data() || {};
    const normalized = normalizeShopDoc(d, key);
    shopCacheByName.set(key, normalized);
    return normalized;
  }

  // -----------------------------
  // Excel相当計算
  // -----------------------------
  function findGpRateByAvgDaily(avgDaily) {
    const thresholds = gpTableCache?.thresholds || [];
    const rates = gpTableCache?.rates || [];
    if (!thresholds.length || !rates.length) return 0;

    let idx = 0;
    for (let i = 0; i < thresholds.length; i++) {
      if (avgDaily >= toNumber(thresholds[i])) idx = i;
      else break;
    }

    const raw = safeNumber(rates[idx], 0);
    return raw > 1 ? raw / 100 : raw;
  }

  function findLaborHours(avgDaily, registerPattern) {
    const map = laborSettingsCache?.rangesMap || {};
    const rows = Object.values(map)
      .map((x) => ({
        min: safeNumber(x?.min, -Infinity),
        max: safeNumber(x?.max, Infinity),
        hours: x?.hours || {},
      }))
      .sort((a, b) => a.min - b.min);

    const hit = rows.find((r) => avgDaily >= r.min && avgDaily <= r.max);
    if (!hit) return 0;

    return safeNumber(hit.hours?.[registerPattern], 0);
  }

  function readBaseFromCbAdjusted(i) {
    const p = IDS.srcPrefix;
    return {
      avgDaily: parseCellNumber(`${p}avgDaily_store${i}`),
      sales: parseCellNumber(`${p}sales_store${i}`),
      rent: parseCellNumber(`${p}rent_store${i}`),
      utility: parseCellNumber(`${p}utility_store${i}`),
      depr: parseCellNumber(`${p}depr_store${i}`),
    };
  }

  // D*(1-impact)*(growth^YEAR_GROWTH_POWER)
  function applyYearFormula(baseValue, impactRatio, growthFactor) {
    const remain = 1 - impactRatio;
    return baseValue * remain * (growthFactor ** YEAR_GROWTH_POWER);
  }

  async function calcStoreYear10(i) {
    const growth = getGrowthFactor(i);
    const impact = getImpactRatio(i);

    const storeName = getStoreName(i);
    const shop = await fetchShopByStoreName(storeName);
    const registerPattern = shop?.registerPattern || "";
    const hourlyWage = safeNumber(shop?.hourlyWage, 0);

    const base = readBaseFromCbAdjusted(i);

    const avgDaily = applyYearFormula(base.avgDaily, impact, growth);
    const sales = applyYearFormula(base.sales, impact, growth);

    const gpRate = findGpRateByAvgDaily(avgDaily);
    const gp = sales * gpRate;

    const laborHours = findLaborHours(avgDaily, registerPattern);
    const legalRate = safeNumber(laborSettingsCache?.legalRate, 1);
    const labor = (hourlyWage / 1000) * laborHours * (365 / 12) * legalRate + 165;

    const rent = base.rent;
    const utility = base.utility;
    const depr = base.depr;

    const sgaRate = safeNumber(otherCoefCache?.sgaRate, 0);
    const facilityBaseRegularK = safeNumber(otherCoefCache?.facilityBaseRegularK, 0);
    const generalBaseK = safeNumber(otherCoefCache?.generalBaseK, 0);
    const otherSga = sales * sgaRate + facilityBaseRegularK + generalBaseK;

    const sgaTotal = labor + rent + utility + depr + otherSga;
    const op = gp - sgaTotal;

    return { avgDaily, sales, gp, labor, rent, utility, depr, otherSga, sgaTotal, op };
  }

  function writeStoreValues(i, v) {
    const p = IDS.dstPrefix;
    setCellNumber(`${p}avgDaily_store${i}`, v.avgDaily, 0);
    setCellNumber(`${p}sales_store${i}`, v.sales, 0);
    setCellNumber(`${p}gp_store${i}`, v.gp, 0);
    setCellNumber(`${p}labor_store${i}`, v.labor, 0);
    setCellNumber(`${p}rent_store${i}`, v.rent, 0);
    setCellNumber(`${p}utility_store${i}`, v.utility, 0);
    setCellNumber(`${p}depr_store${i}`, v.depr, 0);
    setCellNumber(`${p}otherSga_store${i}`, v.otherSga, 0);
    setCellNumber(`${p}sgaTotal_store${i}`, v.sgaTotal, 0);
    setCellNumber(`${p}op_store${i}`, v.op, 0);
  }

  function writeNewValues(v) {
    const p = IDS.dstPrefix;
    setCellNumber(`${p}avgDaily_new`, v.avgDaily, 0);
    setCellNumber(`${p}sales_new`, v.sales, 0);
    setCellNumber(`${p}gp_new`, v.gp, 0);
    setCellNumber(`${p}labor_new`, v.labor, 0);
    setCellNumber(`${p}rent_new`, v.rent, 0);
    setCellNumber(`${p}utility_new`, v.utility, 0);
    setCellNumber(`${p}depr_new`, v.depr, 0);
    setCellNumber(`${p}otherSga_new`, v.otherSga, 0);
    setCellNumber(`${p}sgaTotal_new`, v.sgaTotal, 0);
    setCellNumber(`${p}op_new`, v.op, 0);
  }

  function writeTotals(storeCount) {
    const p = IDS.dstPrefix;

    for (const m of METRICS) {
      const newVal = parseCellNumber(`${p}${m}_new`);
      let sumStores = 0;
      for (let i = 1; i <= storeCount; i++) {
        sumStores += parseCellNumber(`${p}${m}_store${i}`);
      }
      const total = safeNumber(newVal, 0) + sumStores;
      setCellNumber(`${p}${m}_total`, total, 0);
    }
  }

  function clearTotals() {
    const p = IDS.dstPrefix;
    for (const m of METRICS) setText(`${p}${m}_total`, "");
  }

  function enforceTotalsVisibility() {
    if (!hasCalculated) clearTotals();
  }

  function clearUnusedStoreColsValues(fromIndex) {
    const p = IDS.dstPrefix;
    for (let i = fromIndex; i <= MAX_STORES; i++) {
      for (const m of METRICS) setText(`${p}${m}_store${i}`, "");
    }
  }

  // -----------------------------
  // 年度ヘッダ同期（10年目）
  // -----------------------------
  function extractYearFromText(text) {
    const s = String(text || "").trim();
    const m = s.match(/(20\d{2}|19\d{2})/);
    return m ? Number(m[1]) : null;
  }

  function updateYearTitle10() {
    const elTitle = document.getElementById("cb_year_title_10");
    if (!elTitle) return;

    const y1 = document.getElementById("hdr_year_y1");
    const baseYear = extractYearFromText(y1?.textContent);

    if (!baseYear) {
      elTitle.textContent = "10年目【開店10年目】";
      return;
    }

    const year10 = baseYear + 9;
    elTitle.textContent = `${year10}年度【開店10年目】`;
  }

  function bindYearTitle10Sync() {
    updateYearTitle10();

    const y1 = document.getElementById("hdr_year_y1");
    if (y1) {
      const mo = new MutationObserver(() => {
        updateYearTitle10();
      });
      mo.observe(y1, { childList: true, subtree: true, characterData: true });
    }

    const opening = document.getElementById("plannedOpeningDate");
    if (opening) {
      opening.addEventListener("change", updateYearTitle10);
      opening.addEventListener("input", updateYearTitle10);
    }
  }

  // -----------------------------
  // 表示連動
  // -----------------------------
  function applyTable10ColumnVisibility(storeCount) {
    const table = $(IDS.dstTable);
    if (!table) return;

    for (let i = 1; i <= MAX_STORES; i++) {
      const visible = i <= storeCount;
      const col = COL.storeStart + (i - 1);
      for (let r = 0; r < table.rows.length; r++) {
        showCell(getCellByRowCol(table, r, col), visible);
      }
    }

    const topRow = $(IDS.dstTopRow);
    if (topRow?.cells?.[1]) topRow.cells[1].colSpan = 2 + storeCount;

    const sectionCell = table.querySelector("th.section");
    if (sectionCell) sectionCell.colSpan = 3 + storeCount;
  }

  function syncStoreHeaderNamesToTable10() {
    for (let i = 1; i <= MAX_STORES; i++) {
      const name = getStoreName(i) || `${i}店舗目`;
      setText(`cb10_col_store${i}`, name);
    }
  }

  function bindDynamicInputSync() {
    document.addEventListener("input", (e) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      if (!t.id) return;

      if (/^cb_store_name_\d+$/.test(t.id)) {
        syncStoreHeaderNamesToTable10();
      }

      if (/^cb_store_(name|growth_rate|users_total|users_impact)_\d+$/.test(t.id)) {
        hasCalculated = false;
        clearTotals();
      }
    });

    const sel = $(IDS.storeCount);
    if (sel) {
      sel.addEventListener("change", () => {
        const count = getSelectedStoreCount();
        applyTable10ColumnVisibility(count);
        syncStoreHeaderNamesToTable10();
        if (count < MAX_STORES) clearUnusedStoreColsValues(count + 1);

        hasCalculated = false;
        clearTotals();
      });
    }

    const wrap = $(IDS.storeInputWrap);
    if (wrap) {
      const mo = new MutationObserver(() => {
        syncStoreHeaderNamesToTable10();
        applyTable10ColumnVisibility(getSelectedStoreCount());
        enforceTotalsVisibility();
      });
      mo.observe(wrap, { childList: true, subtree: true });
    }

    const table = $(IDS.dstTable);
    if (table) {
      const mo2 = new MutationObserver(() => {
        if (isApplying) return;
        enforceTotalsVisibility();
      });
      mo2.observe(table, { childList: true, subtree: true, characterData: true });
    }
  }

  // -----------------------------
  // 実行
  // -----------------------------
  async function applyCannibalTable10() {
    await ensureSettings();

    const storeCount = getSelectedStoreCount();

    applyTable10ColumnVisibility(storeCount);
    syncStoreHeaderNamesToTable10();

    // 新店列をPLの10年目確定値で上書き
    const newVals = readNewValuesFromPlYear10();
    writeNewValues(newVals);

    for (let i = 1; i <= storeCount; i++) {
      const v = await calcStoreYear10(i);
      writeStoreValues(i, v);
    }

    if (storeCount < MAX_STORES) {
      clearUnusedStoreColsValues(storeCount + 1);
    }

    writeTotals(storeCount);
    hasCalculated = true;
  }

  function validateDom() {
    const missing = [];
    const must = [IDS.dstTable, IDS.btnApply, IDS.storeCount, IDS.storeInputWrap];
    for (const id of must) if (!$(id)) missing.push(`#${id}`);
    if (missing.length) console.warn("[cannibalTable10] 不足DOM:", missing.join(", "));
  }

  function bindEvents() {
    const btn = $(IDS.btnApply);
    if (!btn) {
      console.warn("[cannibalTable10] 計算ボタンが見つかりません:", IDS.btnApply);
      return;
    }

    btn.addEventListener("click", async () => {
      if (isApplying) return;
      isApplying = true;
      try {
        try { window.salesCalc?.recalc?.(); } catch (_) {}
        await applyCannibalTable10();
      } catch (e) {
        console.error("[cannibalTable10] apply error:", e);
        alert(`cannibalTable10 の計算でエラーが発生しました。\n${e?.message || e}`);
      } finally {
        isApplying = false;
      }
    });
  }

  function init() {
    validateDom();
    bindEvents();
    bindDynamicInputSync();
    bindYearTitle10Sync();

    applyTable10ColumnVisibility(getSelectedStoreCount());
    syncStoreHeaderNamesToTable10();

    hasCalculated = false;
    clearTotals();

    window.applyCannibalTable10 = applyCannibalTable10;
    window.syncCannibalTable10Headers = syncStoreHeaderNamesToTable10;
    window.updateCannibalYearTitle10 = updateYearTitle10;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();