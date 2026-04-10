// ./js/cannibalTable5.js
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

    // 出力先: 5年目
    dstPrefix: "cb5_",
    dstTable: "cannibalPlTable5",
    dstTopRow: "cbHdrTopRow5",
    dstLabelsRow: "cbHdrLabelsRow5",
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

  // 追加: ボタン計算完了まで total を表示させない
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

  // D15 店舗利用会員影響度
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

  // 5年目:
  // L = D*(1-impact)
  // T = L*(g^2)
  // AB = T*(g^2) = D*(1-impact)*(g^4)
  function calcYear5BaseValue(baseValue, impactRatio, growthFactor) {
    const remain = 1 - impactRatio;
    const l = baseValue * remain;
    const t = l * (growthFactor ** 2);
    const ab = t * (growthFactor ** 2);
    return ab;
  }

  async function calcStoreYear5(i) {
    const growth = getGrowthFactor(i);
    const impact = getImpactRatio(i);

    const storeName = getStoreName(i);
    const shop = await fetchShopByStoreName(storeName);
    const registerPattern = shop?.registerPattern || "";
    const hourlyWage = safeNumber(shop?.hourlyWage, 0);

    const base = readBaseFromCbAdjusted(i);

    const avgDaily = calcYear5BaseValue(base.avgDaily, impact, growth);
    const sales = calcYear5BaseValue(base.sales, impact, growth);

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

  // 追加: 未計算中はtotalを強制空表示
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
  // 年度ヘッダ同期（5年目）
  // -----------------------------
  function extractYearFromText(text) {
    const s = String(text || "").trim();
    // "2026年", "2026年度", "1年目（2026年）" 等から4桁年を抽出
    const m = s.match(/(20\d{2}|19\d{2})/);
    return m ? Number(m[1]) : null;
  }

  function updateYearTitle5() {
    const elTitle = document.getElementById("cb_year_title_5");
    if (!elTitle) return;

    // 基準: 1年目ヘッダ
    const y1 = document.getElementById("hdr_year_y1");
    const baseYear = extractYearFromText(y1?.textContent);

    if (!baseYear) {
      elTitle.textContent = "5年目【開店5年目】";
      return;
    }

    const year5 = baseYear + 4; // 1年目→5年目
    elTitle.textContent = `${year5}年度【開店5年目】`;
  }

  function bindYearTitle5Sync() {
    // 初回反映
    updateYearTitle5();

    // 1年目ヘッダ変更に追従
    const y1 = document.getElementById("hdr_year_y1");
    if (y1) {
      const mo = new MutationObserver(() => {
        updateYearTitle5();
      });
      mo.observe(y1, { childList: true, subtree: true, characterData: true });
    }

    // 念のため開店日変更にも追従
    const opening = document.getElementById("plannedOpeningDate");
    if (opening) {
      opening.addEventListener("change", updateYearTitle5);
      opening.addEventListener("input", updateYearTitle5);
    }
  }


  // -----------------------------
  // 表示連動
  // -----------------------------
  function applyTable5ColumnVisibility(storeCount) {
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

  function syncStoreHeaderNamesToTable5() {
    for (let i = 1; i <= MAX_STORES; i++) {
      const name = getStoreName(i) || `${i}店舗目`;
      setText(`cb5_col_store${i}`, name);
    }
  }

  function bindDynamicInputSync() {
    document.addEventListener("input", (e) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      if (!t.id) return;

      if (/^cb_store_name_\d+$/.test(t.id)) syncStoreHeaderNamesToTable5();

      if (/^cb_store_(name|growth_rate|users_total|users_impact)_\d+$/.test(t.id)) {
        hasCalculated = false;
        clearTotals();
      }
    });

    const sel = $(IDS.storeCount);
    if (sel) {
      sel.addEventListener("change", () => {
        const count = getSelectedStoreCount();
        applyTable5ColumnVisibility(count);
        syncStoreHeaderNamesToTable5();
        if (count < MAX_STORES) clearUnusedStoreColsValues(count + 1);

        hasCalculated = false;
        clearTotals();
      });
    }

    const wrap = $(IDS.storeInputWrap);
    if (wrap) {
      const mo = new MutationObserver(() => {
        syncStoreHeaderNamesToTable5();
        applyTable5ColumnVisibility(getSelectedStoreCount());

        // 他処理がtotalを書いても未計算なら消す
        enforceTotalsVisibility();
      });
      mo.observe(wrap, { childList: true, subtree: true });
    }

    // テーブル自体も監視（text更新の書き戻し対策）
    const table = $(IDS.dstTable);
    if (table) {
      const mo2 = new MutationObserver(() => {
        enforceTotalsVisibility();
      });
      mo2.observe(table, { childList: true, subtree: true, characterData: true });
    }
  }

  // -----------------------------
  // 実行
  // -----------------------------
  async function applyCannibalTable5() {
    await ensureSettings();

    const storeCount = getSelectedStoreCount();

    applyTable5ColumnVisibility(storeCount);
    syncStoreHeaderNamesToTable5();

    for (let i = 1; i <= storeCount; i++) {
      const v = await calcStoreYear5(i);
      writeStoreValues(i, v);
    }

    if (storeCount < MAX_STORES) {
      clearUnusedStoreColsValues(storeCount + 1);
    }

    writeTotals(storeCount);
    hasCalculated = true; // ボタン計算完了後のみ表示許可
  }

  function validateDom() {
    const missing = [];
    const must = [IDS.dstTable, IDS.btnApply, IDS.storeCount, IDS.storeInputWrap];
    for (const id of must) if (!$(id)) missing.push(`#${id}`);
    if (missing.length) console.warn("[cannibalTable5] 不足DOM:", missing.join(", "));
  }

  function bindEvents() {
    const btn = $(IDS.btnApply);
    if (!btn) {
      console.warn("[cannibalTable5] 計算ボタンが見つかりません:", IDS.btnApply);
      return;
    }

    btn.addEventListener("click", async () => {
      if (isApplying) return;
      isApplying = true;
      try {
        try { window.salesCalc?.recalc?.(); } catch (_) {}
        await applyCannibalTable5();
      } catch (e) {
        console.error("[cannibalTable5] apply error:", e);
        alert(`cannibalTable5 の計算でエラーが発生しました。\n${e?.message || e}`);
      } finally {
        isApplying = false;
      }
    });
  }

  function init() {
    validateDom();
    bindEvents();
    bindDynamicInputSync();
    bindYearTitle5Sync();

    applyTable5ColumnVisibility(getSelectedStoreCount());
    syncStoreHeaderNamesToTable5();

    hasCalculated = false;
    clearTotals();

    window.applyCannibalTable5 = applyCannibalTable5;
    window.syncCannibalTable5Headers = syncStoreHeaderNamesToTable5;
    window.updateCannibalYearTitle5 = updateYearTitle5;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
