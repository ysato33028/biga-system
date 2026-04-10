// ./js/opProfitCalc.js
// Excel: 営業利益 = 店舗営業利益 - 本社経費  （unit=thousand-yen）
// - 初年度10y集計(y1)は Excel式
//   =SUM(PL!$T2:INDIRECT("PL!$T"&(16-入力!$AT$1)))/(DATE(E3+1,2,29)-入力!AT3)*30
//   に合わせて「実日数÷30」分母で計算
// - 各月の営業利益 = 店舗営業利益 - 本社経費 は変更しない
(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";
  const OPENING_INPUT_ID = "plannedOpeningDate";

  // 生値キー（推奨）
  const RAW_STORE_OP_KEY = "__storeOpProfitK"; // 店舗営業利益（千円）
  const RAW_HQ_KEY       = "__hqCostK";        // 本社経費（千円）
  const RAW_OP_KEY       = "__opProfitK";      // 営業利益（千円）出力

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function formatNumberWithCommas(n, digits = 0) {
    if (!Number.isFinite(n)) return "";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(n);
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

  function getArrayOrZeros(name, len) {
    const arr = window[name];
    if (Array.isArray(arr) && arr.length >= len) {
      return arr.slice(0, len).map(toNumber);
    }
    if (Array.isArray(arr) && arr.length > 0 && arr.length < len) {
      const out = new Array(len).fill(0);
      for (let i = 0; i < len; i++) out[i] = toNumber(arr[i] ?? 0);
      return out;
    }
    return Array.from({ length: len }, () => 0);
  }

  // 店舗営業利益の生値配列を取得
  function getStoreOpArray(len) {
    const raw = window[RAW_STORE_OP_KEY];
    if (Array.isArray(raw) && raw.length >= len) return raw.slice(0, len).map(toNumber);

    const dbg = window.__storeOpProfitDebug;
    const k = dbg?.storeOpK;
    if (Array.isArray(k) && k.length >= len) return k.slice(0, len).map(toNumber);
    if (Number.isFinite(Number(k))) return Array.from({ length: len }, () => toNumber(k));

    return Array.from({ length: len }, () => 0);
  }

  // 本社経費の生値配列を取得
  function getHqArray(len) {
    const raw = window[RAW_HQ_KEY];
    if (Array.isArray(raw) && raw.length >= len) return raw.slice(0, len).map(toNumber);

    const dbg = window.__hqCostDebug;
    const res = dbg?.results;
    if (Array.isArray(res) && res.length >= len) return res.slice(0, len).map(x => toNumber(x?.hqK));

    return Array.from({ length: len }, () => 0);
  }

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

  // ===== salesCalc.js と同じ開店日取得 =====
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

    return String(document.getElementById(OPENING_INPUT_ID)?.value || "").trim();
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

  /**
   * Excel式に合わせた営業利益（平均月次）
   * 年1: SUM(T2:...)/(elapsedDays/30)
   * 年2-4: /12
   * 年5+: /(12*6-3+AT1)
   * 10年: /119.5
   */
  function computeOp10yExcel(monthlyK, sales10yKey, plRows) {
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
        ranges,
        sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 },
        denoms: { denomY1, legacyDenomY1, denomY2, denomY3, denomY4, denomY5, denom10 },
        y1DenomSource: y1Meta.denom30Source,
        firstFraction: y1Meta.firstFraction,
        y1End: y1Meta.y1End,
        elapsedDaysY1: y1Meta.elapsedDaysY1,
        y1Result: y1,
        legacyY1Result: legacyY1,
        y1Rule: 'Excel: SUM(T2:T(16-AT1)) / (DATE(E3+1,2,29)-AT3) * 30',
        keySnapshot: {
          salesDenomY1: key?.salesDenomY1,
          elapsedDaysY1: key?.elapsedDaysY1,
          monthCountY1: key?.monthCountY1,
          initialFraction: key?.initialFraction
        }
      }
    };
  }

  function renderOp10yExcel(summary) {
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

    setVal("op10y_y1", summary.y1);
    setVal("op10y_y2", summary.y2);
    setVal("op10y_y3", summary.y3);
    setVal("op10y_y4", summary.y4);
    setVal("op10y_y5plus", summary.y5plus);
    setVal("op10y_total", summary.y10total);

    if (base) {
      setRatio("op10y_y1_ratio", ratioPct(summary.y1, base.y1));
      setRatio("op10y_y2_ratio", ratioPct(summary.y2, base.y2));
      setRatio("op10y_y3_ratio", ratioPct(summary.y3, base.y3));
      setRatio("op10y_y4_ratio", ratioPct(summary.y4, base.y4));
      setRatio("op10y_y5plus_ratio", ratioPct(summary.y5plus, base.y5plus));
      setRatio("op10y_total_ratio", ratioPct(summary.y10total, base.y10total));
    }
  }

  function applyOpProfit(rowsArg) {
    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const trs = Array.from(plBody.querySelectorAll("tr"));
    const n = trs.length;
    if (!n) return;

    const plRows = Array.isArray(rowsArg) && rowsArg.length
      ? rowsArg
      : (Array.isArray(window.__plRows) ? window.__plRows : []);

    const storeOpK = getStoreOpArray(n);
    const hqK = getHqArray(n);

    const opArr = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      opArr[i] = toNumber(storeOpK[i]) - toNumber(hqK[i]);
    }

    trs.forEach((tr, i) => {
      const td = tr.querySelector('td[data-col="op_profit"]');
      if (!td) return;
      td.textContent = formatNumberWithCommas(opArr[i], 0);
      td.dataset.raw = String(opArr[i]);
    });

    window[RAW_OP_KEY] = opArr;

    const key = window.__sales10yKey;
    const summary = computeOp10yExcel(opArr, key, plRows);
    window.__op10yExcel = summary;
    renderOp10yExcel(summary);

    window.__opProfitDebug = {
      note: "op profit = storeOpK - hqK (unit=thousand-yen)",
      plRowsLength: Array.isArray(plRows) ? plRows.length : 0,
      opArr,
      summary,
    };

    document.dispatchEvent(new CustomEvent("opprofitcalc:updated", {
      detail: {
        rows: plRows,
        opArr,
        summary
      }
    }));
  }

  function rafApply(ev) {
    const rowsArg = ev?.detail?.rows;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => applyOpProfit(rowsArg));
      });
    });
  }

  function attach() {
    const btn = document.getElementById(BTN_ID);
    if (!btn) return;
    btn.addEventListener("click", rafApply);
  }

  function bootstrap() {
    document.addEventListener("storeopprofitcalc:updated", (ev) => applyOpProfit(ev?.detail?.rows));
    document.addEventListener("hqcostcalc:updated", (ev) => applyOpProfit(ev?.detail?.rows));
    document.addEventListener("salescalc:updated", (ev) => applyOpProfit(ev?.detail?.rows));

    attach();
    applyOpProfit();
    setTimeout(applyOpProfit, 0);
  }

  window.opProfitCalc = {
    recalc: applyOpProfit,
    computeOp10yExcel,
    resolveInitialYearMeta
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();