// ./js/sgaTotalCalc.js
// （完全一致：生値配列を優先して合算 + Excel10年区分 + 構成比 + カニバリ新店反映）
// - 初年度10y集計(y1)は Excel式
//   =SUM(PL!$Q2:INDIRECT("PL!$Q"&(16-入力!$AT$1)))/(DATE(E3+1,2,29)-入力!AT3)*30
//   に合わせて「実日数÷30」分母で計算
// - 各月の合算ロジックは変更しない
(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";
  const OPENING_INPUT_ID = "plannedOpeningDate";

  // ヘッダ名（表示セルに書くために使う）
  const COL_LABOR = "人件費";
  const COL_SGA = "販売管理費計";
  const COL_FACILITY = "設備費合計";
  const COL_GENERAL = "一般費計";
  const COL_TOTAL = "販売一般管理費合計"; // Q列

  // 生値（月別・千円）を引き継ぐキー名（windowに格納）
  const RAW_LABOR_KEY = "__laborK";
  const RAW_SGA_KEY = "__salesAdminK";   // 販売管理費計（月別生値）
  const RAW_FACILITY_KEY = "__facilityK";
  const RAW_GENERAL_KEY = "__generalK";

  // 計算結果（月別・千円）
  const RAW_TOTAL_KEY = "__sgaTotalK";

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function parseCellNumber(text) {
    const s = String(text ?? "").trim().replace(/,/g, "");
    const n = Number(s);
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

  function formatNumberWithCommas(n, digits = 0) {
    if (!Number.isFinite(n)) return "";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(n);
  }

  function getRawArrayOrNull(key, len) {
    const arr = window[key];
    if (!Array.isArray(arr) || arr.length === 0) return null;
    if (arr.length >= len) return arr.slice(0, len).map(toNumber);

    const out = new Array(len).fill(0);
    for (let i = 0; i < len; i++) out[i] = toNumber(arr[i] ?? 0);
    return out;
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

  // ===== Excel 10年区分（平均月次） =====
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

  /**
   * 販売一般管理費合計（Q列）Excel式に一致
   * 年1: SUM(Q2:...)/(elapsedDays/30)
   * 年2-4: /12
   * 年5+: /(12*6-3+AT1)
   * 10年: /119.5
   */
  function computeSgaTotal10yExcel(monthlyK, sales10yKey, plRows) {
    const key = sales10yKey;
    if (!key?.ranges) return null;

    const { ranges } = key;
    const mNo = Number(key.mNo); // AT1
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
    const denomY5 = (12 * 6 - 3 + mNo); // 69 + AT1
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
        y1Rule: 'Excel: SUM(Q2:Q(16-AT1)) / (DATE(E3+1,2,29)-AT3) * 30',
        keySnapshot: {
          salesDenomY1: key?.salesDenomY1,
          elapsedDaysY1: key?.elapsedDaysY1,
          monthCountY1: key?.monthCountY1,
          initialFraction: key?.initialFraction,
        }
      }
    };
  }

  function renderSgaTotal10yExcel(summary) {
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

    setVal("sgatotal10y_y1", summary.y1);
    setVal("sgatotal10y_y2", summary.y2);
    setVal("sgatotal10y_y3", summary.y3);
    setVal("sgatotal10y_y4", summary.y4);
    setVal("sgatotal10y_y5plus", summary.y5plus);
    setVal("sgatotal10y_total", summary.y10total);

    if (base) {
      setRatio("sgatotal10y_y1_ratio", ratioPct(summary.y1, base.y1));
      setRatio("sgatotal10y_y2_ratio", ratioPct(summary.y2, base.y2));
      setRatio("sgatotal10y_y3_ratio", ratioPct(summary.y3, base.y3));
      setRatio("sgatotal10y_y4_ratio", ratioPct(summary.y4, base.y4));
      setRatio("sgatotal10y_y5plus_ratio", ratioPct(summary.y5plus, base.y5plus));
      setRatio("sgatotal10y_total_ratio", ratioPct(summary.y10total, base.y10total));
    }
  }

  // ===== カニバリ新店（cb1/cb3/cb5/cb10） =====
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
    try {
      if (typeof window.salesCalc?.getResolvedOpenInfo === "function") {
        return window.salesCalc.getResolvedOpenInfo();
      }
    } catch (_) {}

    const raw = document.getElementById(OPENING_INPUT_ID)?.value || "";
    try {
      return parseOpenInputSafe(raw);
    } catch (_) {
      return parseOpeningDateFallbackFromPL(plBody);
    }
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
   * 開店月を起点に n年目の12か月（オフセット）を平均月次で返す
   * n=5  -> 48..59
   * n=10 -> 108..119
   */
  function computeCannibalNthYearByOffset(monthlyK, nthYear) {
    const arr = Array.isArray(monthlyK) ? monthlyK : [];
    const y = Number(nthYear);

    if (!Number.isFinite(y) || y < 1) {
      return { startOffset: 0, endOffset: -1, months: 0, sumK: 0, avgMonthlyK: 0 };
    }

    const startOffset = (y - 1) * 12;
    const endOffset = startOffset + 11;

    let sumK = 0;
    let months = 0;

    for (let i = startOffset; i <= endOffset; i++) {
      const v = Number(arr[i] ?? 0);
      sumK += v;
      months += 1;
    }

    const avgMonthlyK = months > 0 ? (sumK / months) : 0;

    return {
      startOffset,
      endOffset,
      months,
      sumK,
      avgMonthlyK,
    };
  }

  function computeCannibalFiscalYearSingle(monthlyK, openInfo, fiscalYearOffsetFromOpenFY) {
    const arr = Array.isArray(monthlyK) ? monthlyK : [];
    if (!openInfo) {
      return { months: 0, sumK: 0, avgMonthlyK: 0, startY: 0, startM: 0, endY: 0, endM: 0 };
    }

    const fy0 = (openInfo.month >= 3) ? openInfo.year : (openInfo.year - 1);
    const targetFY = fy0 + Number(fiscalYearOffsetFromOpenFY || 0);

    let y = targetFY;
    let m = 3;
    let sumK = 0;
    let months = 0;

    for (let i = 0; i < 12; i++) {
      const offset = (y - openInfo.year) * 12 + (m - openInfo.month);
      const v = (offset >= 0) ? Number(arr[offset] ?? 0) : 0;
      sumK += v;
      months += 1;

      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }

    return {
      startY: targetFY,
      startM: 3,
      endY: targetFY + 1,
      endM: 2,
      months,
      sumK,
      avgMonthlyK: months > 0 ? (sumK / months) : 0,
    };
  }

  function renderCannibalSgaTotalNewStore(monthlyTotalK, plBody, plRows) {
    const key = window.__sales10yKey;
    const openInfo = getOpeningInfo(plBody);

    const cb1 = computeByExcelBucket(monthlyTotalK, key, plRows, "y1");
    const cb3 = computeByExcelBucket(monthlyTotalK, key, plRows, "y3");

    const y5single = computeCannibalFiscalYearSingle(monthlyTotalK, openInfo, 4);
    const y10single = computeCannibalNthYearByOffset(monthlyTotalK, 10);

    const map = [
      { prefix: "cb1", v: cb1 },
      { prefix: "cb3", v: cb3 },
      { prefix: "cb5", v: y5single.avgMonthlyK },
      { prefix: "cb10", v: y10single.avgMonthlyK },
    ];

    map.forEach(({ prefix, v }) => {
      setTextIfExists(`${prefix}_sgaTotal_new`, v, fmtInt);
      setTextIfExists(`${prefix}_sgaTotal_total`, v, fmtInt);
    });

    window.__cannibalSgaTotalNewStoreDebug = {
      openInfo,
      cb1,
      cb3,
      y5single,
      y10single,
      y1Meta: resolveInitialYearMeta(plRows, key),
      renderedAt: new Date().toISOString(),
    };
  }

  function applySgaTotal(rowsArg) {
    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const tableEl = plBody.closest("table");

    const idxTotal = findColumnIndexByHeaderText(tableEl, COL_TOTAL);
    if (idxTotal < 0) {
      console.warn("[sgaTotalCalc] ヘッダ「販売一般管理費合計」列が見つかりません");
      return;
    }

    const idxLabor = findColumnIndexByHeaderText(tableEl, COL_LABOR);
    const idxSga = findColumnIndexByHeaderText(tableEl, COL_SGA);
    const idxFacility = findColumnIndexByHeaderText(tableEl, COL_FACILITY);
    const idxGeneral = findColumnIndexByHeaderText(tableEl, COL_GENERAL);

    const rows = Array.from(plBody.querySelectorAll("tr"));
    const n = rows.length;
    if (n === 0) return;

    const plRows = Array.isArray(rowsArg) && rowsArg.length
      ? rowsArg
      : (Array.isArray(window.__plRows) ? window.__plRows : []);

    const laborRaw = getRawArrayOrNull(RAW_LABOR_KEY, n);
    const sgaRaw = getRawArrayOrNull(RAW_SGA_KEY, n);
    const facilityRaw = getRawArrayOrNull(RAW_FACILITY_KEY, n);
    const generalRaw = getRawArrayOrNull(RAW_GENERAL_KEY, n);

    const canUseRaw = laborRaw && sgaRaw && facilityRaw && generalRaw;

    const totalArr = new Array(n).fill(0);

    rows.forEach((tr, i) => {
      ensureCellCount(tr, idxTotal + 1);

      let labor, sga, facility, general;

      if (canUseRaw) {
        labor = Number(laborRaw[i] ?? 0);
        sga = Number(sgaRaw[i] ?? 0);
        facility = Number(facilityRaw[i] ?? 0);
        general = Number(generalRaw[i] ?? 0);
      } else {
        if ([idxLabor, idxSga, idxFacility, idxGeneral].some(x => x < 0)) {
          console.warn("[sgaTotalCalc] 生値がなく、かつ必要列も見つからないため計算できません");
          return;
        }
        ensureCellCount(tr, Math.max(idxLabor, idxSga, idxFacility, idxGeneral) + 1);

        labor = parseCellNumber(tr.children[idxLabor]?.textContent);
        sga = parseCellNumber(tr.children[idxSga]?.textContent);
        facility = parseCellNumber(tr.children[idxFacility]?.textContent);
        general = parseCellNumber(tr.children[idxGeneral]?.textContent);
      }

      const total = (labor || 0) + (sga || 0) + (facility || 0) + (general || 0);
      totalArr[i] = total;

      tr.children[idxTotal].textContent = formatNumberWithCommas(total, 0);
      tr.children[idxTotal].dataset.raw = String(total);
    });

    window[RAW_TOTAL_KEY] = totalArr.map(toNumber);

    const key = window.__sales10yKey;
    const summary = computeSgaTotal10yExcel(window[RAW_TOTAL_KEY], key, plRows);
    window.__sgaTotal10yExcel = summary;
    renderSgaTotal10yExcel(summary);

    renderCannibalSgaTotalNewStore(window[RAW_TOTAL_KEY], plBody, plRows);

    window.__sgaTotalDebug = {
      canUseRaw,
      usedRawKeys: {
        labor: !!laborRaw,
        sga: !!sgaRaw,
        facility: !!facilityRaw,
        general: !!generalRaw
      },
      totalArr,
      summary,
      cannibal: window.__cannibalSgaTotalNewStoreDebug,
      plRowsLength: Array.isArray(plRows) ? plRows.length : 0,
      note: "Q (SGA total) = labor + sga + facility + general. unit=thousand-yen",
    };

    document.dispatchEvent(new CustomEvent("sgatotalcalc:updated", {
      detail: {
        rows: plRows,
        totalArr,
        summary,
        cannibal: window.__cannibalSgaTotalNewStoreDebug
      }
    }));
  }

  function rafApply(ev) {
    const rowsArg = ev?.detail?.rows;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => applySgaTotal(rowsArg));
      });
    });
  }

  function bootstrap() {
    const btn = document.getElementById(BTN_ID);
    if (btn) btn.addEventListener("click", rafApply);

    document.addEventListener("salescalc:updated", rafApply);

    document.addEventListener("laborcalc:updated", () => applySgaTotal());
    document.addEventListener("sgacalc:updated", () => applySgaTotal());
    document.addEventListener("facilitycalc:updated", () => applySgaTotal());
    document.addEventListener("generalexpensecalc:updated", () => applySgaTotal());

    const openEl = document.getElementById(OPENING_INPUT_ID);
    if (openEl) {
      openEl.addEventListener("input", () => applySgaTotal());
      openEl.addEventListener("change", () => applySgaTotal());
    }

    applySgaTotal();
    setTimeout(applySgaTotal, 0);
  }

  window.sgaTotalCalc = {
    recalc: applySgaTotal,
    computeSgaTotal10yExcel,
    resolveInitialYearMeta
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();