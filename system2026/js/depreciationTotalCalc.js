// ./js/depreciationTotalCalc.js
(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";
  const OPENING_INPUT_ID = "plannedOpeningDate";

  const COL_10Y = "うち10年償却";
  const COL_20Y = "うち20年償却";
  const COL_TOTAL = "うち減価償却費計";

  // 生値引き継ぎキー（千円・月別配列）
  const RAW_10Y_KEY = "__depr10K";
  const RAW_20Y_KEY = "__depr20K";
  const RAW_TOTAL_KEY = "__deprTotalK";

  // 償却期間（月）
  const DEPR10_MONTHS = 120; // 10年
  const DEPR20_MONTHS = 240; // 20年

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function fmtInt(n) {
    const fn = window.salesCalc?.fmtInt;
    if (typeof fn === "function") return fn(n);
    return Math.round(Number(n || 0)).toLocaleString();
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

  function parseCellNumber(text) {
    const s = String(text || "").trim().replace(/,/g, "");
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  function formatNumberWithCommas(n, digits = 0) {
    if (!Number.isFinite(n)) return "";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(n);
  }

  function getArrayOrNull(name, len) {
    const arr = window[name];
    if (Array.isArray(arr) && arr.length >= len) return arr;
    return null;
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

  function parseYmd(str) {
    const s = String(str || "").trim();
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

    // salesCalc parser を優先
    const parseOpenInput = window.salesCalc?.parseOpenInput;
    if (typeof parseOpenInput === "function" && s) {
      try {
        const o = parseOpenInput(s);
        return { year: o.year, month: o.month, day: o.day || 1 };
      } catch (_) {}
    }

    const ymd = parseYmd(s);
    if (ymd) return ymd;

    // 月だけ入力のフォールバック
    const n = Number(s);
    if (Number.isFinite(n) && n >= 1 && n <= 12) {
      const now = new Date();
      return { year: now.getFullYear(), month: n, day: 1 };
    }

    throw new Error(`開店日フォーマット不正: ${input}`);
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
    const raw = document.getElementById(OPENING_INPUT_ID)?.value || "";
    try {
      return parseOpenInputSafe(raw);
    } catch (_) {
      return parseOpeningDateFallbackFromPL(plBody);
    }
  }

  function fiscalYearOf(y, m) {
    // 3-12: y年度, 1-2: (y-1)年度
    return (m >= 3) ? y : (y - 1);
  }

  function nextYM(y, m) {
    let yy = y, mm = m + 1;
    if (mm > 12) { mm = 1; yy += 1; }
    return { year: yy, month: mm };
  }

  function setTextIfExists(id, value, formatter = fmtInt) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = formatter(value);
  }

  /**
   * cb1/cb3 は sales10yKey の Excel区分で平均月次
   * （depr10Calc / depr20Calc と同じ思想）
   */
  function computeByExcelBucket(monthlyK, sales10yKey, bucket) {
    const key = sales10yKey;
    if (!key?.ranges) return 0;

    const { ranges } = key;
    const mNo = Number(key.mNo);
    if (!Number.isFinite(mNo)) return 0;

    if (bucket === "y1") {
      const sum = sumArr(monthlyK, 0, ranges.y1_end);
      return safeDiv(sum, (15 - mNo));
    }
    if (bucket === "y3") {
      const sum = sumArr(monthlyK, ranges.y3_start, ranges.y3_end);
      return safeDiv(sum, 12);
    }
    return 0;
  }


  /**
   * cb5 / cb10 は「年度単年（3月〜翌2月）」平均月次
   *  - 5年目 : fy0 + 4（2030/3〜2031/2）
   *  - 10年目: fy0 + 10（2036/3〜2037/2）
   *
   * 重要:
   *   10年目で償却終了が年度途中に来る場合、0月を分母に含めると過小化(例:330)するため、
   *   有効月(>0)のみで平均を取る。
   */
  function computeCannibalSingleFiscalYear(monthlyK, openInfo, nthYear) {
    if (!openInfo) {
      return { avgMonthlyK: 0, sumK: 0, months: 0, activeMonths: 0 };
    }

    const fy0 = fiscalYearOf(openInfo.year, openInfo.month);
    const targetFY = (nthYear === 5)
      ? (fy0 + 4)
      : (nthYear === 10)
        ? (fy0 + 10)
        : (fy0 + (nthYear - 1));

    let y = targetFY;
    let m = 3; // 3月始まり
    let sumK = 0;
    let activeMonths = 0;

    for (let i = 0; i < 12; i++) {
      const offset = (y - openInfo.year) * 12 + (m - openInfo.month);
      const v = offset >= 0 ? Number(monthlyK?.[offset] ?? 0) : 0;

      sumK += v;
      if (v > 0) activeMonths += 1; // ← 0月を分母から除外

      const nx = nextYM(y, m);
      y = nx.year;
      m = nx.month;
    }

    // Excel合わせ: 有効月がある場合は有効月平均、なければ0
    const denom = activeMonths > 0 ? activeMonths : 12;
    const avgMonthlyK = activeMonths > 0 ? (sumK / denom) : 0;

    return {
      startY: targetFY,
      startM: 3,
      endY: targetFY + 1,
      endM: 2,
      months: 12,
      activeMonths,
      sumK,
      avgMonthlyK,
    };
  }


  function renderCannibalDeprNewStore(monthlyTotalK, plBody) {
    const openInfo = getOpeningInfo(plBody);
    const key = window.__sales10yKey;

    const cb1 = computeByExcelBucket(monthlyTotalK, key, "y1");
    const cb3 = computeByExcelBucket(monthlyTotalK, key, "y3");

    const y5single = computeCannibalSingleFiscalYear(monthlyTotalK, openInfo, 5);
    const y10single = computeCannibalSingleFiscalYear(monthlyTotalK, openInfo, 10);

    const map = [
      { prefix: "cb1", v: cb1 },
      { prefix: "cb3", v: cb3 },
      { prefix: "cb5", v: y5single.avgMonthlyK },
      { prefix: "cb10", v: y10single.avgMonthlyK },
    ];

    map.forEach(({ prefix, v }) => {
      setTextIfExists(`${prefix}_depr_new`, v, fmtInt);
      setTextIfExists(`${prefix}_depr_total`, v, fmtInt); // 既存店加算ロジックで後上書き可
    });

    window.__cannibalDeprTotalNewStoreDebug = {
      openInfo,
      cb1,
      cb3,
      y5single,
      y10single,
      renderedAt: new Date().toISOString(),
    };
  }

  function applyTotal() {
    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const tableEl = plBody.closest("table");
    const idx10 = findColumnIndexByHeaderText(tableEl, COL_10Y);
    const idx20 = findColumnIndexByHeaderText(tableEl, COL_20Y);
    const idxTot = findColumnIndexByHeaderText(tableEl, COL_TOTAL);

    if (idx10 < 0 || idx20 < 0 || idxTot < 0) {
      console.warn("[depreciationTotalCalc] 必要な列が見つかりません", { idx10, idx20, idxTot });
      return;
    }

    const trs = Array.from(plBody.querySelectorAll("tr"));
    const n = trs.length;
    if (!n) return;

    const raw10 = getArrayOrNull(RAW_10Y_KEY, n);
    const raw20 = getArrayOrNull(RAW_20Y_KEY, n);

    const totals = new Array(n).fill(0);

    for (let i = 0; i < n; i++) {
      const tr = trs[i];
      ensureCellCount(tr, Math.max(idx10, idx20, idxTot) + 1);

      // 元値取得（raw優先）
      let v10 = raw10 ? toNumber(raw10[i]) : parseCellNumber(tr.children[idx10]?.textContent);
      let v20 = raw20 ? toNumber(raw20[i]) : parseCellNumber(tr.children[idx20]?.textContent);

      // 償却期間超えは0
      if (i >= DEPR10_MONTHS) v10 = 0;
      if (i >= DEPR20_MONTHS) v20 = 0;

      const total = v10 + v20;
      totals[i] = total;

      tr.children[idxTot].textContent = formatNumberWithCommas(total, 3);
      tr.children[idxTot].dataset.raw = String(total);
    }

    // 生値公開
    window[RAW_TOTAL_KEY] = totals.map(toNumber);

    // ★カニバリ新店へ反映（cb1/cb3/cb5/cb10）
    renderCannibalDeprNewStore(window[RAW_TOTAL_KEY], plBody);

    window.__deprTotalDebug = {
      note: "depr total = depr10 + depr20 (thousand-yen); forced zero after 120/240 months",
      usedRaw10: !!raw10,
      usedRaw20: !!raw20,
      depr10Months: DEPR10_MONTHS,
      depr20Months: DEPR20_MONTHS,
      totals,
      cannibal: window.__cannibalDeprTotalNewStoreDebug,
    };

    document.dispatchEvent(
      new CustomEvent("deprtotalcalc:updated", { detail: { totals, cannibal: window.__cannibalDeprTotalNewStoreDebug } })
    );
  }

  function attach() {
    // 計算ボタン
    const btn = document.getElementById(BTN_ID);
    if (btn) {
      btn.addEventListener("click", () => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => applyTotal());
        });
      });
    }

    // salesCalc再描画時にも再計算
    document.addEventListener("salescalc:updated", () => {
      requestAnimationFrame(() => applyTotal());
    });

    // 開店日変更時にも再計算（cb5/cb10に効く）
    const openEl = document.getElementById(OPENING_INPUT_ID);
    if (openEl) {
      openEl.addEventListener("input", () => applyTotal());
      openEl.addEventListener("change", () => applyTotal());
    }

    // 初期計算
    applyTotal();
    setTimeout(applyTotal, 0);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", attach);
  } else {
    attach();
  }
})();
