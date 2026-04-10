// ./js/cannibalTable1.js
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

    // 参照元
    srcPrefix: "cb_",
    // 出力先
    dstPrefix: "cb1_",

    dstTable: "cannibalPlTable1",
    dstTopRow: "cbHdrTopRow1",
    dstLabelsRow: "cbHdrLabelsRow1",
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

  // table1列定義
  // 0:項目, 1:合計, 2:新店, 3:store1 ... 7:store5
  const COL = { storeStart: 3 };

  const $ = (id) => document.getElementById(id);

  // cache
  const shopCacheByName = new Map();
  let gpTableCache = null;
  let laborSettingsCache = null;
  let otherCoefCache = null;

  let isApplying = false;

  // カニバリ計算ボタン押下まで結果表示しない
  let hasCalculated = false;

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

  // 年次値 -> 単月値（営業日数ベース）
  function monthlyByOperatingDays(v, operatingDays) {
    if (v == null) return null;
    const num = Number(v);
    if (!Number.isFinite(num)) return null;

    const days = Number(operatingDays);

    if (Number.isFinite(days) && days > 0) {
      if (days === 365) return num / 12;
      return (num / days) * 30;
    }
    return num / 12;
  }

  // salesCalc.js と同じ営業日定義（3月始まり）
  const FISCAL_MONTH_DAYS = new Map([
    [3, 31], [4, 30], [5, 31], [6, 30], [7, 31], [8, 31],
    [9, 30], [10, 31], [11, 30], [12, 31], [1, 31], [2, 28],
  ]);

  function getPlRowsSafe() {
    const rows = window.__plRows;
    return Array.isArray(rows) ? rows : [];
  }

  function idxFromCell(cellNo) {
    return cellNo - 2;
  }

  function toExcelFiscalMonthNo(month) {
    const m = Number(month);
    if (!Number.isFinite(m) || m < 1 || m > 12) return 3;
    if (m === 1) return 13;
    if (m === 2) return 14;
    return m;
  }

  function getExcelRangesFromOpenMonth(openMonth) {
    const mNo = toExcelFiscalMonthNo(openMonth);

    const y1_end   = idxFromCell(16 - mNo);
    const y2_start = idxFromCell(17 - mNo);
    const y2_end   = idxFromCell(28 - mNo);
    const y3_start = idxFromCell(29 - mNo);
    const y3_end   = idxFromCell(40 - mNo);
    const y4_start = idxFromCell(41 - mNo);
    const y4_end   = idxFromCell(52 - mNo);
    const y5_start = idxFromCell(53 - mNo);
    const y10_end  = idxFromCell(121);

    return {
      y1: { s: 0,        e: y1_end   },
      y2: { s: y2_start, e: y2_end   },
      y3: { s: y3_start, e: y3_end   },
      y4: { s: y4_start, e: y4_end   },
      y5plus: { s: y5_start, e: y10_end },
      y10: { s: 0, e: y10_end },
    };
  }

  function clampRange(range, len) {
    let s = Number(range?.s);
    let e = Number(range?.e);
    if (!Number.isFinite(s) || !Number.isFinite(e) || len <= 0) return null;
    s = Math.max(0, Math.min(len - 1, s));
    e = Math.max(0, Math.min(len - 1, e));
    if (e < s) return null;
    return { s, e };
  }

  function calcNewMetricsFromRows(rows, range) {
    const rg = clampRange(range, rows.length);
    if (!rg) return { avgDaily: 0, sales: 0 };

    let sumSales = 0;
    let sumDays = 0;
    let months = 0;

    for (let i = rg.s; i <= rg.e; i++) {
      const r = rows[i] || {};
      const m = Number(r.month);
      const mdays = FISCAL_MONTH_DAYS.get(m) ?? 30;
      const frac = Number.isFinite(Number(r.fraction)) ? Number(r.fraction) : 1;

      const monthlySales = Number(r.monthlySales || 0);
      sumSales += monthlySales;
      sumDays += mdays * frac;
      months += frac;
    }

    const avgDaily = sumDays > 0 ? (sumSales / sumDays) : 0;
    const salesMonthlyAvg = months > 0 ? (sumSales / months) : 0;

    return { avgDaily, sales: salesMonthlyAvg };
  }

  function getOpenMonthFromInput() {
    const v = String(document.getElementById("plannedOpeningDate")?.value || "").trim();
    const m = v.match(/^(\d{4})[\/\-](\d{1,2})(?:[\/\-](\d{1,2}))?/);
    if (m) return Number(m[2]);
    const n = Number(v);
    if (Number.isFinite(n) && n >= 1 && n <= 12) return n;
    return 3;
  }

  function summaryBucketKey(yearKey) {
    return yearKey === "total" ? "y10total" : yearKey;
  }

  function summaryDomId(prefix, yearKey) {
    return yearKey === "total" ? `${prefix}_total` : `${prefix}_${yearKey}`;
  }

  function getSummaryValue(globalName, prefix, yearKey) {
    const key = summaryBucketKey(yearKey);
    const obj = window[globalName];
    const fromGlobal = Number(obj?.[key]);
    if (Number.isFinite(fromGlobal)) return fromGlobal;

    const id = summaryDomId(prefix, yearKey);
    const el = $(id);
    if (el) {
      const v = toNumber(el.textContent);
      if (Number.isFinite(v)) return v;
    }

    return NaN;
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
    const arr = Object.values(map)
      .map((x) => ({
        min: safeNumber(x?.min, -Infinity),
        max: safeNumber(x?.max, Infinity),
        hours: x?.hours || {},
      }))
      .sort((a, b) => a.min - b.min);

    const hit = arr.find((r) => avgDaily >= r.min && avgDaily <= r.max);
    if (!hit) return 0;

    return safeNumber(hit.hours?.[registerPattern], 0);
  }

  function readBaseFromCbAdjusted(i, operatingDays) {
    const p = IDS.srcPrefix;

    const srcAvgDaily = parseCellNumber(`${p}avgDaily_store${i}`);
    const srcSales = parseCellNumber(`${p}sales_store${i}`);
    const srcRent = parseCellNumber(`${p}rent_store${i}`);
    const srcUtility = parseCellNumber(`${p}utility_store${i}`);
    const srcDepr = parseCellNumber(`${p}depr_store${i}`);

    return {
      avgDaily: srcAvgDaily,
      sales: srcSales,
      rent: srcRent,
      utility: srcUtility,
      depr: srcDepr,
    };
  }

  /**
   * 新店列は PL の確定値を優先して反映
   * yearKey: y1 / y2 / y3 / y4 / y5plus / total
   */
  function readBaseNewFromPlByYearKey(yearKey) {
    const rows = getPlRowsSafe();
    const openMonth = getOpenMonthFromInput();
    const ranges = getExcelRangesFromOpenMonth(openMonth);
    const range = ranges[yearKey] || ranges.y1;

    const rowsMetrics = rows.length ? calcNewMetricsFromRows(rows, range) : { avgDaily: NaN, sales: NaN };

    const p = IDS.srcPrefix;
    const fallback = {
      avgDaily: parseCellNumber(`${p}avgDaily_new`),
      sales: parseCellNumber(`${p}sales_new`),
      gp: parseCellNumber(`${p}gp_new`),
      labor: parseCellNumber(`${p}labor_new`),
      rent: parseCellNumber(`${p}rent_new`),
      utility: parseCellNumber(`${p}utility_new`),
      depr: parseCellNumber(`${p}depr_new`),
      otherSga: parseCellNumber(`${p}otherSga_new`),
      sgaTotal: parseCellNumber(`${p}sgaTotal_new`),
      op: parseCellNumber(`${p}op_new`),
    };

    const avgDaily = pickFinite(
      getSummaryValue("__daily10yExcel", "daily10y", yearKey),
      rowsMetrics.avgDaily,
      fallback.avgDaily
    );

    const sales = pickFinite(
      getSummaryValue("__sales10yExcel", "sales10y", yearKey),
      rowsMetrics.sales,
      fallback.sales
    );

    const gp = pickFinite(
      getSummaryValue("__gp10yExcel", "gp10y", yearKey),
      fallback.gp
    );

    const labor = pickFinite(
      getSummaryValue("__labor10yExcel", "labor10y", yearKey),
      fallback.labor
    );

    const rent = pickFinite(
      getSummaryValue("__rent10yExcel", "rent10y", yearKey),
      fallback.rent
    );

    const utility = pickFinite(
      getSummaryValue("__utility10yExcel", "utility10y", yearKey),
      fallback.utility
    );

    const deprTotalGlobal = getSummaryValue("__deprTotal10yExcel", "deprtotal10y", yearKey);
    const depr10 = getSummaryValue("__depr10yExcel", "depr10y", yearKey);
    const depr20 = getSummaryValue("__depr20yExcel", "depr20y", yearKey);

    const depr = pickFinite(
      deprTotalGlobal,
      (Number.isFinite(depr10) || Number.isFinite(depr20)) ? safeNumber(depr10, 0) + safeNumber(depr20, 0) : NaN,
      fallback.depr
    );

    const sgaTotal = pickFinite(
      getSummaryValue("__sgaTotal10yExcel", "sgatotal10y", yearKey),
      fallback.sgaTotal
    );

    const op = pickFinite(
      getSummaryValue("__storeOp10yExcel", "storeop10y", yearKey),
      fallback.op
    );

    const otherSgaDerived = (
      Number.isFinite(sgaTotal) &&
      Number.isFinite(labor) &&
      Number.isFinite(rent) &&
      Number.isFinite(utility) &&
      Number.isFinite(depr)
    )
      ? (sgaTotal - labor - rent - utility - depr)
      : NaN;

    const otherSga = pickFinite(otherSgaDerived, fallback.otherSga);
    const opResolved = pickFinite(
      op,
      (Number.isFinite(gp) && Number.isFinite(sgaTotal)) ? (gp - sgaTotal) : NaN,
      fallback.op
    );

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
      op: safeNumber(opResolved, 0),
    };
  }

  async function calcStoreYear1(i) {
    const storeName = getStoreName(i);
    const shop = await fetchShopByStoreName(storeName);

    const registerPattern = shop?.registerPattern || "";
    const hourlyWage = safeNumber(shop?.hourlyWage, 0);
    const operatingDays = safeNumber(shop?.operatingDays, 0);

    const base = readBaseFromCbAdjusted(i, operatingDays);

    const ratio = getImpactRatio(i);
    const keep = 1 - ratio;

    const avgDaily = base.avgDaily * keep;
    const sales = base.sales * keep;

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

  function writeNewValuesFromBase(baseNew) {
    const p = IDS.dstPrefix;
    setCellNumber(`${p}avgDaily_new`, baseNew.avgDaily, 0);
    setCellNumber(`${p}sales_new`, baseNew.sales, 0);
    setCellNumber(`${p}gp_new`, baseNew.gp, 0);
    setCellNumber(`${p}labor_new`, baseNew.labor, 0);
    setCellNumber(`${p}rent_new`, baseNew.rent, 0);
    setCellNumber(`${p}utility_new`, baseNew.utility, 0);
    setCellNumber(`${p}depr_new`, baseNew.depr, 0);
    setCellNumber(`${p}otherSga_new`, baseNew.otherSga, 0);
    setCellNumber(`${p}sgaTotal_new`, baseNew.sgaTotal, 0);
    setCellNumber(`${p}op_new`, baseNew.op, 0);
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
    for (const m of METRICS) {
      setText(`${p}${m}_total`, "");
    }
  }

  function clearUnusedStoreColsValues(fromIndex) {
    const p = IDS.dstPrefix;
    for (let i = fromIndex; i <= MAX_STORES; i++) {
      for (const m of METRICS) setText(`${p}${m}_store${i}`, "");
    }
  }

  function clearAllStoreColsValues() {
    clearUnusedStoreColsValues(1);
  }

  function enforceResultVisibility() {
    if (!hasCalculated) {
      clearAllStoreColsValues();
      clearTotals();
    }
  }

  // -----------------------------
  // 年度ヘッダ同期（1年目）
  // -----------------------------
  function extractYearFromHdrY1Text(text) {
    const s = String(text || "").trim();
    const m = s.match(/(20\d{2}|19\d{2})/);
    return m ? Number(m[1]) : null;
  }

  function updateTopYearHeaderFromHdrY1() {
    const y1 = document.getElementById("hdr_year_y1");
    const explicitTitleEl = document.getElementById("cb_year_title_1");
    const topRow = $(IDS.dstTopRow);
    const rowTitleCell =
      (topRow && topRow.cells && topRow.cells[1]) ? topRow.cells[1] : null;

    if (!explicitTitleEl && !rowTitleCell) return;

    const baseYear = extractYearFromHdrY1Text(y1?.textContent);
    const text = baseYear
      ? `${baseYear}年度【開店年度】`
      : "1年目【開店年度】";

    if (explicitTitleEl) explicitTitleEl.textContent = text;
    if (rowTitleCell && rowTitleCell !== explicitTitleEl) rowTitleCell.textContent = text;
  }

  function bindYearHeaderSync() {
    updateTopYearHeaderFromHdrY1();

    const y1 = document.getElementById("hdr_year_y1");
    if (y1) {
      const mo = new MutationObserver(() => {
        updateTopYearHeaderFromHdrY1();
      });
      mo.observe(y1, { childList: true, characterData: true, subtree: true });
    }

    const opening = document.getElementById("plannedOpeningDate");
    if (opening) {
      opening.addEventListener("change", updateTopYearHeaderFromHdrY1);
      opening.addEventListener("input", updateTopYearHeaderFromHdrY1);
    }
  }

  // -----------------------------
  // 連動: 表示/ヘッダ
  // -----------------------------
  function applyTable1ColumnVisibility(storeCount) {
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
    if (topRow?.cells?.[1]) {
      topRow.cells[1].colSpan = 2 + storeCount;
    }

    const sectionCell = table.querySelector("th.section");
    if (sectionCell) {
      sectionCell.colSpan = 3 + storeCount;
    }
  }

  function syncStoreHeaderNamesToTable1() {
    for (let i = 1; i <= MAX_STORES; i++) {
      const name = getStoreName(i) || `${i}店舗目`;
      setText(`cb1_col_store${i}`, name);
    }
  }

  function bindDynamicInputSync() {
    document.addEventListener("input", (e) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      if (!t.id) return;

      if (/^cb_store_name_\d+$/.test(t.id)) {
        syncStoreHeaderNamesToTable1();
      }

      if (/^cb_store_(name|users_total|users_impact)_\d+$/.test(t.id)) {
        hasCalculated = false;
        enforceResultVisibility();
      }
    });

    const sel = $(IDS.storeCount);
    if (sel) {
      sel.addEventListener("change", () => {
        const count = getSelectedStoreCount();
        applyTable1ColumnVisibility(count);
        syncStoreHeaderNamesToTable1();

        if (count < MAX_STORES) clearUnusedStoreColsValues(count + 1);

        hasCalculated = false;
        enforceResultVisibility();
      });
    }

    const wrap = $("cbStoreInputContainer");
    if (wrap) {
      const mo = new MutationObserver(() => {
        syncStoreHeaderNamesToTable1();
        applyTable1ColumnVisibility(getSelectedStoreCount());
        enforceResultVisibility();
      });
      mo.observe(wrap, { childList: true, subtree: true });
    }

    const table = $(IDS.dstTable);
    if (table) {
      const mo2 = new MutationObserver(() => {
        if (isApplying) return;
        enforceResultVisibility();
      });
      mo2.observe(table, { childList: true, subtree: true, characterData: true });
    }
  }

  // -----------------------------
  // 実行
  // -----------------------------
  async function applyCannibalTable1(mode = "storesOnly") {
    await ensureSettings();

    const storeCount = getSelectedStoreCount();

    applyTable1ColumnVisibility(storeCount);
    syncStoreHeaderNamesToTable1();

    if (mode !== "withTotal") {
      hasCalculated = false;
      enforceResultVisibility();
      return;
    }

    hasCalculated = true;

    try {
      // 新店列はPLの確定値を優先して反映
      const baseNew = readBaseNewFromPlByYearKey("y1");
      writeNewValuesFromBase(baseNew);

      for (let i = 1; i <= storeCount; i++) {
        const v = await calcStoreYear1(i);
        writeStoreValues(i, v);
      }

      if (storeCount < MAX_STORES) {
        clearUnusedStoreColsValues(storeCount + 1);
      }

      writeTotals(storeCount);
    } catch (e) {
      hasCalculated = false;
      enforceResultVisibility();
      throw e;
    }
  }

  function validateDom() {
    const missing = [];
    const must = [IDS.dstTable, IDS.btnApply, IDS.storeCount, "cbStoreInputContainer"];
    for (const id of must) if (!$(id)) missing.push(`#${id}`);
    if (missing.length) console.warn("[cannibalTable1] 不足DOM:", missing.join(", "));
  }

  function bindEvents() {
    const btnApply = $(IDS.btnApply);
    if (!btnApply) {
      console.warn("[cannibalTable1] 計算ボタンが見つかりません:", IDS.btnApply);
      return;
    }

    btnApply.addEventListener("click", async () => {
      if (isApplying) return;
      isApplying = true;
      try {
        try { window.salesCalc?.recalc?.(); } catch (_) {}

        await applyCannibalTable1("withTotal");
      } catch (e) {
        console.error("[cannibalTable1] apply error:", e);
        alert(`cannibalTable1 の計算でエラーが発生しました。\n${e?.message || e}`);
      } finally {
        isApplying = false;
      }
    });

    const btnCalc = document.getElementById("btnCalc");
    if (btnCalc) {
      btnCalc.addEventListener("click", () => {
        hasCalculated = false;
        enforceResultVisibility();
      });
    }

    document.addEventListener("salescalc:updated", () => {
      hasCalculated = false;
      enforceResultVisibility();
    });
  }

  function init() {
    validateDom();
    bindEvents();
    bindDynamicInputSync();
    bindYearHeaderSync();

    applyTable1ColumnVisibility(getSelectedStoreCount());
    syncStoreHeaderNamesToTable1();

    hasCalculated = false;
    enforceResultVisibility();

    window.applyCannibalTable1 = applyCannibalTable1;
    window.syncCannibalTable1Headers = syncStoreHeaderNamesToTable1;
    window.updateCannibalTopYearHeader = updateTopYearHeaderFromHdrY1;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();