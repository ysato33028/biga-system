// ./js/breakEvenPointCalc.js
// 損益分岐点（Excel完全一致 / 10年区分）
// Excel: ((E9+E10+E16+E18)/(1-((((E7-E8)+(E11-E10))/E7))))/(365/12)
//
// E7  売上高
// E8  営業総利益
// E9  人件費
// E10 別途物流費
// E11 販売管理費計（※E10を含む前提）
// E16 設備費計（開店時備品費含む）
// E18 一般費計
//
// 改修方針:
// - 初年度のズレをなくすため、各項目の10年区分結果を優先利用する
// - つまり E7〜E18 は、各 calc がすでに算出した Excel 準拠の y1/y2/... を使う
// - 各項目の summary が未生成の場合のみ、raw配列→PL data-col 復元→汎用fallback で補完
// - ボタン押下時のみ計算（読み込み時に勝手に動かさない）
(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";

  // 出力セル
  const OUT = {
    y1:     "breakEvenPoint10y_y1",
    y2:     "breakEvenPoint10y_y2",
    y3:     "breakEvenPoint10y_y3",
    y4:     "breakEvenPoint10y_y4",
    y5plus: "breakEvenPoint10y_y5plus",
    total:  "breakEvenPoint10y_total",
  };

  // raw月別・千円
  const RAW = {
    sales:     "__salesK",
    gp:        "__gpK",
    labor:     "__laborK",
    logistics: "__logisticsK",
    sga:       "__salesAdminK",
    facility:  "__facilityK",
    general:   "__generalK",
  };

  // PL data-col
  const COL = {
    sales:     "sales",
    gp:        "gp",
    labor:     "labor",
    logistics: "logistics",
    sga:       "sga",
    facility:  "facility_total",
    general:   "general",
  };

  // 各項目の10年区分 summary グローバル
  const SUMMARY_GLOBAL = {
    sales:     "__sales10yExcel",
    gp:        "__gp10yExcel",
    labor:     "__labor10yExcel",
    logistics: "__logistics10yExcel",
    sga:       "__sga10yExcel",
    facility:  "__facility10yExcel",
    general:   "__general10yExcel",
  };

  // 各項目の10年区分 DOM id prefix
  const SUMMARY_DOM_PREFIX = {
    sales:     "sales10y",
    gp:        "gp10y",
    labor:     "labor10y",
    logistics: "logistics10y",
    sga:       "sga10y",
    facility:  "facility10y",
    general:   "general10y",
  };

  // Excel: /(365/12)
  const DAYS_PER_MONTH = 365 / 12;

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function parseCellNumber(text) {
    const s = String(text ?? "").trim().replace(/,/g, "");
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  function fmt1(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return "0";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(x);
  }

  function setText(id, val) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = val;
  }

  function getSales10yKey() {
    return window.__sales10yKey || null;
  }

  function getArrayOrNull(key, len) {
    const arr = window[key];
    if (!Array.isArray(arr) || arr.length === 0) return null;
    if (arr.length >= len) return arr.slice(0, len).map(toNumber);

    const out = new Array(len).fill(0);
    for (let i = 0; i < len; i++) out[i] = toNumber(arr[i] ?? 0);
    return out;
  }

  function readMonthlyArrayFromPL(plBody, dataCol, len) {
    if (!plBody) return null;
    const trs = Array.from(plBody.querySelectorAll("tr"));
    if (trs.length < len) return null;

    const arr = new Array(len).fill(0);
    for (let i = 0; i < len; i++) {
      const td = trs[i]?.querySelector(`td[data-col="${dataCol}"]`);
      arr[i] = td ? parseCellNumber(td.textContent) : 0;
    }
    return arr;
  }

  function getMonthlyArrayPreferRaw(plBody, rawKey, dataCol, len) {
    const raw = getArrayOrNull(rawKey, len);
    if (raw) return raw.map(toNumber);

    const fromPL = readMonthlyArrayFromPL(plBody, dataCol, len);
    if (fromPL) return fromPL.map(toNumber);

    return Array.from({ length: len }, () => 0);
  }

  function sumArr(arr, s, e) {
    const a = Array.isArray(arr) ? arr : [];
    const start = Math.max(0, s ?? 0);
    const end = Math.min(a.length - 1, e ?? (a.length - 1));
    if (end < start) return 0;

    let acc = 0;
    for (let i = start; i <= end; i++) acc += toNumber(a[i]);
    return acc;
  }

  function safeDiv(a, b) {
    const x = Number(a);
    const y = Number(b);
    if (!Number.isFinite(x) || !Number.isFinite(y) || y === 0) return 0;
    return x / y;
  }

  function bucketToSummaryKey(bucket) {
    return bucket === "total" ? "y10total" : bucket;
  }

  function bucketToDomId(prefix, bucket) {
    return bucket === "total" ? `${prefix}_total` : `${prefix}_${bucket}`;
  }

  function getSummaryBucketValue(summaryObj, bucket) {
    if (!summaryObj || typeof summaryObj !== "object") return NaN;
    const key = bucketToSummaryKey(bucket);
    const v = Number(summaryObj[key]);
    return Number.isFinite(v) ? v : NaN;
  }

  function getDomBucketValue(metric, bucket) {
    const prefix = SUMMARY_DOM_PREFIX[metric];
    if (!prefix) return NaN;
    const id = bucketToDomId(prefix, bucket);
    const el = document.getElementById(id);
    if (!el) return NaN;
    return parseCellNumber(el.textContent);
  }

  /**
   * 汎用fallback
   * 注意:
   * これは「summary/global が取れない場合だけ」の最後の保険。
   * 初年度は salesCalc の salesDenomY1 を使うが、
   * 真の一致は各項目calcが出した summary を優先取得することで担保する。
   */
  function computeFallback10yAvgExcel(monthlyK, key) {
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

    const denomY1 = Number(key?.salesDenomY1);
    const denomY2 = 12;
    const denomY3 = 12;
    const denomY4 = 12;
    const denomY5 = (12 * 6 - 3 + mNo);
    const denom10 = 119.5;

    return {
      y1:     safeDiv(sumY1, denomY1),
      y2:     safeDiv(sumY2, denomY2),
      y3:     safeDiv(sumY3, denomY3),
      y4:     safeDiv(sumY4, denomY4),
      y5plus: safeDiv(sumY5, denomY5),
      total:  safeDiv(sum10, denom10),
      debug: {
        source: "fallback(raw/pl)",
        mNo,
        sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 },
        denoms: { denomY1, denomY2, denomY3, denomY4, denomY5, denom10 }
      }
    };
  }

  function getMetricBucketValue(metric, bucket, fallbackSummary) {
    const summaryGlobalName = SUMMARY_GLOBAL[metric];
    const summaryObj = window[summaryGlobalName];
    const fromSummary = getSummaryBucketValue(summaryObj, bucket);
    if (Number.isFinite(fromSummary)) {
      return { value: fromSummary, source: `${summaryGlobalName}.${bucketToSummaryKey(bucket)}` };
    }

    const fromDom = getDomBucketValue(metric, bucket);
    if (Number.isFinite(fromDom)) {
      return { value: fromDom, source: `dom:${bucketToDomId(SUMMARY_DOM_PREFIX[metric], bucket)}` };
    }

    if (fallbackSummary && Number.isFinite(fallbackSummary[bucket])) {
      return { value: Number(fallbackSummary[bucket]), source: `fallback:${metric}` };
    }

    return { value: 0, source: `zero:${metric}` };
  }

  function calcBreakEvenPoint(avg) {
    const E7  = toNumber(avg.sales);
    const E8  = toNumber(avg.gp);
    const E9  = toNumber(avg.labor);
    const E10 = toNumber(avg.logistics);
    const E11 = toNumber(avg.sga);
    const E16 = toNumber(avg.facility);
    const E18 = toNumber(avg.general);

    // Excel:
    // ((E9+E10+E16+E18)/(1-((((E7-E8)+(E11-E10))/E7))))/(365/12)
    const fixed = E9 + E10 + E16 + E18;
    const varRatio = safeDiv(((E7 - E8) + (E11 - E10)), E7);
    const contrib = 1 - varRatio;

    if (!Number.isFinite(contrib) || contrib <= 0) return 0;

    const beMonthlySales = fixed / contrib;
    const beDailySales = beMonthlySales / DAYS_PER_MONTH;
    return beDailySales;
  }

  function applyBreakEven() {
    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const key = getSales10yKey();
    if (!key?.ranges) {
      console.warn("[breakEvenPointCalc] __sales10yKey が無いため計算できません");
      return;
    }

    const trs = Array.from(plBody.querySelectorAll("tr"));
    const n = trs.length;
    if (!n) return;

    // fallback用の月別配列
    const salesK     = getMonthlyArrayPreferRaw(plBody, RAW.sales,     COL.sales,     n);
    const gpK        = getMonthlyArrayPreferRaw(plBody, RAW.gp,        COL.gp,        n);
    const laborK     = getMonthlyArrayPreferRaw(plBody, RAW.labor,     COL.labor,     n);
    const logisticsK = getMonthlyArrayPreferRaw(plBody, RAW.logistics, COL.logistics, n);
    const sgaK       = getMonthlyArrayPreferRaw(plBody, RAW.sga,       COL.sga,       n);
    const facilityK  = getMonthlyArrayPreferRaw(plBody, RAW.facility,  COL.facility,  n);
    const generalK   = getMonthlyArrayPreferRaw(plBody, RAW.general,   COL.general,   n);

    // fallback summary（summary/globalが無い場合だけ使用）
    const fallbackAvg = {
      sales:     computeFallback10yAvgExcel(salesK, key),
      gp:        computeFallback10yAvgExcel(gpK, key),
      labor:     computeFallback10yAvgExcel(laborK, key),
      logistics: computeFallback10yAvgExcel(logisticsK, key),
      sga:       computeFallback10yAvgExcel(sgaK, key),
      facility:  computeFallback10yAvgExcel(facilityK, key),
      general:   computeFallback10yAvgExcel(generalK, key),
    };

    const buckets = ["y1", "y2", "y3", "y4", "y5plus", "total"];
    const result = {};
    const calcInputs = {};
    const inputSources = {};

    buckets.forEach((b) => {
      const salesVal     = getMetricBucketValue("sales",     b, fallbackAvg.sales);
      const gpVal        = getMetricBucketValue("gp",        b, fallbackAvg.gp);
      const laborVal     = getMetricBucketValue("labor",     b, fallbackAvg.labor);
      const logisticsVal = getMetricBucketValue("logistics", b, fallbackAvg.logistics);
      const sgaVal       = getMetricBucketValue("sga",       b, fallbackAvg.sga);
      const facilityVal  = getMetricBucketValue("facility",  b, fallbackAvg.facility);
      const generalVal   = getMetricBucketValue("general",   b, fallbackAvg.general);

      const avg = {
        sales:     salesVal.value,
        gp:        gpVal.value,
        labor:     laborVal.value,
        logistics: logisticsVal.value,
        sga:       sgaVal.value,
        facility:  facilityVal.value,
        general:   generalVal.value,
      };

      calcInputs[b] = avg;
      inputSources[b] = {
        sales: salesVal.source,
        gp: gpVal.source,
        labor: laborVal.source,
        logistics: logisticsVal.source,
        sga: sgaVal.source,
        facility: facilityVal.source,
        general: generalVal.source,
      };

      result[b] = calcBreakEvenPoint(avg);
    });

    setText(OUT.y1,     fmt1(result.y1));
    setText(OUT.y2,     fmt1(result.y2));
    setText(OUT.y3,     fmt1(result.y3));
    setText(OUT.y4,     fmt1(result.y4));
    setText(OUT.y5plus, fmt1(result.y5plus));
    setText(OUT.total,  fmt1(result.total));

    window.__breakEvenPointDebug = {
      note: "break-even point (thousand-yen/day) Excel formula. precomputed 10y summaries are preferred; raw/pl fallback only if missing.",
      result,
      calcInputs,
      inputSources,
      fallbackAvgMonthly: fallbackAvg,
      usedRaw: {
        sales: !!getArrayOrNull(RAW.sales, n),
        gp: !!getArrayOrNull(RAW.gp, n),
        labor: !!getArrayOrNull(RAW.labor, n),
        logistics: !!getArrayOrNull(RAW.logistics, n),
        sga: !!getArrayOrNull(RAW.sga, n),
        facility: !!getArrayOrNull(RAW.facility, n),
        general: !!getArrayOrNull(RAW.general, n),
      },
      formula: "((E9+E10+E16+E18)/(1-((((E7-E8)+(E11-E10))/E7))))/(365/12)",
      daysPerMonth: DAYS_PER_MONTH,
      sales10yKey: key,
      summaryGlobals: SUMMARY_GLOBAL,
    };

    document.dispatchEvent(new CustomEvent("breakevencalc:updated", { detail: { result } }));
  }

  function attach() {
    const btn = document.getElementById(BTN_ID);
    if (!btn) return;

    btn.addEventListener("click", () => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => applyBreakEven());
        });
      });
    });
  }

  function bootstrap() {
    attach();
  }

  window.breakEvenPointCalc = {
    recalc: applyBreakEven,
    computeFallback10yAvgExcel,
    calcBreakEvenPoint
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();