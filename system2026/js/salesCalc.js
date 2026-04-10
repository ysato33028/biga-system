// salesCalc.js（丸ごと差し替え）
(function () {
  "use strict";

  /** =========================
   *  Excel一致（月度指数・日数・合計日数）※年度順：3→…→2
   * ========================= */
  const monthIndices = [
    { month: 3,  index: 0.973253301320528, days: 31 },
    { month: 4,  index: 0.999759903961585, days: 30 },
    { month: 5,  index: 1.00091236494598,  days: 31 },
    { month: 6,  index: 1.02223289315726,  days: 30 },
    { month: 7,  index: 1.04182472989196,  days: 31 },
    { month: 8,  index: 1.01358943577431,  days: 31 },
    { month: 9,  index: 1.02626650660264,  days: 30 },
    { month: 10, index: 1.00955582232893,  days: 31 },
    { month: 11, index: 0.985354141656663, days: 30 },
    { month: 12, index: 0.962304921968787, days: 31 },
    { month: 1,  index: 0.962304921968787, days: 31 },
    { month: 2,  index: 1.00264105642257,  days: 28 },
  ];

  const monthMap = new Map(monthIndices.map(x => [x.month, x]));
  const fiscalMonths = monthIndices.map(x => x.month); // [3,4,5,...,2]

  /** 年度指数（fallback用。基本は salesPlusAdded_y1〜y4 から動的生成） */
  const defaultYearIndices = {
    existing: [0.815077566555265, 0.853743166275528, 1.0, 1.01849224334447, 1.01849224334447, 1.01849224334447, 1.01849224334447],
    new:      [0.75, 0.88, 1.0, 1.10, 1.18, 1.18, 1.18],
  };

  const salesPlusAddedIdMap = {
    1: "salesPlusAdded_y1",
    2: "salesPlusAdded_y2",
    3: "salesPlusAdded_y3",
    4: "salesPlusAdded_y4",
  };

  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  // ★ ここを固定化
  const FIXED_CALC_YEARS = 10;
  const FIXED_CALC_MONTHS = 120;

  const LOCKED_YEARS_KEY = "__salesCalcLockedYears";
  const LOCKED_YEARS_SOURCE_KEY = "__salesCalcLockedYearsSource";
  const EXCEL_IMPORTED_YEARS_KEY = "__salesCalcExcelImportedYears";
  const EXCEL_IMPORTED_YEARS_SOURCE_KEY = "__salesCalcExcelImportedYearsSource";

  /** 表示用：整数（千円） */
  function fmtInt(value) {
    const x = Number(value || 0);
    if (!Number.isFinite(x)) return "0";
    return x.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  }

  /** 表示用：日販は小数点第3位 */
  function fmtDaily3(value) {
    const x = Number(value || 0);
    if (!Number.isFinite(x)) return "0.000";
    return x.toLocaleString(undefined, { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  }

  /** 表示用：構成比(%) 小数1桁 */
  function fmtPct1(value) {
    const x = Number(value || 0);
    if (!Number.isFinite(x)) return "0.0%";
    return `${x.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  }

  /** PL項目側が構成比を出す共通関数 */
  function ratioPct(num, den) {
    const a = Number(num);
    const b = Number(den);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return 0;
    return (a / b) * 100;
  }

  function safeDiv(a, b) {
    return (Number.isFinite(a) && Number.isFinite(b) && b !== 0) ? (a / b) : 0;
  }

  function readNumericValueById(id) {
    const raw = document.getElementById(id)?.value ?? "";
    const num = Number(raw);
    return Number.isFinite(num) ? num : NaN;
  }

  function readSalesPlusAddedByYear(yearNo) {
    const id = salesPlusAddedIdMap[yearNo];
    if (!id) return NaN;
    return readNumericValueById(id);
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function getNodeTextOrValue(el) {
    if (!el) return "";
    if ("value" in el && String(el.value || "").trim()) {
      return String(el.value || "").trim();
    }
    return String(el.textContent || "").trim();
  }

  function normalizeLabelText(s) {
    return String(s || "")
      .replace(/[：:]/g, "")
      .replace(/\s+/g, "")
      .trim();
  }

  function getSpotCardValueByLabel(labelText) {
    const target = normalizeLabelText(labelText);
    const cards = document.querySelectorAll("#spotFieldContainer .spot-card, .spot-card");

    for (const card of cards) {
      const labelEl = card.querySelector(".spot-label");
      const valueEl = card.querySelector(".spot-value");
      if (!labelEl || !valueEl) continue;

      const label = normalizeLabelText(labelEl.textContent || "");
      if (label !== target) continue;

      const value = getNodeTextOrValue(valueEl);
      if (value) return value;
    }

    return "";
  }

  /**
   * salesPlusAdded_y1〜y4 を 3年目=1.0 基準の係数へ変換
   * 5年目以降は 4年目係数を継続利用
   */
  function buildDynamicYearIndexArray(areaType) {
    const fallback = (defaultYearIndices[areaType] || defaultYearIndices.existing).slice();

    const y1 = readSalesPlusAddedByYear(1);
    const y2 = readSalesPlusAddedByYear(2);
    const y3 = readSalesPlusAddedByYear(3);
    const y4 = readSalesPlusAddedByYear(4);

    if (!Number.isFinite(y3) || y3 === 0) {
      return fallback;
    }

    const coef1 = Number.isFinite(y1) ? (y1 / y3) : fallback[0];
    const coef2 = Number.isFinite(y2) ? (y2 / y3) : fallback[1];
    const coef3 = 1.0;
    const coef4 = Number.isFinite(y4) ? (y4 / y3) : fallback[3];

    return [coef1, coef2, coef3, coef4, coef4, coef4, coef4];
  }

  function getYearIndicesSnapshot() {
    return {
      existing: buildDynamicYearIndexArray("existing"),
      new: buildDynamicYearIndexArray("new"),
    };
  }

  function getBaseDailySales() {
    const base = document.getElementById("salesPlusAdded_y3")?.value ?? "0";
    return parseFloat(base || 0);
  }

  /** =========================
   *  開店日取得
   *  - basicInfo.js が持つ openDate を優先
   *  - 取れなければ plannedOpeningDate を使用
   * ========================= */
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

    // yyyy/mm/dd or yyyy-mm-dd or yyyy/mm
    const m1 = s.match(/^(\d{4})[\/\-](\d{1,2})(?:[\/\-](\d{1,2}))?$/);
    if (!m1) throw new Error(`開店日の形式が不正です: ${input}`);

    const yy = Number(m1[1]);
    const mm = Number(m1[2]);
    const dd = Number(m1[3] ?? 1);

    if (!(mm >= 1 && mm <= 12)) throw new Error(`開店月が不正です: ${mm}`);
    if (!(dd >= 1 && dd <= 31)) throw new Error(`開店日が不正です: ${dd}`);

    return { year: yy, month: mm, day: dd, source: (m1[3] ? "date" : "month") };
  }

  // 互換のため残す（旧名）
  function parseOpenYearMonth(input) {
    const o = parseOpenInput(input);
    return { year: o.year, month: o.month };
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
    const raw = resolveOpenDateRaw();
    if (!raw) throw new Error("開店日が取得できません。basicInfo.js の openDate もしくは plannedOpeningDate を確認してください。");
    return parseOpenInput(raw);
  }

  /** =========================
   *  契約年数取得（参照用のみ）
   *  - 読込値は保持するが、計算には使わない
   * ========================= */
  function normalizeNumberText(s) {
    return String(s || "")
      .replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
      .replace(/[．]/g, ".")
      .replace(/[，]/g, ",")
      .replace(/\s+/g, "")
      .trim();
  }

  function parseContractYears(input) {
    const s = normalizeNumberText(input)
      .replace(/契約年数/g, "")
      .replace(/年/g, "")
      .replace(/ヶ年/g, "")
      .replace(/か年/g, "")
      .replace(/年間/g, "")
      .replace(/,/g, "")
      .trim();

    const m = s.match(/-?\d+(?:\.\d+)?/);
    if (!m) return NaN;

    const num = Number(m[0]);
    return Number.isFinite(num) ? num : NaN;
  }

  function getLockedContractYears() {
    const locked = Number(window[LOCKED_YEARS_KEY]);
    return Number.isFinite(locked) && locked > 0 ? Math.round(locked) : NaN;
  }

  function setLockedContractYears(num, source = "") {
    const n = Number(num);
    if (!Number.isFinite(n) || n <= 0) return NaN;
    const rounded = Math.round(n);
    window[LOCKED_YEARS_KEY] = rounded;
    window[LOCKED_YEARS_SOURCE_KEY] = String(source || "");
    return rounded;
  }

  function getExcelImportedContractYears() {
    const n = Number(window[EXCEL_IMPORTED_YEARS_KEY]);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : NaN;
  }

  function setTextOrValueSilently(id, value) {
    const el = byId(id);
    if (!el) return false;
    const next = String(value ?? "");

    if ("value" in el) {
      if (String(el.value ?? "") === next) return true;
      el.value = next;
      return true;
    }

    if (String(el.textContent ?? "") === next) return true;
    el.textContent = next;
    return true;
  }

  function setInputValueSilently(id, value) {
    const el = byId(id);
    if (!el || !("value" in el)) return false;
    const next = String(value ?? "");
    if (String(el.value ?? "") === next) return true;
    el.value = next;
    return true;
  }

  // ★ 契約年数は参照保存のみ。yearsToCalc やヘッダーには反映しない
  function setExcelImportedContractYears(num, source = "excel") {
    const n = parseContractYears(num);
    if (!Number.isFinite(n) || n <= 0) return NaN;

    const rounded = Math.round(n);
    window[EXCEL_IMPORTED_YEARS_KEY] = rounded;
    window[EXCEL_IMPORTED_YEARS_SOURCE_KEY] = String(source || "excel");
    setLockedContractYears(rounded, `${source || "excel"}:reference`);

    return rounded;
  }

  function getDispYearsCandidate() {
    const raw = getNodeTextOrValue(byId("disp_years"));
    const num = parseContractYears(raw);
    if (Number.isFinite(num) && num > 0) {
      return { num: Math.round(num), source: "disp_years", raw };
    }
    return { num: NaN, source: "", raw };
  }

  function getSpotCardContractYearsCandidate() {
    const raw = getSpotCardValueByLabel("契約年数");
    const num = parseContractYears(raw);
    if (Number.isFinite(num) && num > 0) {
      return { num: Math.round(num), source: "spot_card_contractYears", raw };
    }
    return { num: NaN, source: "", raw: "" };
  }

  function getExcelImportedYearsCandidate() {
    const stored = getExcelImportedContractYears();
    if (Number.isFinite(stored) && stored > 0) {
      return {
        num: stored,
        source: String(window[EXCEL_IMPORTED_YEARS_SOURCE_KEY] || "excel_store"),
        raw: stored
      };
    }

    const disp = getDispYearsCandidate();
    if (Number.isFinite(disp.num) && disp.num > 0) {
      setExcelImportedContractYears(disp.num, disp.source);
      return { num: disp.num, source: disp.source, raw: disp.raw };
    }

    const spot = getSpotCardContractYearsCandidate();
    if (Number.isFinite(spot.num) && spot.num > 0) {
      setExcelImportedContractYears(spot.num, spot.source);
      return spot;
    }

    return { num: NaN, source: "", raw: "" };
  }

  function getUnlockedYearsFromDom() {
    const yearsToCalcRaw = getNodeTextOrValue(byId("yearsToCalc"));
    const yearsToCalcNum = parseContractYears(yearsToCalcRaw);
    if (Number.isFinite(yearsToCalcNum) && yearsToCalcNum > 0) {
      return { num: Math.round(yearsToCalcNum), source: "yearsToCalc", raw: yearsToCalcRaw };
    }

    return { num: NaN, source: "", raw: "" };
  }

  function dispatchInputChange(el) {
    if (!el) return;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /**
   * ★ yearsToCalc は常に 10 固定
   */
  function syncYearsToCalcFromExcel({ dispatch = false } = {}) {
    const yearsEl = byId("yearsToCalc");
    if (!yearsEl) return FIXED_CALC_YEARS;

    const changed = String(yearsEl.value || "") !== String(FIXED_CALC_YEARS);
    yearsEl.value = String(FIXED_CALC_YEARS);

    if (dispatch && changed) {
      dispatchInputChange(yearsEl);
    }
    return FIXED_CALC_YEARS;
  }

  function resolveContractYearsRaw() {
    const imported = getExcelImportedYearsCandidate();
    if (Number.isFinite(imported.num) && imported.num > 0) return String(imported.num);

    const locked = getLockedContractYears();
    if (Number.isFinite(locked) && locked > 0) return String(locked);

    const disp = getDispYearsCandidate();
    if (Number.isFinite(disp.num) && disp.num > 0) return String(disp.num);

    const fromDom = getUnlockedYearsFromDom();
    if (Number.isFinite(fromDom.num) && fromDom.num > 0) return String(fromDom.num);

    return "";
  }

  function getResolvedContractYears() {
    const raw = resolveContractYearsRaw();
    return parseContractYears(raw);
  }

  // ★ 計算年数は常に10年
  function getEffectiveCalcYears() {
    return FIXED_CALC_YEARS;
  }

  // ★ 表示上も10年固定
  function getHeaderDisplayContractYears() {
    const imported = getExcelImportedYearsCandidate();
    if (Number.isFinite(imported.num) && imported.num > 0) return imported.num;

    const locked = getLockedContractYears();
    if (Number.isFinite(locked) && locked > 0) return locked;

    const disp = getDispYearsCandidate();
    if (Number.isFinite(disp.num) && disp.num > 0) return disp.num;

    const spot = getSpotCardContractYearsCandidate();
    if (Number.isFinite(spot.num) && spot.num > 0) return spot.num;

    return NaN;
  }

  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  function makeUtcDate(year, month, day) {
    return new Date(Date.UTC(year, month - 1, day));
  }

  function diffDaysUtc(startDate, endDate) {
    const diff = (endDate.getTime() - startDate.getTime()) / MS_PER_DAY;
    return Math.round(diff);
  }

  /**
   * 初年度売上平均の新ルール
   * Excel:
   *   SUM(PL!$C2:INDIRECT("PL!$C"&(16-入力!$AT$1))) / (DATE(E3+1,2,29)-入力!AT3) * 30
   *
   * JSでは
   *   初年度合計売上 / ((年度末相当日 - 開店日)日数 / 30)
   *
   * として扱う。
   * ここで年度末相当日は、Excelの DATE(yyyy,2,29) と同じ挙動に合わせるため
   * JSの new Date(Date.UTC(yyyy, 1, 29)) を使う。
   * 非うるう年なら 3/1、うるう年なら 2/29 になり、常に「2月28日まで」を日数計算対象にできる。
   */
  function getInitialYear30DayDenominator(openInfo) {
    const fy0 = fiscalYearOf(openInfo.year, openInfo.month);
    const fiscalEndPseudoYear = fy0 + 1;

    const startDate = makeUtcDate(openInfo.year, openInfo.month, openInfo.day || 1);
    const endExclusive = new Date(Date.UTC(fiscalEndPseudoYear, 1, 29)); // Excel DATE(year,2,29) 相当

    const elapsedDays = Math.max(0, diffDaysUtc(startDate, endExclusive));
    const monthEquivalent30 = elapsedDays / 30;

    return {
      fy0,
      fiscalEndPseudoYear,
      startDate,
      endExclusive,
      elapsedDays,
      monthEquivalent30
    };
  }

  /** =========================
   *  初月残日数
   * ========================= */
  function getOpenMonthRemainInfo(openInfo) {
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

  function getInitialMonthFraction(openInfo) {
    return getOpenMonthRemainInfo(openInfo).fraction;
  }

  function debugLogOpenRemain(openInfo) {
    const info = getOpenMonthRemainInfo(openInfo);

    console.group("[salesCalc] 初月残日数デバッグ");
    console.log("取得した開店日:", `${info.year}/${String(info.month).padStart(2, "0")}/${String(info.openDay).padStart(2, "0")}`);
    console.log("その月の日数:", info.daysInMonth);
    console.log("残日数(開店日含む):", info.remainDays);
    console.log("初月係数(fraction):", info.fraction);
    console.log("確認用オブジェクト:", info);
    console.groupEnd();

    window.__openMonthRemainDebug = info;
    return info;
  }

  /** 追加：元フォームの変更で、先頭行（ミラー表示）も更新 */
  function bindTopHeaderMirrorEvents() {
    const targets = [
      "area-type",
      "testSales_y1",
      "testSales_y2",
      "testSales",
      "testSales_y4",
      "addedValue",
      "salesPlusAdded_y1",
      "salesPlusAdded_y2",
      "salesPlusAdded_y3",
      "salesPlusAdded_y4",
      "yearsToCalc",
      "plannedOpeningDate",
    ];

    const bindOnce = (el, ev) => {
      if (!el) return;
      const key = `mirrorBound_${ev}`;
      if (el.dataset[key] === "1") return;
      el.dataset[key] = "1";
      el.addEventListener(ev, () => {
        if (el.id === "yearsToCalc") {
          syncYearsToCalcFromExcel({ dispatch: false });
        }
        renderTopInputsToPLHeaderMirror();
      });
    };

    targets.forEach((id) => {
      const el = byId(id);
      bindOnce(el, "input");
      bindOnce(el, "change");
    });
  }

  function bindDispYearsObserver() {
    const target = byId("disp_years");
    if (!target || typeof MutationObserver === "undefined") return;

    const mo = new MutationObserver(() => {
      const disp = getDispYearsCandidate();
      if (Number.isFinite(disp.num) && disp.num > 0) {
        setExcelImportedContractYears(disp.num, disp.source || "disp_years");
      }
      syncYearsToCalcFromExcel({ dispatch: false });
      renderTopInputsToPLHeaderMirror();
    });
    mo.observe(target, {
      subtree: true,
      childList: true,
      characterData: true
    });
  }

  function bindSpotContractYearsObserver() {
    const syncFromSpot = () => {
      const spot = getSpotCardContractYearsCandidate();
      if (!Number.isFinite(spot.num) || spot.num <= 0) return;
      setExcelImportedContractYears(spot.num, spot.source || "spot_card_contractYears");
      syncYearsToCalcFromExcel({ dispatch: false });
      renderTopInputsToPLHeaderMirror();
    };

    syncFromSpot();

    if (typeof MutationObserver === "undefined") return;

    const target = document.getElementById("spotFieldContainer") || document.body;
    if (!target) return;

    const mo = new MutationObserver(() => {
      syncFromSpot();
    });

    mo.observe(target, {
      subtree: true,
      childList: true,
      characterData: true
    });
  }

  function bindExternalRestoreEvents() {
    const rerender = () => {
      syncYearsToCalcFromExcel({ dispatch: false });
      renderTopInputsToPLHeaderMirror();
    };

    document.addEventListener("spot-import-loaded", rerender);
    document.addEventListener("spot-form-loaded", rerender);
    document.addEventListener("spot-all-data-restored", rerender);
    document.addEventListener("excel-spot-import-restored", rerender);
    document.addEventListener("pdf-required-restored", rerender);
    document.addEventListener("basicinfo:contractyears-imported", (event) => {
      const value = event?.detail?.value ?? event?.detail?.contractYears ?? "";
      const n = parseContractYears(value);
      if (Number.isFinite(n) && n > 0) {
        setExcelImportedContractYears(n, "basicinfo_event");
      }
      rerender();
    });
  }

  function enforceFixedYearsInput() {
    const el = byId("yearsToCalc");
    if (!el) return;

    setInputValueSilently("yearsToCalc", FIXED_CALC_YEARS);

    if ("readOnly" in el) {
      try {
        el.readOnly = true;
      } catch (_) {}
    }

    const fix = () => {
      if (String(el.value || "") !== String(FIXED_CALC_YEARS)) {
        el.value = String(FIXED_CALC_YEARS);
      }
    };

    if (!el.dataset.fixedYearsBound) {
      el.dataset.fixedYearsBound = "1";
      el.addEventListener("input", fix);
      el.addEventListener("change", fix);
      el.addEventListener("blur", fix);
    }
  }

  /** =========================
   *  追加：カニバリ表（新店列）へ反映
   * ========================= */
  function setTextIfExists(id, value, formatter = fmtInt) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = formatter(value);
  }

  /** =========================
   *  追加：PL先頭ヘッダー行へ「入力フォームの値」を表示（ミラー）
   * ========================= */
  function renderTopInputsToPLHeaderMirror() {
    const areaType = document.getElementById("area-type")?.value || "existing";
    const year3Total = Number(document.getElementById("salesPlusAdded_y3")?.value || 0);

    const displayYears = FIXED_CALC_YEARS; // 計算は常に10年固定
    const headerYears = getHeaderDisplayContractYears(); // 表示だけExcel契約年数
    const referenceContractYears = getResolvedContractYears();

    setInputValueSilently("yearsToCalc", displayYears);

    const areaLabel = (areaType === "new")
      ? "60か月回収シミュレーション"
      : "通常計画";

    const elArea = document.getElementById("plHdrAreaType");
    if (elArea) elArea.textContent = `${areaLabel}`;

    const elSales = document.getElementById("plHdrTestSales");
    if (elSales) elSales.textContent = `3年目日販　${fmtInt(year3Total)}　千円`;

    const elYears = document.getElementById("plHdrYearsToCalc");
    if (elYears) {
      elYears.textContent = Number.isFinite(headerYears) && headerYears > 0
        ? `契約年数　${Math.round(headerYears)}年`
        : "契約年数　-";
    }

    const elOpenDate = document.getElementById("plHdrOpenDate");
    if (elOpenDate) {
      try {
        const o = getResolvedOpenInfo();
        elOpenDate.textContent = `開店日　${o.year}/${String(o.month).padStart(2, "0")}/${String(o.day).padStart(2, "0")}`;
      } catch (_) {
        elOpenDate.textContent = "";
      }
    }

    window.__salesCalcYearsDebug = {
      calcYearsFixed: FIXED_CALC_YEARS,
      calcMonthsFixed: FIXED_CALC_MONTHS,
      referenceContractYears: Number.isFinite(referenceContractYears) ? Math.round(referenceContractYears) : null,
      headerYears: Number.isFinite(headerYears) ? Math.round(headerYears) : null,
      lockedYears: getLockedContractYears(),
      lockedSource: window[LOCKED_YEARS_SOURCE_KEY] || "",
      excelImportedYears: getExcelImportedContractYears(),
      excelImportedSource: window[EXCEL_IMPORTED_YEARS_SOURCE_KEY] || "",
      disp_years: getNodeTextOrValue(byId("disp_years")),
      spotCardContractYears: getSpotCardValueByLabel("契約年数"),
      yearsToCalc: getNodeTextOrValue(byId("yearsToCalc")),
      updatedAt: new Date().toISOString(),
    };
  }

  /** =========================
   *  表ヘッダー
   * ========================= */
  function addMonths(y, m, add) {
    let yy = y;
    let mm = m + add;
    while (mm > 12) { mm -= 12; yy += 1; }
    while (mm < 1)  { mm += 12; yy -= 1; }
    return { year: yy, month: mm };
  }

  function monthLabel(y, m) {
    return `${y}年${m}月`;
  }

  function setHdr(id, text) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
  }

  function fiscalYearOf(y, m) {
    return (m >= 3) ? y : (y - 1);
  }

  function buildHeaderPeriodLabels(openYear, openMonth) {
    const fy0 = fiscalYearOf(openYear, openMonth);
    const end10 = addMonths(openYear, openMonth, 119);
    const y1_end = { year: fy0 + 1, month: 2 };
    const y2_start = { year: fy0 + 1, month: 3 };
    const y2_end   = { year: fy0 + 2, month: 2 };
    const y3_start = { year: fy0 + 2, month: 3 };
    const y3_end   = { year: fy0 + 3, month: 2 };
    const y4_start = { year: fy0 + 3, month: 3 };
    const y4_end   = { year: fy0 + 4, month: 2 };
    const y5_start = { year: fy0 + 4, month: 3 };
    const y5_end   = end10;

    const period = {
      y1: `${monthLabel(openYear, openMonth)} ~${monthLabel(y1_end.year, y1_end.month)}`,
      y2: `${monthLabel(y2_start.year, y2_start.month)} ~${monthLabel(y2_end.year, y2_end.month)}`,
      y3: `${monthLabel(y3_start.year, y3_start.month)} ~${monthLabel(y3_end.year, y3_end.month)}`,
      y4: `${monthLabel(y4_start.year, y4_start.month)} ~${monthLabel(y4_end.year, y4_end.month)}`,
      y5plus: `${monthLabel(y5_start.year, y5_start.month)} ~${monthLabel(y5_end.year, y5_end.month)}`,
      total: `${monthLabel(openYear, openMonth)} ~${monthLabel(end10.year, end10.month)}`,
    };

    const years = {
      y1: `${fy0}年度`,
      y2: `${fy0 + 1}年度`,
      y3: `${fy0 + 2}年度`,
      y4: `${fy0 + 3}年度`,
      y5plus: `${fy0 + 4}年度以降`,
      total: "10年間合計",
    };

    return { years, period, debug: { fy0, y1_end, end10, y5_start, y5_end } };
  }

  /** 3月=3,4,...,12, 1月=13, 2月=14 のExcel側月番号 */
  function toExcelFiscalMonthNo(month) {
    const m = Number(month);
    if (!Number.isFinite(m) || m < 1 || m > 12) throw new Error(`month が不正です: ${month}`);
    return (m === 1) ? 13 : (m === 2 ? 14 : m);
  }

  function sumMonthlySales(rows, startIdx, endIdx) {
    const s = Math.max(0, startIdx);
    const e = Math.min(rows.length - 1, endIdx);
    if (e < s) return 0;
    let acc = 0;
    for (let i = s; i <= e; i++) acc += Number(rows[i]?.monthlySales ?? 0);
    return acc;
  }

  function avgDailySales(rows, startIdx, endIdx) {
    const s = Math.max(0, startIdx);
    const e = Math.min(rows.length - 1, endIdx);
    if (e < s) return 0;
    let sum = 0;
    let cnt = 0;
    for (let i = s; i <= e; i++) {
      const v = Number(rows[i]?.dailySales ?? 0);
      if (Number.isFinite(v)) {
        sum += v;
        cnt += 1;
      }
    }
    return cnt > 0 ? (sum / cnt) : 0;
  }

  const totalDaysByMonthNo = new Map([
    [3,  349],
    [4,  319],
    [5,  288],
    [6,  258],
    [7,  227],
    [8,  196],
    [9,  166],
    [10, 135],
    [11, 105],
    [12, 74],
    [13, 43], // 1月
    [14, 15], // 2月
  ]);

  function lookupTotalDaysY1(openInfo) {
    const mNo = toExcelFiscalMonthNo(openInfo.month);
    return totalDaysByMonthNo.get(mNo);
  }

  function getInitialFiscalYearMeta(rows, openInfo) {
    const mNo = toExcelFiscalMonthNo(openInfo.month);
    const idxFromCell = (cellNo) => cellNo - 2;
    const y1_end = idxFromCell(16 - mNo);

    const pickedRows = rows.slice(0, y1_end + 1);
    const monthCount = pickedRows.length;
    const initialFraction = Number(pickedRows[0]?.fraction ?? getInitialMonthFraction(openInfo) ?? 1);

    // 旧ロジック（比較用に残す）
    const legacySalesDenom = (monthCount > 0) ? ((monthCount - 1) + initialFraction) : 0;

    // 新ロジック：実日数 / 30
    const dayMeta = getInitialYear30DayDenominator(openInfo);
    const salesDenom30 = dayMeta.monthEquivalent30;

    return {
      mNo,
      y1_end,
      pickedRows,
      monthCount,
      initialFraction,

      // 互換用
      salesDenom: salesDenom30,

      // 明示名
      salesDenom30,
      legacySalesDenom,

      elapsedDaysY1: dayMeta.elapsedDays,
      fiscalEndPseudoYear: dayMeta.fiscalEndPseudoYear,
      startDate: dayMeta.startDate,
      endExclusive: dayMeta.endExclusive
    };
  }

  function buildDaily10yY1Debug(rows, openInfo) {
    const meta = getInitialFiscalYearMeta(rows, openInfo);

    const pickedRows = meta.pickedRows.map((r, idx) => ({
      rowIndex: idx,
      ymLabel: r.ymLabel,
      month: r.month,
      fraction: Number(r.fraction || 0),
      dailySales: Number(r.dailySales || 0),
      days: Number(r.days || 0),
      monthlySales: Number(r.monthlySales || 0),
    }));

    const sumY1Sales = pickedRows.reduce((acc, r) => acc + r.monthlySales, 0);

    // 旧ロジック：各月の日販単純平均
    const legacyAvgY1Daily = meta.monthCount > 0
      ? pickedRows.reduce((acc, r) => acc + r.dailySales, 0) / meta.monthCount
      : 0;

    // 新ロジック：初年度売上合計 ÷ 初年度実日数
    const resultY1Daily = safeDiv(sumY1Sales, meta.elapsedDaysY1);

    const resultY1Sales = safeDiv(sumY1Sales, meta.salesDenom30);
    const resultY1SalesLegacy = safeDiv(sumY1Sales, meta.legacySalesDenom);

    return {
      mNo: meta.mNo,
      y1_end: meta.y1_end,
      monthCount: meta.monthCount,
      initialFraction: meta.initialFraction,

      legacySalesDenom: meta.legacySalesDenom,
      elapsedDaysY1: meta.elapsedDaysY1,
      salesDenom30: meta.salesDenom30,
      fiscalEndPseudoYear: meta.fiscalEndPseudoYear,

      pickedRows,
      sumY1Sales,
      legacyAvgY1Daily,
      resultY1Daily,
      resultY1Sales,
      resultY1SalesLegacy,

      formulaTextSales:
        `sales10y_y1 = sum(monthlySales) / (elapsedDays / 30) = ${sumY1Sales} / (${meta.elapsedDaysY1} / 30) = ${resultY1Sales}`,

      formulaTextSalesLegacy:
        `legacy sales = sum(monthlySales) / ((monthCount - 1) + fraction) = ${sumY1Sales} / ${meta.legacySalesDenom} = ${resultY1SalesLegacy}`,

      formulaTextDaily:
        `daily10y_y1 = sum(monthlySales) / elapsedDays = ${sumY1Sales} / ${meta.elapsedDaysY1} = ${resultY1Daily}`,

      formulaTextDailyLegacy:
        `legacy daily = avg(dailySales) = sum(dailySales) / monthCount = ... / ${meta.monthCount} = ${legacyAvgY1Daily}`,
    };
  }

  function debugLogDaily10yY1(rows, openInfo) {
    const dbg = buildDaily10yY1Debug(rows, openInfo);

    console.group("[salesCalc] 初年度集計デバッグ");
    console.log("開店情報:", openInfo);
    console.log("Excel月番号(mNo):", dbg.mNo);
    console.log("1年目終端インデックス(y1_end):", dbg.y1_end);
    console.log("月数(monthCount):", dbg.monthCount);
    console.log("初月係数(initialFraction):", dbg.initialFraction);
    console.log("旧分母((monthCount - 1) + fraction):", dbg.legacySalesDenom);
    console.log("新分母(経過日数 / 30):", dbg.salesDenom30);
    console.log("経過日数(elapsedDaysY1):", dbg.elapsedDaysY1);
    console.table(
      dbg.pickedRows.map(r => ({
        rowIndex: r.rowIndex,
        ymLabel: r.ymLabel,
        month: r.month,
        days: r.days,
        fraction: r.fraction,
        dailySales: r.dailySales,
        monthlySales: r.monthlySales,
      }))
    );
    console.log("売上計算式(新):", dbg.formulaTextSales);
    console.log("売上計算式(旧比較):", dbg.formulaTextSalesLegacy);
    console.log("日販計算式(新):", dbg.formulaTextDaily);
    console.log("日販計算式(旧比較):", dbg.formulaTextDailyLegacy);
    console.log("sales10y_y1(新):", dbg.resultY1Sales);
    console.log("sales10y_y1(旧):", dbg.resultY1SalesLegacy);
    console.log("daily10y_y1(新):", dbg.resultY1Daily);
    console.log("daily10y_y1(旧):", dbg.legacyAvgY1Daily);
    console.groupEnd();

    window.__daily10yY1Debug = dbg;
    return dbg;
  }

  function computeDaily10yExcel(rows, openInfo) {
    const mNo = toExcelFiscalMonthNo(openInfo.month);
    const idxFromCell = (cellNo) => cellNo - 2;

    const y1_end   = idxFromCell(16 - mNo);
    const y2_start = idxFromCell(17 - mNo);
    const y2_end   = idxFromCell(28 - mNo);
    const y3_start = idxFromCell(29 - mNo);
    const y3_end   = idxFromCell(40 - mNo);
    const y4_start = idxFromCell(41 - mNo);
    const y4_end   = idxFromCell(52 - mNo);
    const y5_start = idxFromCell(53 - mNo);
    const y10_end  = idxFromCell(121);

    const meta = getInitialFiscalYearMeta(rows, openInfo);

    const sumY1 = sumMonthlySales(rows, 0, y1_end);
    const sumY2 = sumMonthlySales(rows, y2_start, y2_end);
    const sumY3 = sumMonthlySales(rows, y3_start, y3_end);
    const sumY4 = sumMonthlySales(rows, y4_start, y4_end);
    const sumY5 = sumMonthlySales(rows, y5_start, y10_end);
    const sum10 = sumMonthlySales(rows, 0, y10_end);

    // 初年度だけ新ルール：
    // 日販 = 初年度月売上合計 ÷ 実日数
    const y1 = safeDiv(sumY1, meta.elapsedDaysY1);

    const totalDaysY1 = lookupTotalDaysY1(openInfo);
    const denomY5 = (365 * 7 - totalDaysY1 - 15);
    const denom10 = (365 * 10 - 15);

    return {
      y1,
      y2: (sumY2 / 365),
      y3: (sumY3 / 365),
      y4: (sumY4 / 365),
      y5plus: denomY5 ? (sumY5 / denomY5) : 0,
      y10total: denom10 ? (sum10 / denom10) : 0,
      debug: {
        mNo,
        totalDaysY1,
        elapsedDaysY1: meta.elapsedDaysY1,
        ranges: { y1_end, y2_start, y2_end, y3_start, y3_end, y4_start, y4_end, y5_start, y10_end },
        sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 },
        denoms: { denomY5, denom10 },
        y1Rule: "初年度だけ sum(monthlySales) / elapsedDays"
      }
    };
  }

  function renderDaily10yExcel(summary) {
    const set = (id, v) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = fmtInt(v);
    };
    set("daily10y_y1", summary.y1);
    set("daily10y_y2", summary.y2);
    set("daily10y_y3", summary.y3);
    set("daily10y_y4", summary.y4);
    set("daily10y_y5plus", summary.y5plus);
    set("daily10y_total", summary.y10total);
  }

  function getYearCoef(areaType, yearNo) {
    const arr = buildDynamicYearIndexArray(areaType);
    return arr[yearNo - 1] ?? arr[arr.length - 1];
  }

  function computeSales10yExcel(rows, openInfo) {
    const mNo = toExcelFiscalMonthNo(openInfo.month);
    const idxFromCell = (cellNo) => cellNo - 2;

    const y1_end   = idxFromCell(16 - mNo);
    const y2_start = idxFromCell(17 - mNo);
    const y2_end   = idxFromCell(28 - mNo);
    const y3_start = idxFromCell(29 - mNo);
    const y3_end   = idxFromCell(40 - mNo);
    const y4_start = idxFromCell(41 - mNo);
    const y4_end   = idxFromCell(52 - mNo);
    const y5_start = idxFromCell(53 - mNo);
    const y10_end  = idxFromCell(121);

    const meta = getInitialFiscalYearMeta(rows, openInfo);

    const sumY1 = sumMonthlySales(rows, 0, y1_end);
    const sumY2 = sumMonthlySales(rows, y2_start, y2_end);
    const sumY3 = sumMonthlySales(rows, y3_start, y3_end);
    const sumY4 = sumMonthlySales(rows, y4_start, y4_end);
    const sumY5 = sumMonthlySales(rows, y5_start, y10_end);
    const sum10 = sumMonthlySales(rows, 0, y10_end);

    // 初年度だけ新ルール：
    // 売上 = 初年度対象月の月売上合計 ÷ ((開店日〜年度末相当日までの日数) / 30)
    const y1 = safeDiv(sumY1, meta.salesDenom30);

    const denomY2 = 12;
    const denomY3 = 12;
    const denomY4 = 12;
    const denomY5 = (12 * 6 - 3 + mNo);
    const denom10 = 119.5;

    return {
      y1,
      y2: safeDiv(sumY2, denomY2),
      y3: safeDiv(sumY3, denomY3),
      y4: safeDiv(sumY4, denomY4),
      y5plus: safeDiv(sumY5, denomY5),
      y10total: safeDiv(sum10, denom10),

      base: {
        y1,
        y2: safeDiv(sumY2, denomY2),
        y3: safeDiv(sumY3, denomY3),
        y4: safeDiv(sumY4, denomY4),
        y5plus: safeDiv(sumY5, denomY5),
        y10total: safeDiv(sum10, denom10),
      },

      key: {
        mNo,
        salesDenomY1: meta.salesDenom30,
        legacySalesDenomY1: meta.legacySalesDenom,
        elapsedDaysY1: meta.elapsedDaysY1,
        initialFraction: meta.initialFraction,
        monthCountY1: meta.monthCount,
        denoms: { denomY2, denomY3, denomY4, denomY5, denom10 },
        ranges: { y1_end, y2_start, y2_end, y3_start, y3_end, y4_start, y4_end, y5_start, y10_end }
      },

      debug: {
        mNo,
        monthCountY1: meta.monthCount,
        initialFraction: meta.initialFraction,
        salesDenomY1: meta.salesDenom30,
        legacySalesDenomY1: meta.legacySalesDenom,
        elapsedDaysY1: meta.elapsedDaysY1,
        ranges: { y1_end, y2_start, y2_end, y3_start, y3_end, y4_start, y4_end, y5_start, y10_end },
        sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 },
        denoms: { denomY2, denomY3, denomY4, denomY5, denom10 }
      }
    };
  }

  function renderSales10yExcel(summary) {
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

    setVal("sales10y_y1", summary.y1);
    setVal("sales10y_y2", summary.y2);
    setVal("sales10y_y3", summary.y3);
    setVal("sales10y_y4", summary.y4);
    setVal("sales10y_y5plus", summary.y5plus);
    setVal("sales10y_total", summary.y10total);

    const base = summary.base || {
      y1: summary.y1,
      y2: summary.y2,
      y3: summary.y3,
      y4: summary.y4,
      y5plus: summary.y5plus,
      y10total: summary.y10total
    };

    const ratio = (num, den) => (den && Number.isFinite(den)) ? (num / den * 100) : 0;

    setRatio("sales10y_y1_ratio", ratio(summary.y1, base.y1));
    setRatio("sales10y_y2_ratio", ratio(summary.y2, base.y2));
    setRatio("sales10y_y3_ratio", ratio(summary.y3, base.y3));
    setRatio("sales10y_y4_ratio", ratio(summary.y4, base.y4));
    setRatio("sales10y_y5plus_ratio", ratio(summary.y5plus, base.y5plus));
    setRatio("sales10y_total_ratio", ratio(summary.y10total, base.y10total));
  }

  /**
   * 月次ロジック
   * - 日販 = baseDailySales * yearCoef * monthIndex
   * - 初月の日数は「残日数」を採用
   * - 初月の月売上 = 日販 × 残日数
   * - 2ヶ月目以降の月売上 = 日販 × 月日数
   * - fraction は表示/旧比較用として保持
   * - 初年度平均売上の分母は別途「実日数/30」で計算する
   * - 初年度日販は別途「実日数」で計算する
   * - 2年目以降は openMonth を境に（前年coef / 当年coef）を切替
   */
  function buildMonthlyRows({ years, baseDailySales, areaType, openYear, openMonth, openDay }) {
    const openIdx = fiscalMonths.indexOf(openMonth);
    if (openIdx === -1) throw new Error(`openMonth=${openMonth} が不正です`);

    const totalMonths = Math.max(0, Number(years) * 12);
    const rows = [];

    let curYear = openYear;
    let curMonth = openMonth;
    let fiscalYearNo = 1;

    const initialRemain = getOpenMonthRemainInfo({ year: openYear, month: openMonth, day: openDay });
    const initialFraction = initialRemain.fraction;
    const initialRemainDays = initialRemain.remainDays;

    for (let i = 0; i < totalMonths; i++) {
      const md = monthMap.get(curMonth);
      if (!md) throw new Error(`month=${curMonth} の月度データが見つかりません`);

      if (curMonth === 3 && i > 0) {
        fiscalYearNo += 1;
      }

      const fiscalIdx = fiscalMonths.indexOf(curMonth);

      let yearCoefNo = (fiscalIdx < openIdx) ? (fiscalYearNo - 1) : fiscalYearNo;
      if (yearCoefNo < 1) yearCoefNo = 1;

      const yearCoef = getYearCoef(areaType, yearCoefNo);

      const fraction = (i === 0) ? initialFraction : 1.0;
      const dailySales = baseDailySales * yearCoef * md.index;

      // 初月だけ残日数、以降は通常日数
      const effectiveDays = (i === 0) ? initialRemainDays : md.days;
      const monthlySales = dailySales * effectiveDays;

      rows.push({
        ymLabel: `${curYear}年${curMonth}月`,
        year: curYear,
        month: curMonth,
        openDay: (i === 0 ? openDay : null),
        fraction,
        days: effectiveDays,
        fullMonthDays: md.days,
        dailySales,
        monthlySales,
        yearNo: yearCoefNo,
      });

      ({ year: curYear, month: curMonth } = nextYM(curYear, curMonth));
    }

    return rows;
  }

  function nextYM(y, m) {
    let yy = y;
    let mm = m + 1;
    if (mm > 12) {
      mm = 1;
      yy += 1;
    }
    return { year: yy, month: mm };
  }

  function isYMInRange(y, m, startY, startM, endY, endM) {
    const a = y * 12 + (m - 1);
    const s = startY * 12 + (startM - 1);
    const e = endY * 12 + (endM - 1);
    return a >= s && a <= e;
  }

  function computeCannibalFiscalYearSingle({ rows, openInfo, nthYear, areaType, baseDailySales }) {
    const fy0 = fiscalYearOf(openInfo.year, openInfo.month);

    const targetFY = (nthYear === 5) ? (fy0 + 4)
      : (nthYear === 10) ? (fy0 + 10)
      : (fy0 + (nthYear - 1));

    const startY = targetFY, startM = 3;
    const endY = targetFY + 1, endM = 2;

    const openAbs = openInfo.year * 12 + (openInfo.month - 1);
    const endAbs = endY * 12 + (endM - 1);
    const needMonths = Math.max(0, endAbs - openAbs + 1);

    let workRows = rows;
    if (!Array.isArray(workRows) || workRows.length < needMonths) {
      const needYears = Math.ceil(needMonths / 12);
      workRows = buildMonthlyRows({
        years: needYears,
        baseDailySales,
        areaType,
        openYear: openInfo.year,
        openMonth: openInfo.month,
        openDay: openInfo.day
      });
    }

    const picked = workRows.filter(r => isYMInRange(r.year, r.month, startY, startM, endY, endM));

    let sumSales = 0;
    let sumDays = 0;
    for (const r of picked) {
      const days = Number(r?.days || 0);
      sumSales += Number(r.monthlySales || 0);
      sumDays += days;
    }

    const months = picked.length;
    return {
      startY, startM, endY, endM,
      months,
      sumSales,
      avgMonthlySales: months > 0 ? (sumSales / months) : 0,
      avgDaily: sumDays > 0 ? (sumSales / sumDays) : 0
    };
  }

  function renderCannibalNewStoreFromPLFixed({ rows, daily10y, sales10y, openInfo, areaType, baseDailySales }) {
    const y5single = computeCannibalFiscalYearSingle({
      rows, openInfo, nthYear: 5, areaType, baseDailySales
    });
    const y10single = computeCannibalFiscalYearSingle({
      rows, openInfo, nthYear: 10, areaType, baseDailySales
    });

    const map = [
      { prefix: "cb1",  daily: daily10y?.y1,       sales: sales10y?.y1 },
      { prefix: "cb3",  daily: daily10y?.y3,       sales: sales10y?.y3 },
      { prefix: "cb5",  daily: y5single.avgDaily,  sales: y5single.avgMonthlySales },
      { prefix: "cb10", daily: y10single.avgDaily, sales: y10single.avgMonthlySales },
    ];

    map.forEach(({ prefix, daily, sales }) => {
      setTextIfExists(`${prefix}_avgDaily_new`, daily, fmtInt);
      setTextIfExists(`${prefix}_sales_new`, sales, fmtInt);
    });

    window.__cannibalNewStoreSingleYear = {
      y5: y5single,
      y10: y10single
    };
  }

  function renderPL(rows) {
    const tbody = document.getElementById("plBody");
    if (!tbody) return;

    tbody.innerHTML = "";

    rows.forEach((r, idx) => {
      const tr = document.createElement("tr");
      tr.dataset.rowIdx = String(idx);

      tr.innerHTML = `
        <td>${r.ymLabel}</td>
        <td class="mono">${r.month}</td>
        <td class="mono" data-col="sales">${fmtInt(r.monthlySales)}</td>
        <td class="mono" data-col="daily">${fmtDaily3(r.dailySales)}</td>
        <td class="mono" data-col="gp"></td>
        <td class="mono" data-col="labor"></td>
        <td class="mono" data-col="sga"></td>
        <td class="mono" data-col="logistics"></td>
        <td class="mono" data-col="facility_total"></td>
        <td class="mono" data-col="utility"></td>
        <td class="mono" data-col="depr_total"></td>
        <td class="mono" data-col="depr_10y"></td>
        <td class="mono" data-col="depr_20y"></td>
        <td class="mono" data-col="rent"></td>
        <td class="mono" data-col="signage"></td>
        <td class="mono" data-col="general"></td>
        <td class="mono" data-col="taxes"></td>
        <td class="mono" data-col="sga_total"></td>
        <td class="mono" data-col="store_op_profit"></td>
        <td class="mono" data-col="hq_cost"></td>
        <td class="mono" data-col="op_profit"></td>
        <td class="mono" data-col="op_cf"></td>
        <td class="mono" data-col="cum_op_cf"></td>
        <td class="mono" data-col="month_no"></td>
        <td class="mono" data-col="refund"></td>
      `;

      tbody.appendChild(tr);
    });
  }

  /** メイン */
  function recalc() {
    const errBox = document.getElementById("errorBox");
    if (errBox) errBox.textContent = "（なし）";

    let rows = [];

    try {
      // ★ 契約年数は使わず、常に10年・120ヶ月固定
      const years = FIXED_CALC_YEARS;
      setInputValueSilently("yearsToCalc", years);
      renderTopInputsToPLHeaderMirror();

      const baseDailySales = getBaseDailySales();
      const areaType = document.getElementById("area-type")?.value || "existing";

      const openInfo = getResolvedOpenInfo();
      const { year: openYear, month: openMonth, day: openDay } = openInfo;

      const remainInfo = debugLogOpenRemain(openInfo);

      rows = buildMonthlyRows({
        years,
        baseDailySales,
        areaType,
        openYear,
        openMonth,
        openDay
      });

      renderPL(rows);

      const daily10y = computeDaily10yExcel(rows, openInfo);
      renderDaily10yExcel(daily10y);
      window.__daily10yExcel = daily10y;

      const y1Debug = debugLogDaily10yY1(rows, openInfo);

      const sales10y = computeSales10yExcel(rows, openInfo);
      renderSales10yExcel(sales10y);
      window.__sales10yExcel = sales10y;

      window.__sales10yBase = sales10y.base;
      window.__sales10yKey = sales10y.key;

      renderCannibalNewStoreFromPLFixed({
        rows,
        daily10y,
        sales10y,
        openInfo,
        areaType,
        baseDailySales
      });

      const hdr = buildHeaderPeriodLabels(openYear, openMonth);

      setHdr("hdr_year_y1", hdr.years.y1);
      setHdr("hdr_year_y2", hdr.years.y2);
      setHdr("hdr_year_y3", hdr.years.y3);
      setHdr("hdr_year_y4", hdr.years.y4);
      setHdr("hdr_year_y5plus", hdr.years.y5plus);
      setHdr("hdr_year_total", hdr.years.total);

      setHdr("hdr_period_y1", hdr.period.y1);
      setHdr("hdr_period_y2", hdr.period.y2);
      setHdr("hdr_period_y3", hdr.period.y3);
      setHdr("hdr_period_y4", hdr.period.y4);
      setHdr("hdr_period_y5plus", hdr.period.y5plus);
      setHdr("hdr_period_total", hdr.period.total);

      window.__header10yDebug = hdr;
      window.__resolvedOpenInfo = openInfo;
      window.__initialMonthFraction = remainInfo.fraction;
      window.__daily10yY1Debug = y1Debug;

      renderTopInputsToPLHeaderMirror();

      document.dispatchEvent(new CustomEvent("salescalc:updated", { detail: { rows } }));
    } catch (e) {
      if (errBox) errBox.textContent = String(e?.message || e);
      console.error("[salesCalc] recalc error:", e);
      window.__plRows = [];
      window.__salesK = [];
      window.__dailyK = [];
      return;
    }

    window.__plRows = rows;
    window.__salesK = rows.map(r => Number(r.monthlySales ?? 0));
    window.__dailyK = rows.map(r => Number(r.dailySales ?? 0));
  }

  const salesCalcApi = {
    monthIndices,
    defaultYearIndices,
    getYearIndicesSnapshot,
    recalc,
    getYearCoef,
    parseOpenYearMonth,
    parseOpenInput,
    getResolvedOpenInfo,
    parseContractYears,
    getResolvedContractYears,
    getEffectiveCalcYears,
    getExcelImportedContractYears,
    setExcelImportedContractYears,
    getHeaderDisplayContractYears,
    syncYearsToCalcFromExcel,
    getInitialMonthFraction,
    getOpenMonthRemainInfo,
    getInitialYear30DayDenominator,
    debugLogOpenRemain,
    buildDaily10yY1Debug,
    debugLogDaily10yY1,
    fmtInt,
    fmtDaily3,
    fmtPct1,
    ratioPct
  };

  Object.defineProperty(salesCalcApi, "yearIndices", {
    get() {
      return getYearIndicesSnapshot();
    }
  });

  window.salesCalc = salesCalcApi;

  function bootstrap() {
    document.getElementById("btnCalc")?.addEventListener("click", recalc);

    bindTopHeaderMirrorEvents();
    bindDispYearsObserver();
    bindSpotContractYearsObserver();
    bindExternalRestoreEvents();
    enforceFixedYearsInput();

    syncYearsToCalcFromExcel({ dispatch: false });
    renderTopInputsToPLHeaderMirror();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();