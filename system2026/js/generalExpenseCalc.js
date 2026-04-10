// ./js/generalExpenseCalc.js（丸ごと差し替え）
// 一般費計（Excel式一致：O列）
// - baseK は Firestore(settings/otherCoefSettings) から読む
// - ただし #general-expense-base-k が存在するページでは「入力値を最優先」
// - 初月は 0.5 固定ではなく salesCalc.js と同じ初月係数を使用
// - 初年度10y集計(y1)は Excel式
//   =SUM(PL!$O2:INDIRECT("PL!$O"&(16-入力!$AT$1)))/(DATE(E3+1,2,29)-入力!AT3)*30
//   に合わせて「実日数÷30」分母で計算
// - classic script でも動くように静的importは使わない

(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";

  // 入力フォーム（存在すればUI優先）
  const INPUT_GENERAL_BASE_K = "general-expense-base-k"; // 千円/月（text）

  const COL_GENERAL_TOTAL = "一般費計";
  const COL_PUBLIC_DUES   = "うち公租公課";

  // 公租公課（月別・千円）生値
  const RAW_PUBLIC_DUES_KEY = "__publicDuesK";

  // Firestore doc
  const OTHER_DOC_PATH = { col: "settings", doc: "otherCoefSettings" };

  const firebaseConfig = {
    apiKey: "AIzaSyB6W5BFWF2F4N9PAMAPFQCZgeHzs0mQZgs",
    authDomain: "biga-1151f.firebaseapp.com",
    projectId: "biga-1151f",
    storageBucket: "biga-1151f.firebasestorage.app",
    messagingSenderId: "143231196199",
    appId: "1:143231196199:web:e77ea690698a5e2c1f4202"
  };

  function parseNumLoose(v) {
    const s = String(v ?? "").trim().replace(/,/g, "");
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  function parseCellNumber(text) {
    const s = String(text ?? "").trim().replace(/,/g, "");
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function fmtInt(x) {
    const fn = window.salesCalc?.fmtInt;
    if (typeof fn === "function") return fn(x);
    return Math.round(Number(x || 0)).toLocaleString("ja-JP");
  }

  function fmtNum3(x) {
    const n = Number(x);
    if (!Number.isFinite(n)) return "0.000";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: 3,
      maximumFractionDigits: 3,
    }).format(n);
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

  function getRawArrayOrNull(key, len) {
    const arr = window[key];
    if (!Array.isArray(arr) || arr.length === 0) return null;
    if (arr.length >= len) return arr.slice(0, len).map(toNumber);

    const out = new Array(len).fill(0);
    for (let i = 0; i < len; i++) out[i] = toNumber(arr[i] ?? 0);
    return out;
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

    // 月だけ入力（"12" 等）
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
    try {
      if (typeof window.salesCalc?.getResolvedOpenInfo === "function") {
        return window.salesCalc.getResolvedOpenInfo();
      }
    } catch (_) {}

    const raw = resolveOpenDateRaw();
    if (!raw) {
      throw new Error("開店日が取得できません。basicInfo.js の openDate もしくは plannedOpeningDate を確認してください。");
    }
    return parseOpenInput(raw);
  }

  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  function getOpenMonthRemainInfo(openInfo) {
    try {
      if (typeof window.salesCalc?.getOpenMonthRemainInfo === "function") {
        return window.salesCalc.getOpenMonthRemainInfo(openInfo);
      }
    } catch (_) {}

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
      if (typeof window.salesCalc?.getInitialMonthFraction === "function") {
        const v = Number(window.salesCalc.getInitialMonthFraction());
        if (Number.isFinite(v) && v > 0) return v;
      }
    } catch (_) {}

    try {
      const openInfo = getResolvedOpenInfo();
      const remain = getOpenMonthRemainInfo(openInfo);
      return Number.isFinite(remain?.fraction) ? remain.fraction : 0.5;
    } catch (_) {
      return 0.5;
    }
  }

  // ==========================
  // Firestore: otherCoefSettings 読み込み（once）
  // ==========================
  let __otherLoaded = false;
  let __otherLoadPromise = null;
  let __generalBaseK = 0;

  async function loadOtherCoefOnce() {
    if (__otherLoaded) {
      return { generalBaseK: __generalBaseK };
    }
    if (__otherLoadPromise) return __otherLoadPromise;

    __otherLoadPromise = (async () => {
      try {
        if (window.__db && window.__fs?.doc && window.__fs?.getDoc) {
          const ref = window.__fs.doc(window.__db, OTHER_DOC_PATH.col, OTHER_DOC_PATH.doc);
          const snap = await window.__fs.getDoc(ref);

          if (snap.exists()) {
            const data = snap.data() || {};
            const v =
              (data.generalBaseK !== undefined && data.generalBaseK !== null) ? data.generalBaseK
              : (data.generalExpenseBaseK !== undefined && data.generalExpenseBaseK !== null) ? data.generalExpenseBaseK
              : 0;

            __generalBaseK = parseNumLoose(v);

            const baseEl = document.getElementById(INPUT_GENERAL_BASE_K);
            if (baseEl && String(baseEl.value ?? "").trim() === "") {
              baseEl.value = String(v ?? "");
            }

            window.__otherCoefSettings = { source: "firestore(window.__db)", ...data };
          } else {
            window.__otherCoefSettings = { source: "default", reason: "doc not exists" };
          }
        } else {
          const modApp = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js");
          const modFs = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js");

          const { initializeApp, getApps } = modApp;
          const { getFirestore, doc, getDoc } = modFs;

          const apps = getApps();
          const app = (apps && apps.length) ? apps[0] : initializeApp(firebaseConfig);
          const db = getFirestore(app);

          const ref = doc(db, OTHER_DOC_PATH.col, OTHER_DOC_PATH.doc);
          const snap = await getDoc(ref);

          if (snap.exists()) {
            const data = snap.data() || {};
            const v =
              (data.generalBaseK !== undefined && data.generalBaseK !== null) ? data.generalBaseK
              : (data.generalExpenseBaseK !== undefined && data.generalExpenseBaseK !== null) ? data.generalExpenseBaseK
              : 0;

            __generalBaseK = parseNumLoose(v);

            const baseEl = document.getElementById(INPUT_GENERAL_BASE_K);
            if (baseEl && String(baseEl.value ?? "").trim() === "") {
              baseEl.value = String(v ?? "");
            }

            window.__otherCoefSettings = { source: "firestore(dynamic)", ...data };
          } else {
            window.__otherCoefSettings = { source: "default", reason: "doc not exists" };
          }
        }
      } catch (e) {
        window.__otherCoefSettings = { source: "default", reason: e?.message || String(e) };
      }

      __otherLoaded = true;
      return { generalBaseK: __generalBaseK };
    })();

    try {
      return await __otherLoadPromise;
    } finally {
      __otherLoadPromise = null;
    }
  }

  function getBaseKPreferUI() {
    const el = document.getElementById(INPUT_GENERAL_BASE_K);
    if (!el) return __generalBaseK;

    const raw = String(el.value ?? "").trim();
    if (raw === "") return __generalBaseK;

    return parseNumLoose(raw);
  }

  // ===== Excel 10年区分（平均月次）=====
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
   * 初年度分母を salesCalc.js の「実日数÷30」ロジックに合わせる
   *
   * 優先順：
   * 1. sales10yKey.salesDenomY1
   * 2. salesCalc.getInitialYear30DayDenominator(openInfo)
   * 3. elapsedDaysY1 / 30
   * 4. 旧fractionベース（比較用/最後のfallback）
   */
  function resolveInitialYearMeta(plRows, key) {
    const y1End = Number(key?.ranges?.y1_end);
    const firstFraction = Number(plRows?.[0]?.fraction);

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

    let openInfo = null;
    try {
      openInfo = getResolvedOpenInfo();
    } catch (_) {
      openInfo = null;
    }

    let elapsedDaysY1 = Number(key?.elapsedDaysY1);
    let denom30 = Number(key?.salesDenomY1);
    let denom30Source = "sales10yKey.salesDenomY1";

    if (!(Number.isFinite(denom30) && denom30 > 0)) {
      try {
        if (openInfo && typeof window.salesCalc?.getInitialYear30DayDenominator === "function") {
          const meta = window.salesCalc.getInitialYear30DayDenominator(openInfo);
          if (meta) {
            elapsedDaysY1 = Number.isFinite(elapsedDaysY1) ? elapsedDaysY1 : Number(meta.elapsedDays);
            denom30 = Number(meta.monthEquivalent30);
            denom30Source = "salesCalc.getInitialYear30DayDenominator";
          }
        }
      } catch (_) {}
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
      openInfo,
      y1End,
      firstFraction,
      elapsedDaysY1,
      denom30,
      denom30Source,
      legacyDenom
    };
  }

  function computeGeneral10yExcel(monthlyK, sales10yKey, plRows) {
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
      debug: {
        openInfo: y1Meta.openInfo,
        mNo,
        denoms: { denomY1, legacyDenomY1, denomY2, denomY3, denomY4, denomY5, denom10 },
        y1DenomSource: y1Meta.denom30Source,
        firstFraction: y1Meta.firstFraction,
        y1End: y1Meta.y1End,
        elapsedDaysY1: y1Meta.elapsedDaysY1,
        ranges,
        sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 },
        y1Result: y1,
        legacyY1Result: legacyY1,
        y1Rule: 'Excel: SUM(O2:O(16-AT1)) / (DATE(E3+1,2,29)-AT3) * 30',
        keySnapshot: {
          salesDenomY1: key?.salesDenomY1,
          elapsedDaysY1: key?.elapsedDaysY1,
          monthCountY1: key?.monthCountY1,
          initialFraction: key?.initialFraction
        }
      }
    };
  }

  function renderGeneral10yExcel(summary) {
    if (!summary) return;

    const base = window.__sales10yBase;

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = fmtInt(v);
    };

    const setRatio = (id, pct) => {
      const el = document.getElementById(id);
      if (el) el.textContent = fmtPct1(pct);
    };

    setVal("general10y_y1", summary.y1);
    setVal("general10y_y2", summary.y2);
    setVal("general10y_y3", summary.y3);
    setVal("general10y_y4", summary.y4);
    setVal("general10y_y5plus", summary.y5plus);
    setVal("general10y_total", summary.y10total);

    if (base) {
      setRatio("general10y_y1_ratio", ratioPct(summary.y1, base.y1));
      setRatio("general10y_y2_ratio", ratioPct(summary.y2, base.y2));
      setRatio("general10y_y3_ratio", ratioPct(summary.y3, base.y3));
      setRatio("general10y_y4_ratio", ratioPct(summary.y4, base.y4));
      setRatio("general10y_y5plus_ratio", ratioPct(summary.y5plus, base.y5plus));
      setRatio("general10y_total_ratio", ratioPct(summary.y10total, base.y10total));
    }
  }

  async function applyGeneralExpense(rowsArg) {
    await loadOtherCoefOnce();

    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const tableEl = plBody.closest("table");
    const idxTotal  = findColumnIndexByHeaderText(tableEl, COL_GENERAL_TOTAL);
    const idxPublic = findColumnIndexByHeaderText(tableEl, COL_PUBLIC_DUES);

    if (idxTotal < 0 || idxPublic < 0) {
      console.warn("[generalExpenseCalc] 必要な列が見つかりません", { idxTotal, idxPublic });
      return;
    }

    const baseK = getBaseKPreferUI();

    const rows = Array.from(plBody.querySelectorAll("tr"));
    const n = rows.length;
    if (n === 0) return;

    const publicRaw = getRawArrayOrNull(RAW_PUBLIC_DUES_KEY, n);
    const generalKArr = new Array(n).fill(0);

    const plRows = Array.isArray(rowsArg) && rowsArg.length
      ? rowsArg
      : (Array.isArray(window.__plRows) ? window.__plRows : []);

    const fallbackInitialFraction = getInitialMonthFraction();
    const firstFractionRaw = Number(plRows?.[0]?.fraction ?? fallbackInitialFraction);
    const firstFraction = (Number.isFinite(firstFractionRaw) && firstFractionRaw > 0)
      ? firstFractionRaw
      : fallbackInitialFraction;

    rows.forEach((tr, rowIdx) => {
      ensureCellCount(tr, Math.max(idxTotal, idxPublic) + 1);

      const publicDuesK = publicRaw
        ? Number(publicRaw[rowIdx] ?? 0)
        : parseCellNumber(tr.children[idxPublic]?.textContent);

      // 月別ロジックは維持：初月だけ fraction を掛ける
      const baseAppliedK = (rowIdx === 0 ? baseK * firstFraction : baseK);
      const generalK = baseAppliedK + publicDuesK;

      generalKArr[rowIdx] = generalK;

      tr.children[idxTotal].textContent = fmtNum3(generalK);
      tr.children[idxTotal].dataset.raw = String(generalK);
    });

    window.__generalK = generalKArr;

    const key = window.__sales10yKey;
    const summary = computeGeneral10yExcel(window.__generalK, key, plRows);
    window.__general10yExcel = summary;
    renderGeneral10yExcel(summary);

    const baseInputEl = document.getElementById(INPUT_GENERAL_BASE_K);
    const uiHasValue = !!(baseInputEl && String(baseInputEl.value ?? "").trim() !== "");

    window.__generalExpenseDebug = {
      baseK,
      initialFraction: firstFraction,
      baseKSource: uiHasValue
        ? "ui(#general-expense-base-k)"
        : (window.__otherCoefSettings?.source || "firestore"),
      firestoreKey: "settings/otherCoefSettings.generalBaseK",
      usedRawPublicDues: !!publicRaw,
      lengths: {
        domRows: n,
        salesCalcRows: Array.isArray(plRows) ? plRows.length : 0,
        generalK: generalKArr.length
      },
      summary,
    };

    document.dispatchEvent(new CustomEvent("generalexpensecalc:updated", {
      detail: window.__generalExpenseDebug
    }));
  }

  function rafApply(ev) {
    const rowsArg = ev?.detail?.rows;
    requestAnimationFrame(() => requestAnimationFrame(() => applyGeneralExpense(rowsArg)));
  }

  function bootstrap() {
    const btn = document.getElementById(BTN_ID);
    if (btn) btn.addEventListener("click", rafApply);

    document.addEventListener("salescalc:updated", rafApply);
    document.addEventListener("publicduescalc:updated", () => applyGeneralExpense());

    const baseEl = document.getElementById(INPUT_GENERAL_BASE_K);
    if (baseEl) {
      baseEl.addEventListener("input", () => applyGeneralExpense());
      baseEl.addEventListener("change", () => applyGeneralExpense());
    }

    applyGeneralExpense();
    setTimeout(applyGeneralExpense, 0);
  }

  window.generalExpenseCalc = {
    recalc: applyGeneralExpense,
    getResolvedOpenInfo,
    getOpenMonthRemainInfo,
    getInitialMonthFraction,
    computeGeneral10yExcel,
    resolveInitialYearMeta
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();