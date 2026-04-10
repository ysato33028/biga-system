// ./js/utilityCostCalc.js（水道光熱費）丸ごと差し替え
// ※ESM: HTML側は <script type="module" src="./js/utilityCostCalc.js"></script>

import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

(() => {
  "use strict";

  // ==========================
  // Firebase
  // ==========================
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

  // ==========================
  // DEFAULT（固定値）
  // ==========================
  const DEFAULT = {
    baseByFreezerSheets: {
      9: 377.629059701023,
      15: 422.321918065775,
      18: 494.055640916561,
      24: 586.436430893767,
    },
    seasonIndexByMonth: {
      12: 0.864900242465844,
      1: 0.985517105161231,
      2: 1.07219293291376,
      3: 0.816832252712985,
      4: 0.897729494226695,
      5: 0.871908733290504,
      6: 0.893842957312258,
      7: 1.04181917735945,
      8: 1.22152235236985,
      9: 1.19953676398901,
      10: 1.15224849592278,
      11: 0.981949492275629,
    },
  };

  let baseByFreezerSheets = structuredClone(DEFAULT.baseByFreezerSheets);
  let seasonIndexByMonth = structuredClone(DEFAULT.seasonIndexByMonth);

  // ==========================
  // Firestore ロード（once）
  // ==========================
  async function loadUtilitySettingsOnce() {
    try {
      const ref = doc(db, "settings", "utilityCostSettings");
      const snap = await getDoc(ref);
      if (!snap.exists()) return { ok: false, reason: "doc not exists" };
      return { ok: true, data: snap.data() || {} };
    } catch (e) {
      return { ok: false, reason: e?.message || String(e) };
    }
  }

  const utilitySettingsReady = (async () => {
    const res = await loadUtilitySettingsOnce();
    window.__utilitySettings = res.ok
      ? { source: "firestore", ...res.data }
      : { source: "default", reason: res.reason };
    return window.__utilitySettings;
  })();

  function normalizeMapNumberKeys(obj) {
    const out = {};
    if (!obj || typeof obj !== "object") return out;
    for (const [k, v] of Object.entries(obj)) out[Number(k)] = v;
    return out;
  }

  async function ensureUtilitySettingsLoaded() {
    const s = await utilitySettingsReady;
    const data = s && s.source === "firestore" ? s : null;
    if (!data) return;

    const baseFs = normalizeMapNumberKeys(data.baseByFreezerSheets);
    for (const k of Object.keys(DEFAULT.baseByFreezerSheets).map(Number)) {
      const v = Number(baseFs[k]);
      if (Number.isFinite(v)) baseByFreezerSheets[k] = v;
    }

    const seasonFs = normalizeMapNumberKeys(data.seasonIndexByMonth);
    for (let m = 1; m <= 12; m++) {
      const v = Number(seasonFs[m]);
      if (Number.isFinite(v)) seasonIndexByMonth[m] = v;
    }
  }

  // ==========================
  // 表示・共通
  // ==========================
  function fmtInt(x) {
    const fn = window.salesCalc?.fmtInt;
    if (typeof fn === "function") return fn(x);
    return Math.round(Number(x || 0)).toLocaleString();
  }

  function fmtNum3(x) {
    const fn = window.salesCalc?.fmtDaily3;
    if (typeof fn === "function") return fn(x);
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: 3,
      maximumFractionDigits: 3,
    }).format(Number(x || 0));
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

  function safeDiv(a, b) {
    return (Number.isFinite(a) && Number.isFinite(b) && b !== 0) ? (a / b) : 0;
  }

  function getSettingsFromUI() {
    const raw = document.getElementById("freezer-sheets")?.value;
    const sheets = Number(raw);
    const freezerSheets = Number.isFinite(sheets) ? sheets : 15;
    return { freezerSheets };
  }

  // ==========================
  // 開店日・年度計算ヘルパー
  // ==========================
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
    const s = normalizeDateText(input);
    const ymd = parseYmd(s);
    if (ymd) return ymd;

    const n = Number(s);
    if (Number.isFinite(n) && n >= 1 && n <= 12) {
      const now = new Date();
      return { year: now.getFullYear(), month: n, day: 1 };
    }

    throw new Error(`開店日フォーマット不正: ${input}`);
  }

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

  function resolveOpenInfoSafe() {
    try {
      if (typeof window.salesCalc?.getResolvedOpenInfo === "function") {
        return window.salesCalc.getResolvedOpenInfo();
      }
    } catch (_) {}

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
    if (basicInfoDomValue) return parseOpenInputSafe(basicInfoDomValue);

    const globalCandidates = [
      window.basicInfoData?.openDate,
      window.currentBasicInfo?.openDate,
      window.storeBasicInfo?.openDate,
      window.selectedStoreData?.openDate,
      window.spotData?.openDate,
    ];

    for (const v of globalCandidates) {
      if (String(v || "").trim()) {
        return parseOpenInputSafe(String(v).trim());
      }
    }

    const planned = String(document.getElementById("plannedOpeningDate")?.value || "").trim();
    if (planned) return parseOpenInputSafe(planned);

    throw new Error("開店日が取得できません。basicInfo.js の openDate もしくは plannedOpeningDate を確認してください。");
  }

  function fiscalYearOf(y, m) {
    return (m >= 3) ? y : (y - 1);
  }

  function nextYM(y, m) {
    let yy = y, mm = m + 1;
    if (mm > 12) { mm = 1; yy += 1; }
    return { year: yy, month: mm };
  }

  // ==========================
  // 月別（PL表へ反映）
  // 重要:
  // - 初月の残日数係数は廃止
  // - 毎月フル月額で計算
  // ==========================
  function calcUtilityK(row, settings) {
    const month = Number(row?.month);

    const base = Number(baseByFreezerSheets[settings.freezerSheets]);
    if (!Number.isFinite(base)) throw new Error(`冷凍枚数が不正: ${settings.freezerSheets}`);

    const season = Number(seasonIndexByMonth[month]);
    if (!Number.isFinite(season)) throw new Error(`季節指数が未定義: month=${month}`);

    const utilityK = base * season; // 千円
    return {
      utilityK,
      base,
      season,
      month,
      freezerSheets: settings.freezerSheets,
      appliedMonthWeight: 1,
      ignoredFraction: Number(row?.fraction ?? 1)
    };
  }

  // 旧ロジック比較用（初月fractionを掛ける）
  function calcUtilityKLegacy(row, settings) {
    const month = Number(row?.month);

    const base = Number(baseByFreezerSheets[settings.freezerSheets]);
    const season = Number(seasonIndexByMonth[month]);
    const fraction = Number(row?.fraction ?? 1);

    if (!Number.isFinite(base) || !Number.isFinite(season)) {
      return {
        utilityK: 0,
        base: 0,
        season: 0,
        fraction: 1,
        month
      };
    }

    return {
      utilityK: base * season * fraction,
      base,
      season,
      fraction,
      month
    };
  }

  function writeToPL(results) {
    const tbody = document.getElementById("plBody");
    if (!tbody) return;

    const trs = Array.from(tbody.querySelectorAll("tr"));
    trs.forEach((tr, i) => {
      const td = tr.querySelector('td[data-col="utility"]');
      if (!td) return;
      td.classList.add("mono");
      td.textContent = fmtNum3(results[i]?.utilityK ?? 0);
      td.dataset.raw = String(results[i]?.utilityK ?? 0);
    });
  }

  // ==========================
  // Excel 10年区分（平均月次）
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

  /**
   * utility 初年度は Excel 式:
   * =SUM(PL!$I2:INDIRECT("PL!$I"&(16-入力!$AT$1)))/(15-入力!$AT$1)
   *
   * つまり
   *   初年度合計 / 初年度対象月数
   *
   * monthCountY1 = y1_end + 1 = 15 - mNo
   */
  function resolveUtilityInitialYearMeta(plRows, key) {
    const y1End = Number(key?.ranges?.y1_end);
    const mNo = Number(key?.mNo);

    const pickedRows = (
      Number.isFinite(y1End) &&
      y1End >= 0 &&
      Array.isArray(plRows)
    ) ? plRows.slice(0, y1End + 1) : [];

    const monthCountFromRows = pickedRows.length;
    const monthCountFromExcel = Number.isFinite(mNo) ? (15 - mNo) : NaN;

    const monthCount = Number.isFinite(monthCountFromExcel) && monthCountFromExcel > 0
      ? monthCountFromExcel
      : monthCountFromRows;

    const initialFraction = Number(plRows?.[0]?.fraction ?? key?.initialFraction ?? 1);
    const legacyDenom = Number.isFinite(y1End) && Number.isFinite(initialFraction)
      ? (y1End + initialFraction)
      : NaN;

    let openInfo = null;
    try {
      openInfo = resolveOpenInfoSafe();
    } catch (_) {
      openInfo = null;
    }

    return {
      openInfo,
      y1End,
      pickedRows,
      monthCount,
      monthCountFromRows,
      monthCountFromExcel,
      initialFraction,
      legacyDenom
    };
  }

  function computeUtility10yExcel(monthlyK, sales10yKey, plRows, settings) {
    const key = sales10yKey;
    if (!key?.ranges) return null;

    const { ranges } = key;
    const mNo = Number(key.mNo);
    if (!Number.isFinite(mNo)) return null;

    const sumY1 = sumArr(monthlyK, 0, ranges.y1_end);
    const sumY2 = sumArr(monthlyK, ranges.y2_start, ranges.y2_end);
    const sumY3 = sumArr(monthlyK, ranges.y3_start, ranges.y3_end);
    const sumY4 = sumArr(monthlyK, ranges.y4_start, ranges.y4_end);
    const sumY5 = sumArr(monthlyK, ranges.y5_start, ranges.y10_end);
    const sum10 = sumArr(monthlyK, 0, ranges.y10_end);

    const initialMeta = resolveUtilityInitialYearMeta(plRows, key);

    const legacyMonthly = (Array.isArray(plRows) ? plRows : []).map((r) => calcUtilityKLegacy(r, settings).utilityK);
    const legacySumY1 = sumArr(legacyMonthly, 0, ranges.y1_end);

    // 初年度だけ Excel 式どおり「対象月数」で割る
    const denomY1 = initialMeta.monthCount;
    const legacyDenomY1 = initialMeta.legacyDenom;

    const denomY2 = 12;
    const denomY3 = 12;
    const denomY4 = 12;
    const denomY5 = (12 * 6 - 3 + mNo);
    const denom10 = 119.5;

    const currentY1 = safeDiv(sumY1, denomY1);
    const legacyY1 = safeDiv(legacySumY1, legacyDenomY1);

    return {
      y1: currentY1,
      y2: safeDiv(sumY2, denomY2),
      y3: safeDiv(sumY3, denomY3),
      y4: safeDiv(sumY4, denomY4),
      y5plus: safeDiv(sumY5, denomY5),
      y10total: safeDiv(sum10, denom10),

      debug: {
        openInfo: initialMeta.openInfo,
        y1End: initialMeta.y1End,
        pickedRows: initialMeta.pickedRows.map((r, idx) => {
          const legacy = calcUtilityKLegacy(r, settings);
          const current = calcUtilityK(r, settings);
          return {
            rowIndex: idx,
            ymLabel: r?.ymLabel ?? "",
            month: Number(r?.month ?? 0),
            fraction: Number(r?.fraction ?? 1),
            currentUtilityK: Number(current.utilityK ?? 0),
            legacyUtilityK: Number(legacy.utilityK ?? 0)
          };
        }),
        monthCount: initialMeta.monthCount,
        monthCountFromRows: initialMeta.monthCountFromRows,
        monthCountFromExcel: initialMeta.monthCountFromExcel,
        initialFraction: initialMeta.initialFraction,
        sums: {
          currentSumY1: sumY1,
          legacySumY1,
          sumY2,
          sumY3,
          sumY4,
          sumY5,
          sum10
        },
        denoms: {
          denomY1,
          legacyDenomY1,
          denomY2,
          denomY3,
          denomY4,
          denomY5,
          denom10
        },
        currentResultY1: currentY1,
        legacyResultY1: legacyY1,
        y1Rule: 'Excel: SUM(I2:I(16-AT1)) / (15-AT1)',
        keySnapshot: {
          mNo: key?.mNo,
          salesDenomY1: key?.salesDenomY1,
          elapsedDaysY1: key?.elapsedDaysY1,
          monthCountY1: key?.monthCountY1,
          initialFraction: key?.initialFraction
        },
        ranges
      }
    };
  }

  function renderUtility10yExcel(summary) {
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

    const base = window.__sales10yBase;

    setVal("utility10y_y1", summary.y1);
    setVal("utility10y_y2", summary.y2);
    setVal("utility10y_y3", summary.y3);
    setVal("utility10y_y4", summary.y4);
    setVal("utility10y_y5plus", summary.y5plus);
    setVal("utility10y_total", summary.y10total);

    if (base) {
      setRatio("utility10y_y1_ratio", ratioPct(summary.y1, base.y1));
      setRatio("utility10y_y2_ratio", ratioPct(summary.y2, base.y2));
      setRatio("utility10y_y3_ratio", ratioPct(summary.y3, base.y3));
      setRatio("utility10y_y4_ratio", ratioPct(summary.y4, base.y4));
      setRatio("utility10y_y5plus_ratio", ratioPct(summary.y5plus, base.y5plus));
      setRatio("utility10y_total_ratio", ratioPct(summary.y10total, base.y10total));
    }
  }

  // ==========================
  // カニバリ新店 5年目/10年目（年度単年）
  // ==========================
  function setTextIfExists(id, value, formatter = fmtInt) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = formatter(value);
  }

  function calcUtilityKByYearMonth(year, month, settings) {
    const base = Number(baseByFreezerSheets[settings.freezerSheets]);
    const season = Number(seasonIndexByMonth[month]);
    if (!Number.isFinite(base) || !Number.isFinite(season)) return 0;
    return base * season;
  }

  function computeCannibalFiscalYearSingleUtility({
    openInfo,
    nthYear,
    settings,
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
      sumK += calcUtilityKByYearMonth(y, m, settings);
      const nx = nextYM(y, m);
      y = nx.year;
      m = nx.month;
    }

    return {
      startY, startM, endY, endM,
      months: 12,
      sumK,
      avgMonthlyK: sumK / 12,
    };
  }

  function renderCannibalUtilityNewStore({ util10y, settings }) {
    let openInfo = null;
    try {
      openInfo = resolveOpenInfoSafe();
    } catch (_) {
      openInfo = null;
    }

    const y5single = openInfo
      ? computeCannibalFiscalYearSingleUtility({ openInfo, nthYear: 5, settings })
      : { avgMonthlyK: 0, months: 0, sumK: 0 };

    const y10single = openInfo
      ? computeCannibalFiscalYearSingleUtility({ openInfo, nthYear: 10, settings })
      : { avgMonthlyK: 0, months: 0, sumK: 0 };

    const map = [
      { prefix: "cb1", utilityNew: util10y?.y1 ?? 0 },
      { prefix: "cb3", utilityNew: util10y?.y3 ?? 0 },
      { prefix: "cb5", utilityNew: y5single.avgMonthlyK ?? 0 },
      { prefix: "cb10", utilityNew: y10single.avgMonthlyK ?? 0 },
    ];

    map.forEach(({ prefix, utilityNew }) => {
      setTextIfExists(`${prefix}_utility_new`, utilityNew, fmtInt);
      setTextIfExists(`${prefix}_utility_total`, utilityNew, fmtInt);
    });

    window.__cannibalUtilityNewStoreDebug = {
      util10y,
      y5single,
      y10single,
      settings,
      openInfo,
      renderedAt: new Date().toISOString(),
    };
  }

  // ==========================
  // メイン適用
  // ==========================
  async function applyAll(rowsArg) {
    await ensureUtilitySettingsLoaded();

    const rows = rowsArg || window.__plRows || [];
    if (!Array.isArray(rows) || rows.length === 0) return;

    const tbody = document.getElementById("plBody");
    const hasRows = tbody && tbody.querySelectorAll("tr").length > 0;
    if (!hasRows) return;

    const settings = getSettingsFromUI();

    // 月別PL: 初月fractionは使わない
    const results = rows.map(r => calcUtilityK(r, settings));
    writeToPL(results);

    window.__utilityK = results.map(x => Number(x?.utilityK ?? 0));

    // 10年区分
    const key = window.__sales10yKey;
    const util10y = computeUtility10yExcel(window.__utilityK, key, rows, settings);
    window.__utility10yExcel = util10y;
    renderUtility10yExcel(util10y);

    // カニバリ新店反映
    renderCannibalUtilityNewStore({ util10y, settings });

    window.__utilityDebug = {
      settings,
      results,
      util10y,
      baseByFreezerSheets,
      seasonIndexByMonth,
    };

    console.group("[utilityCostCalc] recalc");
    console.log("settings:", settings);
    console.log("rows:", rows.length);
    console.log("utility10y:", util10y);
    if (util10y?.debug) {
      console.log("初年度デバッグ:", {
        openInfo: util10y.debug.openInfo,
        y1End: util10y.debug.y1End,
        monthCount: util10y.debug.monthCount,
        monthCountFromRows: util10y.debug.monthCountFromRows,
        monthCountFromExcel: util10y.debug.monthCountFromExcel,
        currentSumY1: util10y.debug.sums?.currentSumY1,
        legacySumY1: util10y.debug.sums?.legacySumY1,
        denomY1: util10y.debug.denoms?.denomY1,
        legacyDenomY1: util10y.debug.denoms?.legacyDenomY1,
        currentResultY1: util10y.debug.currentResultY1,
        legacyResultY1: util10y.debug.legacyResultY1,
        y1Rule: util10y.debug.y1Rule
      });
    }
    console.groupEnd();

    document.dispatchEvent(new CustomEvent("utilitycalc:updated", {
      detail: { settings, results, util10y }
    }));
  }

  function bootstrap() {
    document.addEventListener("salescalc:updated", (ev) => applyAll(ev?.detail?.rows));

    const el = document.getElementById("freezer-sheets");
    if (el) el.addEventListener("change", () => applyAll());

    applyAll();
    setTimeout(() => applyAll(), 0);
  }

  window.utilityCostCalc = {
    recalc: applyAll,
    computeUtility10yExcel,
    resolveUtilityInitialYearMeta
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();