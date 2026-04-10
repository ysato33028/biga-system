// ./js/sgaCostCalc.js（丸ごと差し替え）
// 販売管理費計
// - Firestore: settings/otherCoefSettings の sgaRate を参照（無ければ DEFAULT_RATE）
// - classic script でも動くように静的importは使わない
// - 必ず window.__sgaK / window.__salesAdminK を配列で公開
// - 初年度10y集計は売上と同じ「実日数÷30」分母を優先して使う
// - 月次明細の作り方自体は変えず、初年度平均月額の分母だけ変更

(function () {
  "use strict";

  const DEFAULT_RATE = 0.0191;
  const LOG = true;

  const firebaseConfig = {
    apiKey: "AIzaSyB6W5BFWF2F4N9PAMAPFQCZgeHzs0mQZgs",
    authDomain: "biga-1151f.firebaseapp.com",
    projectId: "biga-1151f",
    storageBucket: "biga-1151f.firebasestorage.app",
    messagingSenderId: "143231196199",
    appId: "1:143231196199:web:e77ea690698a5e2c1f4202"
  };

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function safeDiv(a, b) {
    return (Number.isFinite(a) && Number.isFinite(b) && b !== 0) ? (a / b) : 0;
  }

  function fmt3(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return "";
    return n.toLocaleString(undefined, {
      minimumFractionDigits: 3,
      maximumFractionDigits: 3
    });
  }

  function fmtInt(v) {
    return Math.round(Number(v || 0)).toLocaleString("ja-JP");
  }

  function fmtPct1(p) {
    return `${Number(p || 0).toFixed(1)}%`;
  }

  function ratioPct(num, den) {
    const a = Number(num);
    const b = Number(den);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return 0;
    return (a / b) * 100;
  }

  function pickFinite(...vals) {
    for (const v of vals) {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
    return NaN;
  }

  let __rateLoaded = false;
  let __rate = DEFAULT_RATE;

  async function loadSgaRateOnce() {
    if (__rateLoaded) return __rate;
    __rateLoaded = true;

    try {
      if (window.__db && window.__fs?.doc && window.__fs?.getDoc) {
        const ref = window.__fs.doc(window.__db, "settings", "otherCoefSettings");
        const snap = await window.__fs.getDoc(ref);
        if (snap.exists()) {
          const data = snap.data() || {};
          const r = Number(data.sgaRate);
          if (Number.isFinite(r)) __rate = r;
          window.__otherCoefSettings = { source: "firestore(window.__db)", ...data };
        }
        return __rate;
      }

      const modApp = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js");
      const modFs = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js");

      const { initializeApp, getApps } = modApp;
      const { getFirestore, doc, getDoc } = modFs;

      const apps = getApps();
      const app = (apps && apps.length) ? apps[0] : initializeApp(firebaseConfig);
      const db = getFirestore(app);

      const ref = doc(db, "settings", "otherCoefSettings");
      const snap = await getDoc(ref);

      if (snap.exists()) {
        const data = snap.data() || {};
        const r = Number(data.sgaRate);
        if (Number.isFinite(r)) __rate = r;
        window.__otherCoefSettings = { source: "firestore(dynamic)", ...data };
      } else {
        window.__otherCoefSettings = { source: "default", reason: "doc not exists" };
      }
    } catch (e) {
      window.__otherCoefSettings = { source: "default", reason: e?.message || String(e) };
    }

    return __rate;
  }

  function sumArr(arr, s, e) {
    const a = Array.isArray(arr) ? arr : [];
    const start = Math.max(0, s ?? 0);
    const end = Math.min(a.length - 1, e ?? (a.length - 1));
    if (end < start) return 0;

    let acc = 0;
    for (let i = start; i <= end; i++) {
      acc += Number(a[i] ?? 0);
    }
    return acc;
  }

  function getOpenInfoSafe() {
    if (window.__resolvedOpenInfo) return window.__resolvedOpenInfo;

    try {
      if (window.salesCalc?.getResolvedOpenInfo) {
        return window.salesCalc.getResolvedOpenInfo();
      }
    } catch (_) {
      // ignore
    }

    return null;
  }

  function getInitialYearMetaFromSalesCalc(openInfo) {
    try {
      if (openInfo && window.salesCalc?.getInitialYear30DayDenominator) {
        return window.salesCalc.getInitialYear30DayDenominator(openInfo);
      }
    } catch (_) {
      // ignore
    }
    return null;
  }

  /**
   * 売上と同じ初年度メタを解決する
   *
   * 優先順：
   * 1. salesCalc 側が公開している sales10yKey.salesDenomY1 / elapsedDaysY1
   * 2. salesCalc.getInitialYear30DayDenominator(openInfo)
   * 3. 旧 fraction ベース
   */
  function resolveInitialYearMeta(plRows, key) {
    const y1End = Number(key?.ranges?.y1_end);
    const pickedRows = (
      Number.isFinite(y1End) && y1End >= 0 && Array.isArray(plRows)
    ) ? plRows.slice(0, y1End + 1) : [];

    const monthCount = pickedRows.length;

    const firstFraction = pickFinite(
      pickedRows?.[0]?.fraction,
      plRows?.[0]?.fraction,
      key?.initialFraction
    );

    const legacyDenom = (
      Number.isFinite(y1End) &&
      y1End >= 0 &&
      Number.isFinite(firstFraction)
    )
      ? (y1End + firstFraction)
      : (
          Number.isFinite(key?.monthCountY1) && Number.isFinite(key?.initialFraction)
            ? ((Number(key.monthCountY1) - 1) + Number(key.initialFraction))
            : NaN
        );

    const openInfo = getOpenInfoSafe();

    let denom30 = Number(key?.salesDenomY1);
    let elapsedDaysY1 = Number(key?.elapsedDaysY1);
    let denom30Source = "sales10yKey.salesDenomY1";

    if (!(Number.isFinite(denom30) && denom30 > 0)) {
      const salesMeta = getInitialYearMetaFromSalesCalc(openInfo);
      if (salesMeta) {
        denom30 = Number(salesMeta.monthEquivalent30);
        elapsedDaysY1 = pickFinite(elapsedDaysY1, salesMeta.elapsedDays);
        denom30Source = "salesCalc.getInitialYear30DayDenominator";
      }
    }

    if (!(Number.isFinite(denom30) && denom30 > 0) && Number.isFinite(elapsedDaysY1) && elapsedDaysY1 > 0) {
      denom30 = elapsedDaysY1 / 30;
      denom30Source = "elapsedDaysY1/30";
    }

    if (!(Number.isFinite(elapsedDaysY1) && elapsedDaysY1 > 0) && Number.isFinite(denom30) && denom30 > 0) {
      elapsedDaysY1 = denom30 * 30;
    }

    if (!(Number.isFinite(denom30) && denom30 > 0)) {
      denom30 = legacyDenom;
      denom30Source = "legacyFallback";
    }

    return {
      y1End,
      pickedRows,
      monthCount,
      initialFraction: firstFraction,
      legacyDenom,
      denom30,
      elapsedDaysY1,
      denom30Source,
      openInfo
    };
  }

  function computeSga10yExcel(monthlySgaK, sales10yKey, plRows) {
    const key = sales10yKey;
    if (!key?.ranges) return null;

    const { ranges } = key;
    const mNo = Number(key.mNo);
    if (!Number.isFinite(mNo)) return null;

    const sumY1 = sumArr(monthlySgaK, 0, ranges.y1_end);
    const sumY2 = sumArr(monthlySgaK, ranges.y2_start, ranges.y2_end);
    const sumY3 = sumArr(monthlySgaK, ranges.y3_start, ranges.y3_end);
    const sumY4 = sumArr(monthlySgaK, ranges.y4_start, ranges.y4_end);
    const sumY5 = sumArr(monthlySgaK, ranges.y5_start, ranges.y10_end);
    const sum10 = sumArr(monthlySgaK, 0, ranges.y10_end);

    const y1Meta = resolveInitialYearMeta(plRows, key);

    const denomY1 = y1Meta.denom30;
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

      sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 },

      debug: {
        openInfo: y1Meta.openInfo,
        y1End: y1Meta.y1End,
        pickedRows: y1Meta.pickedRows.map((r, idx) => ({
          rowIndex: idx,
          ymLabel: r?.ymLabel ?? "",
          month: r?.month ?? "",
          fraction: Number(r?.fraction ?? 0),
          days: Number(r?.days ?? 0),
          sgaK: Number(monthlySgaK[idx] ?? 0)
        })),
        monthCount: y1Meta.monthCount,
        initialFraction: y1Meta.initialFraction,
        elapsedDaysY1: y1Meta.elapsedDaysY1,
        y1DenomSource: y1Meta.denom30Source,
        legacyResultY1: legacyY1,
        currentResultY1: y1,
        denoms: {
          denomY1,
          legacyDenomY1,
          denomY2,
          denomY3,
          denomY4,
          denomY5,
          denom10
        },
        ranges,
        keySnapshot: {
          salesDenomY1: key?.salesDenomY1,
          legacySalesDenomY1: key?.legacySalesDenomY1,
          elapsedDaysY1: key?.elapsedDaysY1,
          initialFraction: key?.initialFraction,
          monthCountY1: key?.monthCountY1
        }
      },

      key
    };
  }

  function renderSga10yExcel(summary) {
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

    setVal("sga10y_y1", summary.y1);
    setVal("sga10y_y2", summary.y2);
    setVal("sga10y_y3", summary.y3);
    setVal("sga10y_y4", summary.y4);
    setVal("sga10y_y5plus", summary.y5plus);
    setVal("sga10y_total", summary.y10total);

    const base = window.__sales10yBase;
    if (base) {
      setRatio("sga10y_y1_ratio", ratioPct(summary.y1, base.y1));
      setRatio("sga10y_y2_ratio", ratioPct(summary.y2, base.y2));
      setRatio("sga10y_y3_ratio", ratioPct(summary.y3, base.y3));
      setRatio("sga10y_y4_ratio", ratioPct(summary.y4, base.y4));
      setRatio("sga10y_y5plus_ratio", ratioPct(summary.y5plus, base.y5plus));
      setRatio("sga10y_total_ratio", ratioPct(summary.y10total, base.y10total));
    }
  }

  function getLogisticsKAt(index) {
    const dbg = window.__logisticsDebug;
    const r = dbg?.results?.[index];
    if (!r) return 0;

    const v = Number(r.totalK);
    return Number.isFinite(v) ? v : 0;
  }

  function calcSgaK(row, idx, rate) {
    const salesK = Number(row?.monthlySales);
    const logisticsK = getLogisticsKAt(idx);

    if (!Number.isFinite(salesK)) {
      throw new Error(`売上取得不可: idx=${idx}`);
    }
    if (!Number.isFinite(logisticsK)) {
      throw new Error(`物流費取得不可: idx=${idx}`);
    }

    const sgaK = salesK * rate + logisticsK;

    return {
      sgaK,
      salesK,
      rate,
      logisticsK
    };
  }

  function writeToPL(results) {
    const tbody = document.getElementById("plBody");
    if (!tbody) return;

    const trs = Array.from(tbody.querySelectorAll("tr"));
    trs.forEach((tr, i) => {
      const td = tr.querySelector('td[data-col="sga"]') || tr.querySelector("td:nth-child(7)");
      if (!td) return;
      td.classList.add("mono");
      td.textContent = fmt3(results[i]?.sgaK ?? 0);
    });
  }

  function publishRawKeys(results) {
    const arr = Array.isArray(results)
      ? results.map(x => toNumber(x?.sgaK ?? 0))
      : [];

    window.__sgaK = arr;
    window.__salesAdminK = arr;
    return arr;
  }

  async function recalc(rowsArg) {
    try {
      const rows = rowsArg || window.__plRows || [];
      const tbody = document.getElementById("plBody");
      const trCount = tbody ? tbody.querySelectorAll("tr").length : 0;

      const rate = await loadSgaRateOnce();
      const results = rows.map((r, i) => calcSgaK(r, i, rate));

      writeToPL(results);
      const rawArr = publishRawKeys(results);

      const sga10y = computeSga10yExcel(
        window.__sgaK,
        window.__sales10yKey,
        rows
      );

      window.__sga10yExcel = sga10y;
      renderSga10yExcel(sga10y);

      window.__sgaDebug = {
        rate,
        results,
        rawLen: rawArr.length,
        trCount,
        tenYear: sga10y
      };

      if (LOG) {
        console.group("[sgaCostCalc] recalc");
        console.log("rate:", rate);
        console.log("rows:", rows.length);
        console.log("rawLen:", rawArr.length);
        console.log("sga10y:", sga10y);
        if (sga10y?.debug) {
          console.log("初年度デバッグ:", {
            openInfo: sga10y.debug.openInfo,
            y1End: sga10y.debug.y1End,
            monthCount: sga10y.debug.monthCount,
            initialFraction: sga10y.debug.initialFraction,
            elapsedDaysY1: sga10y.debug.elapsedDaysY1,
            y1DenomSource: sga10y.debug.y1DenomSource,
            legacyDenomY1: sga10y.debug.denoms?.legacyDenomY1,
            denomY1: sga10y.debug.denoms?.denomY1,
            legacyResultY1: sga10y.debug.legacyResultY1,
            currentResultY1: sga10y.debug.currentResultY1
          });
        }
        console.groupEnd();
      }

      document.dispatchEvent(
        new CustomEvent("sgacalc:updated", {
          detail: window.__sgaDebug
        })
      );

      return window.__sgaDebug;
    } catch (e) {
      console.error("[sgaCostCalc] recalc failed:", e);

      window.__sgaK = window.__sgaK || [];
      window.__salesAdminK = window.__salesAdminK || [];
      window.__sgaDebug = { error: e?.message || String(e) };

      return null;
    }
  }

  function bootstrap() {
    document.addEventListener("salescalc:updated", (ev) => {
      recalc(ev?.detail?.rows);
    });

    document.addEventListener("logisticscalc:updated", () => {
      recalc();
    });

    recalc();
    setTimeout(() => recalc(), 0);
  }

  window.sgaCostCalc = {
    recalc,
    computeSga10yExcel,
    resolveInitialYearMeta
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();