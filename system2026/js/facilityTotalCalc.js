// ./js/facilityTotalCalc.js
// 設備費合計（生値配列合算 + Excel10年区分（平均月次）+ 構成比）
// ★ classic script でも動くように「静的importを使わない」
// ★ Firestore(settings/otherCoefSettings) の facilityBaseInitialK / facilityBaseRegularK を採用
// ★ window.__facilityK を配列で公開（損益分岐点RAW.facility用）
// ★ 初年度は Excel 式
//    =SUM(PL!$H2:INDIRECT("PL!$H"&(16-入力!$AT$1)))/(15-入力!$AT$1)
//   に合わせて「初年度対象月数」で割る

(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";
  const COL_FACILITY_TOTAL = "設備費合計";
  const OTHER_DOC_PATH = { col: "settings", doc: "otherCoefSettings" };

  const LOG = true;

  // Firebase config
  const firebaseConfig = {
    apiKey: "AIzaSyB6W5BFWF2F4N9PAMAPFQCZgeHzs0mQZgs",
    authDomain: "biga-1151f.firebaseapp.com",
    projectId: "biga-1151f",
    storageBucket: "biga-1151f.firebasestorage.app",
    messagingSenderId: "143231196199",
    appId: "1:143231196199:web:e77ea690698a5e2c1f4202"
  };

  // ==========================
  // helpers
  // ==========================
  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function fmtInt(x) {
    const fn = window.salesCalc?.fmtInt;
    if (typeof fn === "function") return fn(x);
    return Math.round(Number(x || 0)).toLocaleString("ja-JP");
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

  function findColumnIndexByHeaderText(tableEl, headerText) {
    if (!tableEl) return -1;
    const ths = tableEl.querySelectorAll("thead th");
    for (let i = 0; i < ths.length; i++) {
      const t = (ths[i].textContent || "").trim();
      if (t === headerText) return i; // 0-based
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

  function getArrayOrZeros(name, len) {
    const arr = window[name];
    if (Array.isArray(arr) && arr.length >= len) return arr;
    if (Array.isArray(arr) && arr.length > 0 && arr.length < len) {
      const out = new Array(len).fill(0);
      for (let i = 0; i < len; i++) out[i] = toNumber(arr[i] ?? 0);
      return out;
    }
    return Array.from({ length: len }, () => 0);
  }

  function getRawArrayOrNull(name, len) {
    const arr = window[name];
    if (!Array.isArray(arr) || arr.length === 0) return null;
    if (arr.length < len) {
      const out = new Array(len).fill(0);
      for (let i = 0; i < len; i++) out[i] = toNumber(arr[i] ?? 0);
      return out;
    }
    return arr.slice(0, len).map(toNumber);
  }

  // ==========================
  // Firestore: otherCoefSettings 読み込み（once）
  // ==========================
  let __otherLoaded = false;
  let __otherLoadPromise = null;
  let __facilityBaseInitialK = 0;
  let __facilityBaseRegularK = 0;

  function parseNumLoose(v) {
    const s = String(v ?? "").trim().replace(/,/g, "");
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  function readBaseFromDom() {
    const elInit = document.getElementById("facility-base-initial-k");
    const elReg  = document.getElementById("facility-base-regular-k");
    const initK = parseNumLoose(elInit?.value);
    const regK  = parseNumLoose(elReg?.value);
    return { initK, regK };
  }

  async function loadOtherCoefOnce() {
    if (__otherLoaded) {
      return {
        facilityBaseInitialK: __facilityBaseInitialK,
        facilityBaseRegularK: __facilityBaseRegularK,
      };
    }

    if (__otherLoadPromise) {
      return __otherLoadPromise;
    }

    __otherLoadPromise = (async () => {
      try {
        if (window.__db && window.__fs?.doc && window.__fs?.getDoc) {
          const ref = window.__fs.doc(window.__db, OTHER_DOC_PATH.col, OTHER_DOC_PATH.doc);
          const snap = await window.__fs.getDoc(ref);
          if (snap.exists()) {
            const data = snap.data() || {};
            __facilityBaseInitialK = toNumber(data.facilityBaseInitialK);
            __facilityBaseRegularK = toNumber(data.facilityBaseRegularK);
            window.__otherCoefSettings = { source: "firestore(window.__db)", ...data };
          } else {
            window.__otherCoefSettings = { source: "default", reason: "doc not exists" };
          }
        } else {
          const modApp = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js");
          const modFs  = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js");

          const { initializeApp, getApps } = modApp;
          const { getFirestore, doc, getDoc } = modFs;

          const apps = getApps();
          const app = (apps && apps.length) ? apps[0] : initializeApp(firebaseConfig);
          const db = getFirestore(app);

          const ref = doc(db, OTHER_DOC_PATH.col, OTHER_DOC_PATH.doc);
          const snap = await getDoc(ref);
          if (snap.exists()) {
            const data = snap.data() || {};
            __facilityBaseInitialK = toNumber(data.facilityBaseInitialK);
            __facilityBaseRegularK = toNumber(data.facilityBaseRegularK);
            window.__otherCoefSettings = { source: "firestore(dynamic)", ...data };
          } else {
            window.__otherCoefSettings = { source: "default", reason: "doc not exists" };
          }
        }
      } catch (e) {
        window.__otherCoefSettings = { source: "default", reason: e?.message || String(e) };
      }

      if (__facilityBaseInitialK === 0 && __facilityBaseRegularK === 0) {
        const dom = readBaseFromDom();
        if (dom.initK !== 0 || dom.regK !== 0) {
          __facilityBaseInitialK = dom.initK;
          __facilityBaseRegularK = dom.regK;
          window.__otherCoefSettings = {
            ...(window.__otherCoefSettings || {}),
            source: "dom(fallback)",
            facilityBaseInitialK: __facilityBaseInitialK,
            facilityBaseRegularK: __facilityBaseRegularK,
          };
        }
      }

      __otherLoaded = true;
      return {
        facilityBaseInitialK: __facilityBaseInitialK,
        facilityBaseRegularK: __facilityBaseRegularK,
      };
    })();

    try {
      return await __otherLoadPromise;
    } finally {
      __otherLoadPromise = null;
    }
  }

  // ==========================
  // Excel10年区分（平均月次）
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

  function safeDiv(a, b) {
    return (Number.isFinite(a) && Number.isFinite(b) && b !== 0) ? (a / b) : 0;
  }

  /**
   * 設備費合計の初年度は Excel 式に合わせる
   *
   * Excel:
   *   =SUM(PL!$H2:INDIRECT("PL!$H"&(16-入力!$AT$1)))/(15-入力!$AT$1)
   *
   * つまり
   *   初年度合計 / 初年度対象月数
   *
   * monthCountY1 は以下で求める:
   *   ranges.y1_end + 1
   *   または 15 - mNo
   */
  function resolveFacilityInitialYearMeta(plRows, key) {
    const y1End = Number(key?.ranges?.y1_end);
    const mNo = Number(key?.mNo);

    const firstFraction = Number(plRows?.[0]?.fraction);
    const monthCountFromRows = Number.isFinite(y1End) && y1End >= 0 ? (y1End + 1) : NaN;
    const monthCountFromExcel = Number.isFinite(mNo) ? (15 - mNo) : NaN;

    const monthCount = (
      Number.isFinite(monthCountFromExcel) &&
      monthCountFromExcel > 0
    ) ? monthCountFromExcel
      : monthCountFromRows;

    const legacyDenom = (
      Number.isFinite(y1End) &&
      y1End >= 0 &&
      Number.isFinite(firstFraction)
    ) ? (y1End + firstFraction)
      : (
          Number.isFinite(key?.monthCountY1) &&
          Number.isFinite(key?.initialFraction)
            ? ((Number(key.monthCountY1) - 1) + Number(key.initialFraction))
            : NaN
        );

    return {
      y1End,
      firstFraction,
      monthCount,
      monthCountFromRows,
      monthCountFromExcel,
      legacyDenom
    };
  }

  function computeFacility10yExcel(monthlyK, sales10yKey, plRows) {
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

    const y1Meta = resolveFacilityInitialYearMeta(plRows, key);

    // 初年度だけ Excel 式どおり「対象月数」で割る
    const denomY1 = y1Meta.monthCount;

    // 旧比較用（fractionベース）
    const legacyDenomY1 = y1Meta.legacyDenom;

    const denomY2 = 12;
    const denomY3 = 12;
    const denomY4 = 12;
    const denomY5 = (12 * 6 - 3 + mNo);
    const denom10 = 119.5;

    const y1 = safeDiv(sumY1, denomY1);
    const legacyY1 = safeDiv(sumY1, legacyDenomY1);

    return {
      y1,
      y2: safeDiv(sumY2, denomY2),
      y3: safeDiv(sumY3, denomY3),
      y4: safeDiv(sumY4, denomY4),
      y5plus: safeDiv(sumY5, denomY5),
      y10total: safeDiv(sum10, denom10),
      debug: {
        mNo,
        sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 },
        denoms: { denomY1, legacyDenomY1, denomY2, denomY3, denomY4, denomY5, denom10 },
        y1End: y1Meta.y1End,
        firstFraction: y1Meta.firstFraction,
        monthCount: y1Meta.monthCount,
        monthCountFromRows: y1Meta.monthCountFromRows,
        monthCountFromExcel: y1Meta.monthCountFromExcel,
        y1Rule: 'Excel: SUM(H2:H(16-AT1)) / (15-AT1)',
        y1Result: y1,
        legacyY1Result: legacyY1,
        keySnapshot: {
          mNo: key?.mNo,
          salesDenomY1: key?.salesDenomY1,
          monthCountY1: key?.monthCountY1,
          initialFraction: key?.initialFraction
        },
        ranges
      }
    };
  }

  function renderFacility10yExcel(summary) {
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

    setVal("facility10y_y1", summary.y1);
    setVal("facility10y_y2", summary.y2);
    setVal("facility10y_y3", summary.y3);
    setVal("facility10y_y4", summary.y4);
    setVal("facility10y_y5plus", summary.y5plus);
    setVal("facility10y_total", summary.y10total);

    if (base) {
      setRatio("facility10y_y1_ratio", ratioPct(summary.y1, base.y1));
      setRatio("facility10y_y2_ratio", ratioPct(summary.y2, base.y2));
      setRatio("facility10y_y3_ratio", ratioPct(summary.y3, base.y3));
      setRatio("facility10y_y4_ratio", ratioPct(summary.y4, base.y4));
      setRatio("facility10y_y5plus_ratio", ratioPct(summary.y5plus, base.y5plus));
      setRatio("facility10y_total_ratio", ratioPct(summary.y10total, base.y10total));
    }
  }

  // ==========================
  // メイン
  // ==========================
  async function applyFacilityTotal(rowsArg) {
    try {
      const otherCoef = await loadOtherCoefOnce();

      const plBody = document.getElementById(PL_BODY_ID);
      if (!plBody) return;

      const tableEl = plBody.closest("table");
      const idxTotal = findColumnIndexByHeaderText(tableEl, COL_FACILITY_TOTAL);

      const rows = Array.from(plBody.querySelectorAll("tr"));
      const n = rows.length;
      if (n === 0) return;

      const plRows = Array.isArray(rowsArg) && rowsArg.length
        ? rowsArg
        : (Array.isArray(window.__plRows) ? window.__plRows : []);

      const facilityBaseInitialK = toNumber(otherCoef?.facilityBaseInitialK);
      const facilityBaseRegularK = toNumber(otherCoef?.facilityBaseRegularK);

      const utilityRaw = getRawArrayOrNull("__utilityK", n);
      const rentRaw    = getRawArrayOrNull("__rentK", n);
      const parkingRaw = getRawArrayOrNull("__parkingK", n);
      const depr10Raw  = getRawArrayOrNull("__depr10K", n);
      const depr20Raw  = getRawArrayOrNull("__depr20K", n);

      const utilityK = utilityRaw ?? getArrayOrZeros("__utilityK", n);
      const rentK    = rentRaw    ?? getArrayOrZeros("__rentK", n);
      const parkingK = parkingRaw ?? getArrayOrZeros("__parkingK", n);
      const depr10K  = depr10Raw  ?? getArrayOrZeros("__depr10K", n);
      const depr20K  = depr20Raw  ?? getArrayOrZeros("__depr20K", n);

      const facilityKArr = new Array(n).fill(0);
      const deprTotalKArr = new Array(n).fill(0);

      rows.forEach((tr, i) => {
        ensureCellCount(tr, idxTotal + 1);

        const base = (i === 0) ? facilityBaseInitialK : facilityBaseRegularK;

        const u   = toNumber(utilityK[i]);
        const d10 = toNumber(depr10K[i]);
        const d20 = toNumber(depr20K[i]);
        const r   = toNumber(rentK[i]);
        const p   = toNumber(parkingK[i]);

        const deprTotal = d10 + d20;
        deprTotalKArr[i] = deprTotal;

        const total = base + u + deprTotal + r + p;
        facilityKArr[i] = total;

        tr.children[idxTotal].textContent = formatNumberWithCommas(total, 3);
        tr.children[idxTotal].dataset.raw = String(total);
      });

      window.__facilityK = facilityKArr;

      const key = window.__sales10yKey;
      const summary = computeFacility10yExcel(window.__facilityK, key, plRows);
      window.__facility10yExcel = summary;
      renderFacility10yExcel(summary);

      window.__facilityDebug = {
        facilityBaseInitialK,
        facilityBaseRegularK,
        baseKSource: window.__otherCoefSettings?.source || "firestore",
        firestoreKeys: [
          "settings/otherCoefSettings.facilityBaseInitialK",
          "settings/otherCoefSettings.facilityBaseRegularK",
        ],
        usedRaw: {
          utility: !!utilityRaw,
          rent: !!rentRaw,
          parking: !!parkingRaw,
          depr10: !!depr10Raw,
          depr20: !!depr20Raw,
        },
        lens: {
          plRowsDom: n,
          salesCalcRows: Array.isArray(plRows) ? plRows.length : 0,
          facilityK: facilityKArr.length
        },
        deprTotalKArr,
        summary,
        otherCoefSource: window.__otherCoefSettings?.source,
      };

      if (LOG) {
        console.group("[facilityTotalCalc] recalc");
        console.log("summary:", summary);
        console.log("plRows[0]:", plRows?.[0]);
        console.log("sales10yKey:", key);
        if (summary?.debug) {
          console.log("初年度デバッグ:", {
            mNo: summary.debug.mNo,
            sumY1: summary.debug.sums?.sumY1,
            monthCount: summary.debug.monthCount,
            monthCountFromRows: summary.debug.monthCountFromRows,
            monthCountFromExcel: summary.debug.monthCountFromExcel,
            denomY1: summary.debug.denoms?.denomY1,
            legacyDenomY1: summary.debug.denoms?.legacyDenomY1,
            y1Result: summary.debug.y1Result,
            legacyY1Result: summary.debug.legacyY1Result,
            y1Rule: summary.debug.y1Rule
          });
        }
        console.groupEnd();
      }

      document.dispatchEvent(new CustomEvent("facilitycalc:updated", { detail: window.__facilityDebug }));
      return window.__facilityDebug;

    } catch (e) {
      console.error("[facilityTotalCalc] recalc failed:", e);
      window.__facilityK = Array.isArray(window.__facilityK) ? window.__facilityK : [];
      window.__facilityDebug = { error: e?.message || String(e) };
      return null;
    }
  }

  function rafApply(ev) {
    const rowsArg = ev?.detail?.rows;
    requestAnimationFrame(() => requestAnimationFrame(() => applyFacilityTotal(rowsArg)));
  }

  function bootstrap() {
    const btn = document.getElementById(BTN_ID);
    if (btn) btn.addEventListener("click", () => rafApply());

    document.addEventListener("salescalc:updated", rafApply);

    document.addEventListener("utilitycalc:updated", rafApply);
    document.addEventListener("rentcalc:updated", rafApply);
    document.addEventListener("parkingcalc:updated", rafApply);
    document.addEventListener("depr10calc:updated", rafApply);
    document.addEventListener("depr20calc:updated", rafApply);

    applyFacilityTotal();
    setTimeout(applyFacilityTotal, 0);
  }

  window.facilityTotalCalc = {
    recalc: applyFacilityTotal,
    computeFacility10yExcel,
    resolveFacilityInitialYearMeta
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();