// logisticsCostCalc.js
(function () {
  "use strict";

  /**
   * 別途物流費（千円）
   * - 入力フォームの「千円/月」を基準にする
   * - 初月のみ *0.5（＝salesCalcの row.fraction を使う）
   * - 2ヶ月目以降は *1.0（fraction=1）
   * - 初期表示でも埋まる（ボタン押下前もOK）
   * - salesCalcの再計算にも追従
   */

  const defaults = {
    logisticsCostK: 0,
    debug: false,
  };

  function fmtInt(x) {
    return Math.round(Number(x || 0)).toLocaleString();
  }

  function getSettingsFromUI() {
    const raw = document.getElementById("logistics-cost")?.value;
    const logisticsCostK = (raw !== undefined && raw !== "" && Number.isFinite(Number(raw)))
      ? Number(raw)
      : defaults.logisticsCostK;

    return { logisticsCostK, debug: defaults.debug };
  }

  function calcLogisticsK(row, settings) {
    const baseK = Number(settings.logisticsCostK || 0);
    const fraction = Number(row?.fraction ?? 1); // 初月0.5 / それ以外1
    const totalK = baseK * fraction;
    return { totalK, baseK, fraction };
  }

  function writeToPL(results) {
    const tbody = document.getElementById("plBody");
    if (!tbody) return;

    const trs = Array.from(tbody.querySelectorAll("tr"));
    trs.forEach((tr, i) => {
      // 「うち別途物流費」は 8列目（th含めて数えると）
      // 1:年月 2:月 3:売上 4:日販 5:総利益 6:人件費 7:販管費計 8:別途物流費
      const td = tr.querySelector("td:nth-child(8)");
      if (!td) return;
      td.classList.add("mono");
      td.textContent = fmtInt(results[i]?.totalK ?? 0);
    });
  }

  // ==========================
  // ⑥ 10年サマリー（Excel互換：__sales10yKey の ranges/denoms を流用）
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

  function ratioPct(num, den) {
    const fn = window.salesCalc?.ratioPct;
    if (typeof fn === "function") return fn(num, den);
    const a = Number(num), b = Number(den);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return 0;
    return (a / b) * 100;
  }

  function fmtPct1(p) {
    const fn = window.salesCalc?.fmtPct1;
    if (typeof fn === "function") return fn(p);
    const x = Number(p || 0);
    return `${x.toFixed(1)}%`;
  }

  /** 売上と同じキーで 10y区分（平均月次）を作る */
  function computeLogi10yExcel(monthlyLogiK, sales10yKey) {
    const key = sales10yKey;
    if (!key?.ranges || !key?.denoms) return null;

    const { ranges, denoms } = key;

    const sumY1 = sumArr(monthlyLogiK, 0, ranges.y1_end);
    const sumY2 = sumArr(monthlyLogiK, ranges.y2_start, ranges.y2_end);
    const sumY3 = sumArr(monthlyLogiK, ranges.y3_start, ranges.y3_end);
    const sumY4 = sumArr(monthlyLogiK, ranges.y4_start, ranges.y4_end);
    const sumY5 = sumArr(monthlyLogiK, ranges.y5_start, ranges.y10_end);
    const sum10 = sumArr(monthlyLogiK, 0, ranges.y10_end);

    return {
      y1:      safeDiv(sumY1, denoms.denomY1),
      y2:      safeDiv(sumY2, denoms.denomY2),
      y3:      safeDiv(sumY3, denoms.denomY3),
      y4:      safeDiv(sumY4, denoms.denomY4),
      y5plus:  safeDiv(sumY5, denoms.denomY5),
      y10total:safeDiv(sum10, denoms.denom10),
      sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 },
      key
    };
  }

  function renderLogi10yExcel(summary) {
    if (!summary) return;

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = fmtInt(v); // 物流費は整数でOK（Excel例も 0）
    };

    const setRatio = (id, pct) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = fmtPct1(pct);
    };

    const base = window.__sales10yBase; // 売上（分母）
    setVal("logi10y_y1", summary.y1);
    setVal("logi10y_y2", summary.y2);
    setVal("logi10y_y3", summary.y3);
    setVal("logi10y_y4", summary.y4);
    setVal("logi10y_y5plus", summary.y5plus);
    setVal("logi10y_total", summary.y10total);

    if (base) {
      setRatio("logi10y_y1_ratio", ratioPct(summary.y1, base.y1));
      setRatio("logi10y_y2_ratio", ratioPct(summary.y2, base.y2));
      setRatio("logi10y_y3_ratio", ratioPct(summary.y3, base.y3));
      setRatio("logi10y_y4_ratio", ratioPct(summary.y4, base.y4));
      setRatio("logi10y_y5plus_ratio", ratioPct(summary.y5plus, base.y5plus));
      setRatio("logi10y_total_ratio", ratioPct(summary.y10total, base.y10total));
    }
  }


  function debugToConsole(rows, results) {
    const head = results.slice(0, 18).map((r, i) => ({
      ym: rows[i]?.ymLabel,
      baseK: r.baseK,
      fraction: r.fraction,
      logisticsK: r.totalK,
    }));
    console.table(head);
  }

  function applyIfReady() {
    const rows = window.__plRows || [];
    if (!Array.isArray(rows) || rows.length === 0) return;

    const tbody = document.getElementById("plBody");
    const hasRows = tbody && tbody.querySelectorAll("tr").length > 0;
    if (!hasRows) return;

    const settings = getSettingsFromUI();
    const results = rows.map(r => calcLogisticsK(r, settings));
    writeToPL(results);

    window.__logisticsDebug = { settings, results };
    document.dispatchEvent(new CustomEvent("logisticscalc:updated", { detail: { settings, results } }));

    if (settings.debug) debugToConsole(rows, results);
  }

  function recalc(rowsArg) {
    const rows = rowsArg || window.__plRows || [];
    if (!Array.isArray(rows) || rows.length === 0) return;

    const settings = getSettingsFromUI();
    const results = rows.map(r => calcLogisticsK(r, settings));

    writeToPL(results);

    // ★追加：物流費の月別「生値」(千円) を公開
    window.__logisticsK = results.map(x => Number(x?.totalK ?? 0));

    // ★追加：10年サマリー（Excel区分）＋ 構成比
    const sales10yKey = window.__sales10yKey; // salesCalcが作る ranges/denoms
    const logi10y = computeLogi10yExcel(window.__logisticsK, sales10yKey);

    window.__logi10yExcel = logi10y; // 他項目合算にも使える
    renderLogi10yExcel(logi10y);

    document.dispatchEvent(new CustomEvent("logistics10y:updated", { detail: { logi10y } }));

    window.__logisticsDebug = { settings, results };
    document.dispatchEvent(new CustomEvent("logisticscalc:updated", { detail: { settings, results } }));

    if (settings.debug) debugToConsole(rows, results);
  }

  function bootstrap() {
    // salesCalcが更新されたら追従（ボタン押下含む）
    document.addEventListener("salescalc:updated", (ev) => recalc(ev?.detail?.rows));

    // 入力が変わったら即反映
    const input = document.getElementById("logistics-cost");
    if (input) {
      input.addEventListener("input", () => recalc());
      input.addEventListener("change", () => recalc());
    }

    // ★初期表示でも埋める（売上や人件費と同じ）
    applyIfReady();
    setTimeout(applyIfReady, 0); // 読み込み順の保険
  }

  window.logisticsCostCalc = { recalc };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();
