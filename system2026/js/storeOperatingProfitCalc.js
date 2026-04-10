// ./js/storeOperatingProfitCalc.js（丸ごと差し替え）
// Excel10年区分＋構成比＋カニバリ新店反映
// - 初年度10y集計(y1)は Excel式
//   =SUM(PL!$R2:INDIRECT("PL!$R"&(16-入力!$AT$1)))/(DATE(E3+1,2,29)-入力!AT3)*30
//   に合わせて「実日数÷30」分母で計算
// - 各月の店舗営業利益 = 営業総利益 - 販売一般管理費合計 は変更しない
(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";
  const OPENING_INPUT_ID = "plannedOpeningDate";

  // 生値キー
  const RAW_GP_KEY = "__gpK";
  const RAW_TOTAL_KEY = "__sgaTotalK";

  // 出力キー
  const RAW_STORE_OP_KEY = "__storeOpProfitK";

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
   * Excel式に合わせた店舗営業利益（平均月次）
   * 年1: SUM(R2:...)/(elapsedDays/30)
   * 年2-4: /12
   * 年5+: /(12*6-3+AT1)
   * 10年: /119.5
   */
  function computeStoreOp10yExcel(monthlyK, sales10yKey, plRows) {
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
        y1Rule: 'Excel: SUM(R2:R(16-AT1)) / (DATE(E3+1,2,29)-AT3) * 30',
        keySnapshot: {
          salesDenomY1: key?.salesDenomY1,
          elapsedDaysY1: key?.elapsedDaysY1,
          monthCountY1: key?.monthCountY1,
          initialFraction: key?.initialFraction,
        }
      }
    };
  }

  function renderStoreOp10yExcel(summary) {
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

    setVal("storeop10y_y1", summary.y1);
    setVal("storeop10y_y2", summary.y2);
    setVal("storeop10y_y3", summary.y3);
    setVal("storeop10y_y4", summary.y4);
    setVal("storeop10y_y5plus", summary.y5plus);
    setVal("storeop10y_total", summary.y10total);

    if (base) {
      setRatio("storeop10y_y1_ratio", ratioPct(summary.y1, base.y1));
      setRatio("storeop10y_y2_ratio", ratioPct(summary.y2, base.y2));
      setRatio("storeop10y_y3_ratio", ratioPct(summary.y3, base.y3));
      setRatio("storeop10y_y4_ratio", ratioPct(summary.y4, base.y4));
      setRatio("storeop10y_y5plus_ratio", ratioPct(summary.y5plus, base.y5plus));
      setRatio("storeop10y_total_ratio", ratioPct(summary.y10total, base.y10total));
    }
  }

  // ===== カニバリ新店（店舗営業利益） =====
  function setTextIfExists(id, value, formatter = fmtInt) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = formatter(value);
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

    const parseOpenInputFn = window.salesCalc?.parseOpenInput;
    if (typeof parseOpenInputFn === "function" && s) {
      try {
        const o = parseOpenInputFn(s);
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

  function parseOpeningDateFallbackFromPL(plBody) {
    const firstRow = plBody?.querySelector("tr");
    if (!firstRow) return null;
    const yyyymm = (firstRow.children[0]?.textContent || "").trim();
    const m = yyyymm.match(/^(\d{4})年(\d{1,2})月/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    if (!y || mo < 1 || mo > 12) return null;
    return { year: y, month: mo, day: 1 };
  }

  function getOpeningInfo(plBody) {
    try {
      if (typeof window.salesCalc?.getResolvedOpenInfo === "function") {
        return window.salesCalc.getResolvedOpenInfo();
      }
    } catch (_) {}

    const raw = document.getElementById(OPENING_INPUT_ID)?.value || "";
    return parseOpenInputSafe(raw) || parseOpeningDateFallbackFromPL(plBody);
  }

  function fiscalYearOf(y, m) {
    return (m >= 3) ? y : (y - 1);
  }

  function computeByExcelBucket(monthlyK, sales10yKey, plRows, bucket) {
    const key = sales10yKey;
    if (!key?.ranges) return 0;
    const { ranges } = key;
    const mNo = Number(key.mNo);
    if (!Number.isFinite(mNo)) return 0;

    if (bucket === "y1") {
      const sum = sumArr(monthlyK, 0, ranges.y1_end);
      const y1Meta = resolveInitialYearMeta(plRows, key);
      return safeDiv(sum, y1Meta.denom30);
    }
    if (bucket === "y3") {
      const sum = sumArr(monthlyK, ranges.y3_start, ranges.y3_end);
      return safeDiv(sum, 12);
    }
    return 0;
  }

  /**
   * 開店年度基準の「年度単年」12ヶ月（3月〜翌2月）
   * - 5年目: fy0 + 4
   * - 10年目: fy0 + 10
   * 配列外は「同月の前年値」で補完して 12 か月を必ず構成する
   */
  function computeCannibalFiscalYearSingle(monthlyK, openInfo, fiscalOffsetFromFy0) {
    const arr = Array.isArray(monthlyK) ? monthlyK.map(v => Number(v ?? 0)) : [];
    if (!openInfo) {
      return {
        startY: 0, startM: 0, endY: 0, endM: 0,
        months: 0, sumK: 0, avgMonthlyK: 0,
        detail: []
      };
    }

    const fy0 = fiscalYearOf(openInfo.year, openInfo.month);
    const targetFY = fy0 + Number(fiscalOffsetFromFy0 || 0);

    const toOffset = (y, m) => (y - openInfo.year) * 12 + (m - openInfo.month);

    function valueWithBackfill(offset) {
      if (offset >= 0 && offset < arr.length) return arr[offset];

      let k = offset - 12;
      while (k >= 0) {
        if (k < arr.length) return arr[k];
        k -= 12;
      }
      return 0;
    }

    let y = targetFY;
    let m = 3;
    let sumK = 0;
    const detail = [];

    for (let i = 0; i < 12; i++) {
      const off = toOffset(y, m);
      const v = valueWithBackfill(off);
      sumK += v;

      detail.push({
        y, m, offset: off, value: v,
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
      sumK,
      avgMonthlyK: sumK / 12,
      detail
    };
  }

  function renderCannibalStoreOpNew(storeOpK, plBody, plRows) {
    const key = window.__sales10yKey;
    const openInfo = getOpeningInfo(plBody);

    const cb1 = computeByExcelBucket(storeOpK, key, plRows, "y1");
    const cb3 = computeByExcelBucket(storeOpK, key, plRows, "y3");

    const y5single = computeCannibalFiscalYearSingle(storeOpK, openInfo, 4);
    const y10single = computeCannibalFiscalYearSingle(storeOpK, openInfo, 10);

    const map = [
      { prefix: "cb1", v: cb1 },
      { prefix: "cb3", v: cb3 },
      { prefix: "cb5", v: y5single.avgMonthlyK },
      { prefix: "cb10", v: y10single.avgMonthlyK },
    ];

    map.forEach(({ prefix, v }) => {
      setTextIfExists(`${prefix}_op_new`, v, fmtInt);
      setTextIfExists(`${prefix}_op_total`, v, fmtInt);
    });

    window.__cannibalStoreOpNewDebug = {
      openInfo,
      sourceLen: Array.isArray(storeOpK) ? storeOpK.length : 0,
      cb1,
      cb3,
      y5single,
      y10single,
      y1Meta: resolveInitialYearMeta(plRows, key),
      renderedAt: new Date().toISOString(),
    };
  }

  function applyStoreOperatingProfit(rowsArg) {
    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const trs = Array.from(plBody.querySelectorAll("tr"));
    const n = trs.length;
    if (!n) return;

    const plRows = Array.isArray(rowsArg) && rowsArg.length
      ? rowsArg
      : (Array.isArray(window.__plRows) ? window.__plRows : []);

    const gpK = getArrayOrZeros(RAW_GP_KEY, n);
    const sgaTotalK = getArrayOrZeros(RAW_TOTAL_KEY, n);

    const storeOpK = new Array(n).fill(0);

    trs.forEach((tr, i) => {
      const v = toNumber(gpK[i]) - toNumber(sgaTotalK[i]);
      storeOpK[i] = v;

      const td = tr.querySelector('td[data-col="store_op_profit"]');
      if (td) td.textContent = formatNumberWithCommas(v, 0);
    });

    window[RAW_STORE_OP_KEY] = storeOpK;

    const key = window.__sales10yKey;
    const summary = computeStoreOp10yExcel(storeOpK, key, plRows);
    window.__storeOp10yExcel = summary;
    renderStoreOp10yExcel(summary);

    renderCannibalStoreOpNew(storeOpK, plBody, plRows);

    window.__storeOpProfitDebug = {
      note: "store op profit = gpK - sgaTotalK (unit=thousand-yen)",
      plRowsLength: Array.isArray(plRows) ? plRows.length : 0,
      storeOpK,
      summary,
      cannibal: window.__cannibalStoreOpNewDebug,
    };

    document.dispatchEvent(new CustomEvent("storeopprofitcalc:updated", {
      detail: {
        rows: plRows,
        storeOpK,
        summary,
        cannibal: window.__cannibalStoreOpNewDebug
      }
    }));
  }

  function rafApply(ev) {
    const rowsArg = ev?.detail?.rows;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => applyStoreOperatingProfit(rowsArg));
      });
    });
  }

  function bootstrap() {
    document.addEventListener("gpcalc:updated", (ev) => applyStoreOperatingProfit(ev?.detail?.rows));
    document.addEventListener("sgatotalcalc:updated", (ev) => applyStoreOperatingProfit(ev?.detail?.rows));
    document.addEventListener("salescalc:updated", (ev) => applyStoreOperatingProfit(ev?.detail?.rows));

    const openEl = document.getElementById(OPENING_INPUT_ID);
    if (openEl) {
      openEl.addEventListener("input", () => applyStoreOperatingProfit());
      openEl.addEventListener("change", () => applyStoreOperatingProfit());
    }

    const btn = document.getElementById(BTN_ID);
    if (btn) btn.addEventListener("click", rafApply);

    applyStoreOperatingProfit();
    setTimeout(applyStoreOperatingProfit, 0);
  }

  window.storeOperatingProfitCalc = {
    recalc: applyStoreOperatingProfit,
    computeStoreOp10yExcel,
    resolveInitialYearMeta
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();