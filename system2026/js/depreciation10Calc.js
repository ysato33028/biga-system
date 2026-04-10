// ./js/depreciation10Calc.js
(() => {
  "use strict";

  // ===== 入力（千円）=====
  // Excelの「減価償却費(10年償却分)」総額（千円）
  const INPUT_ID = "construction-total-10y";

  // ===== PL表 =====
  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";

  // PL表の該当列ヘッダ
  const TARGET_HEADER_TEXT = "うち10年償却";

  // ★ 生値（月別配列）引き継ぎキー（千円 / 月別）
  const RAW_10Y_KEY = "__depr10K";

  // ★ 10年償却：120ヶ月
  const TERM_MONTHS = 120;

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function fmtInt(n) {
    const fn = window.salesCalc?.fmtInt;
    if (typeof fn === "function") return fn(n);
    return Math.round(Number(n || 0)).toLocaleString();
  }

  function fmtNum3(n) {
    const fn = window.salesCalc?.fmtNum3; // あればそれ優先
    if (typeof fn === "function") return fn(n);
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: 3,
      maximumFractionDigits: 3,
    }).format(Number(n || 0));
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
   * ★Excel式に合わせた「10年区分（平均月次）」の集計
   * 年1: SUM(K2:...)/(15-AT1)
   * 年2-4: /12
   * 年5+: /(12*6-3+AT1)
   * 10年: /120
   *
   * ※ranges は salesCalc が作ったもの（__sales10yKey.ranges）を流用
   */
  function computeDepr10yExcel(monthlyK, sales10yKey) {
    const key = sales10yKey;
    if (!key?.ranges) return null;

    const { ranges } = key;
    const mNo = Number(key.mNo); // AT1相当（3..14）
    if (!Number.isFinite(mNo)) return null;

    const sumY1 = sumArr(monthlyK, 0, ranges.y1_end);
    const sumY2 = sumArr(monthlyK, ranges.y2_start, ranges.y2_end);
    const sumY3 = sumArr(monthlyK, ranges.y3_start, ranges.y3_end);
    const sumY4 = sumArr(monthlyK, ranges.y4_start, ranges.y4_end);
    const sumY5 = sumArr(monthlyK, ranges.y5_start, ranges.y10_end);
    const sum10 = sumArr(monthlyK, 0, ranges.y10_end);

    const denomY1 = (15 - mNo);
    const denomY2 = 12;
    const denomY3 = 12;
    const denomY4 = 12;
    const denomY5 = (12 * 6 - 3 + mNo); // = 69 + AT1
    const denom10 = 120;

    return {
      y1: safeDiv(sumY1, denomY1),
      y2: safeDiv(sumY2, denomY2),
      y3: safeDiv(sumY3, denomY3),
      y4: safeDiv(sumY4, denomY4),
      y5plus: safeDiv(sumY5, denomY5),
      y10total: safeDiv(sum10, denom10),
      debug: {
        mNo,
        sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 },
        denoms: { denomY1, denomY2, denomY3, denomY4, denomY5, denom10 },
        ranges,
      }
    };
  }

  function renderDepr10yExcel(summary) {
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

    const base = window.__sales10yBase; // 売上（分母）

    setVal("depr10y_y1", summary.y1);
    setVal("depr10y_y2", summary.y2);
    setVal("depr10y_y3", summary.y3);
    setVal("depr10y_y4", summary.y4);
    setVal("depr10y_y5plus", summary.y5plus);
    setVal("depr10y_total", summary.y10total);

    if (base) {
      setRatio("depr10y_y1_ratio", ratioPct(summary.y1, base.y1));
      setRatio("depr10y_y2_ratio", ratioPct(summary.y2, base.y2));
      setRatio("depr10y_y3_ratio", ratioPct(summary.y3, base.y3));
      setRatio("depr10y_y4_ratio", ratioPct(summary.y4, base.y4));
      setRatio("depr10y_y5plus_ratio", ratioPct(summary.y5plus, base.y5plus));
      setRatio("depr10y_total_ratio", ratioPct(summary.y10total, base.y10total));
    }
  }

  function applyDepr10ToPL() {
    const inputEl = document.getElementById(INPUT_ID);
    const plBody = document.getElementById(PL_BODY_ID);
    if (!inputEl || !plBody) return;

    const tableEl = plBody.closest("table");
    const colIdx = findColumnIndexByHeaderText(tableEl, TARGET_HEADER_TEXT);
    if (colIdx < 0) {
      console.warn(`[depreciation10Calc] ヘッダ「${TARGET_HEADER_TEXT}」列が見つかりません`);
      return;
    }

    const total10y = toNumber(inputEl.value); // 千円
    const monthly = total10y / TERM_MONTHS;   // 千円/月（1〜120ヶ月目のみ）

    const rows = Array.from(plBody.querySelectorAll("tr"));
    const n = rows.length;

    // ★ 生値（月別配列）：1..120はmonthly、それ以降0（※PLの初月0.5にはしない：減価償却は定額）
    const raw = Array.from({ length: n }, (_, i) => (i < TERM_MONTHS ? monthly : 0));
    window[RAW_10Y_KEY] = raw.map(toNumber);

    // PL表へ反映（各月ごと）
    rows.forEach((tr, i) => {
      ensureCellCount(tr, colIdx + 1);
      tr.children[colIdx].textContent = fmtNum3(raw[i]); // 整数表示
    });

    // ★10年区分（Excel式）＋構成比
    const key = window.__sales10yKey; // salesCalc側が set しているキー
    const depr10y = computeDepr10yExcel(window[RAW_10Y_KEY], key);
    window.__depr10yExcel = depr10y;
    renderDepr10yExcel(depr10y);

    // Debug & event
    window.__depr10Debug = { total10y, monthly, termMonths: TERM_MONTHS, n };
    document.dispatchEvent(
      new CustomEvent("depr10calc:updated", { detail: { total10y, monthly, raw: window[RAW_10Y_KEY], depr10y } })
    );
  }

  function attach() {
    // ① 計算ボタンに追従
    const btn = document.getElementById(BTN_ID);
    if (btn) btn.addEventListener("click", () => requestAnimationFrame(() => applyDepr10ToPL()));

    // ② salesCalcが再描画したら追従（行が作り直されるため）
    document.addEventListener("salescalc:updated", () => requestAnimationFrame(() => applyDepr10ToPL()));

    // ③ 入力が変わったら即反映
    const inputEl = document.getElementById(INPUT_ID);
    if (inputEl) {
      inputEl.addEventListener("input", () => applyDepr10ToPL());
      inputEl.addEventListener("change", () => applyDepr10ToPL());
    }

    // ④ 初期表示（読み込み順の保険）
    applyDepr10ToPL();
    setTimeout(applyDepr10ToPL, 0);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", attach);
  } else {
    attach();
  }
})();
