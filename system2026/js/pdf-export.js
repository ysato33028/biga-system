// ./js/pdf-export.js
(() => {
  "use strict";

  /**
   * 目的:
   * - <fieldset><legend>経営計画書（PDF）</legend> の中に PDF用DOM を挿入する（プレーンHTML）
   * - #btnExportPdf 押下でPDF生成（折りたたみ中でも生成可）
   *
   * 更新内容（今回）:
   * - 3. 営業計画：1年目の売上/営業利益は「開店月度を含める」（年度合計は全年度で開店月含む）
   * - 「開店月度を含めない、本年度残り月数：」は pdf-subtitle と同じ見せ方に変更
   * - 4. 契約形態：pdf-row（カード4枚）で表示
   * - 5. 投資・収益サマリ（表題/注意書き/表）は削除
   * - 物件名入力フォーム（#pdf_propertyName）を追加し、PDFタイトルと保存ファイル名へ反映
   *
   * 計算ソース:
   * - 投資内訳：constructionCard.js の window.currentConstruction（一次情報）
   * - 営業計画：
   *   - 売上高：salesCalc.js の window.__plRows（月別 monthlySales）から年度合計
   *   - 営業利益：storeOperatingProfitCalc.js の window.__storeOpProfitK（月別）から年度合計
   *   - 日販予想：#daily10y_y1..y5plus を年度（1〜5年目相当）として使用
   */

  const PDF_FIELDSET_LEGEND = "経営計画書（PDF）";
  const MOUNT_ID = "pdfPlanMount";
  const PDF_ROOT_ID = "pdf-content";

  // PDF（A4 / px）
  const PDF_ORIENTATION = "portrait";
  const PDF_UNIT = "px";
  const PDF_FORMAT = "a4";
  const PDF_SCALE = 2;
  const PDF_MARGIN_L = 40;
  const PDF_MARGIN_T = 24;
  const PDF_MARGIN_B = 24;

  // -------------------------
  // Deps
  // -------------------------
  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const existing = Array.from(document.scripts).find((s) => s.src === src);
      if (existing) {
        if (existing.dataset.loaded === "1") return resolve(true);
        existing.addEventListener("load", () => resolve(true), { once: true });
        existing.addEventListener("error", () => reject(new Error(`Failed to load: ${src}`)), { once: true });
        return;
      }
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => {
        s.dataset.loaded = "1";
        resolve(true);
      };
      s.onerror = () => reject(new Error(`Failed to load: ${src}`));
      document.head.appendChild(s);
    });
  }

  async function ensureDeps() {
    if (!window.html2canvas) {
      await loadScriptOnce("https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js");
    }
    if (!window.jspdf || !window.jspdf.jsPDF) {
      await loadScriptOnce("https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js");
    }
    if (!window.html2canvas) throw new Error("html2canvas が読み込めませんでした");
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error("jsPDF が読み込めませんでした");
  }

  // -------------------------
  // Utils
  // -------------------------
  function normalizeText(s) {
    let t = String(s ?? "").trim();
    if (t.normalize) t = t.normalize("NFKC");
    t = t.replace(/\s+/g, " ");
    t = t.replace(/[‐-‒–—―ー−]/g, "-");
    t = t.replace(/[，、]/g, ",");
    t = t.replace(/[（(]/g, "(").replace(/[）)]/g, ")");
    return t.trim();
  }

  function safeFileName(s) {
    return String(s || "")
      .replace(/[\\\/:*?"<>|]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || "名称未設定";
  }

  function getSpotName() {
    const spotValues = Array.from(document.querySelectorAll(".spot-value"))
      .map((el) => normalizeText(el.textContent))
      .filter(Boolean);
    if (spotValues.length) {
      spotValues.sort((a, b) => b.length - a.length);
      return spotValues[0];
    }
    return "名称未設定";
  }

  // 追加: 入力フォームの物件名を優先し、未入力時は既存の物件名取得にフォールバック
  function getPdfDisplayName() {
    return getInputValue("pdf_propertyName") || getSpotName();
  }

  function fmtJaDate(d = new Date()) {
    return d.toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" });
  }

  function $(id) {
    return document.getElementById(id);
  }

  function getInputValue(id) {
    const el = $(id);
    if (!el) return "";
    const v = ("value" in el) ? el.value : el.textContent;
    return normalizeText(v);
  }

  function parseNumberLoose(s) {
    const t = normalizeText(s);
    if (!t) return null;
    const n = Number(t.replace(/,/g, "").replace(/[^0-9.\-]/g, ""));
    return Number.isFinite(n) ? n : null;
  }

  function fmt2(n) {
    if (n == null || !Number.isFinite(n)) return "-";
    return n.toFixed(2);
  }

  function fmtIntLike(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return "-";
    return Math.round(x).toLocaleString("ja-JP");
  }

  function setText(id, text) {
    const el = $(id);
    if (!el) return;
    el.textContent = text ?? "";
  }

  // --- 追加：マイナス値なら赤字（.is-neg）を付けて表示 ---
  function setKWithNegClass(id, valueK) {
    const el = $(id);
    if (!el) return;

    const n = Number(valueK);
    if (!Number.isFinite(n)) {
      el.textContent = "-";
      el.classList.remove("is-neg");
      return;
    }

    // 表示（千円の整数）
    el.textContent = fmtIntLike(n);

    // マイナスなら赤
    if (n < 0) el.classList.add("is-neg");
    else el.classList.remove("is-neg");
  }

  function setTextFromDom(outId, fromDomId, fallback = "-") {
    const t = normalizeText($(fromDomId)?.textContent || "");
    setText(outId, t || fallback);
  }

  // yyyy/MM/dd or yyyy-MM-dd or yyyyMMdd or month-only
  function parseYmdLoose(s) {
    const t = normalizeText(s);
    if (!t) return null;

    let m = t.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (y && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return { y, mo, d };
      return null;
    }

    m = t.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (y && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return { y, mo, d };
      return null;
    }

    const n = Number(t);
    if (Number.isFinite(n) && n >= 1 && n <= 12) {
      const now = new Date();
      return { y: now.getFullYear(), mo: n, d: 1 };
    }

    return null;
  }

  function fmtOpenMonthFromAny() {
    const raw1 = getInputValue("plannedOpeningDate");
    const raw2 = getInputValue("disp_opening");
    const raw = raw1 || raw2;

    const ymd = parseYmdLoose(raw);
    if (!ymd) return "-";
    return `${ymd.y}年${String(ymd.mo).padStart(2, "0")}月`;
  }

  function addMonths(y, m, add) {
    let yy = y;
    let mm = m + add;
    while (mm > 12) { mm -= 12; yy += 1; }
    while (mm < 1) { mm += 12; yy -= 1; }
    return { y: yy, m: mm };
  }

  function fiscalYearOf(y, m) {
    // 3-12: y年度, 1-2: (y-1)年度
    return (m >= 3) ? y : (y - 1);
  }

  // ✅「開店月度を含めない、本年度残り月数」：開店月度は含めない、2月まで
  function computeRemainingMonthsToFebExcludingOpen(openY, openM) {
    const endY = (openM >= 3) ? (openY + 1) : openY;
    const endM = 2;

    // 翌月から
    let cur = addMonths(openY, openM, 1);
    let cnt = 0;

    const endAbs = endY * 12 + (endM - 1);
    while (cur.y * 12 + (cur.m - 1) <= endAbs) {
      cnt += 1;
      cur = addMonths(cur.y, cur.m, 1);
      if (cnt > 24) break;
    }
    return Math.max(0, cnt);
  }

  // -------------------------
  // normalizeSpot（面積/駐車台数 等）
  // -------------------------
  function readNormalizedSpotFromGlobals() {
    const candidates = [
      window.__normalizedSpot,
      window.normalizedSpot,
      window.currentSpotNormalized,
      window.latestSpotNormalized,
      window.spotNormalized,
      window.currentSpot,
      window.latestSpot,
      window.spot,
    ].filter(Boolean);

    for (const c of candidates) {
      if (
        c &&
        typeof c === "object" &&
        ("contractArea" in c ||
          "salesArea" in c ||
          "hourlyPattern" in c ||
          "layout" in c ||
          "contractType" in c ||
          "buildingType" in c ||
          "parkingCount" in c)
      ) {
        return c;
      }
      if (c && typeof c === "object" && c.normalized && typeof c.normalized === "object") {
        const n = c.normalized;
        if (
          "contractArea" in n ||
          "salesArea" in n ||
          "hourlyPattern" in n ||
          "layout" in n ||
          "contractType" in n ||
          "buildingType" in n ||
          "parkingCount" in n
        ) return n;
      }
    }
    return null;
  }

  function getSpotModelFromNormalized() {
    const n = readNormalizedSpotFromGlobals();
    return {
      contract: n ? parseNumberLoose(n.contractArea) : null,
      sales: n ? parseNumberLoose(n.salesArea) : null,
      hourlyPatternText: n ? (normalizeText(n.hourlyPattern ?? "") || "-") : "-",
      hourlyWage: n ? parseNumberLoose(n.hourlyPattern) : null,
      layout: n ? (normalizeText(n.layout ?? "") || "") : "",
      contractType: n ? (normalizeText(n.contractType ?? "") || "") : "",
      buildingType: n ? (normalizeText(n.buildingType ?? "") || "") : "",
      parkingCount: n ? parseNumberLoose(n.parkingCount) : null,
    };
  }

  // -------------------------
  // laborCostCalc.js の計算結果（PDF用）
  // -------------------------
  function getLaborPdfFromGlobal() {
    const lp = window.__laborPdf;
    if (!lp || typeof lp !== "object") return null;
    const has = ("laborY1K" in lp) || ("laborY2PlusK" in lp) || ("wageYenPerHour" in lp);
    if (!has) return null;
    return lp;
  }

  // -------------------------
  // constructionCard.js の計算結果（一次情報）
  // -------------------------
  function readCurrentConstruction() {
    const c = window.currentConstruction;
    if (!c || typeof c !== "object") return null;
    const hasAny =
      ("interior" in c) || ("refrigeration" in c) || ("registerSystem" in c) || ("investmentTotalK" in c);
    return hasAny ? c : null;
  }

  function num0(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  // constructionCard.js 同等の初期費用計算（k入力優先）
  function calcInitialFeeK(kInputId, monthsInputId) {
    const kEl = document.getElementById(kInputId);
    const mEl = document.getElementById(monthsInputId);

    const kVal = num0(parseNumberLoose(kEl?.value ?? ""));
    const mVal = num0(parseNumberLoose(mEl?.value ?? ""));

    if (kEl && String(kEl.value ?? "").trim() !== "") return kVal;
    return kVal * mVal;
  }

  function getInitialCostInputsK_likeConstructionCard() {
    const depositK = calcInitialFeeK("init-deposit-k", "init-deposit-months");
    const keyMoneyK = calcInitialFeeK("init-keymoney-k", "init-keymoney-months");
    const brokerageK = calcInitialFeeK("init-brokerage-k", "init-brokerage-months");
    const consultK = calcInitialFeeK("init-consult-k", "init-consult-months");
    const constructionAssistanceK = num0(parseNumberLoose(getInputValue("construction-assistance-k")));

    const initialInputTotalK =
      num0(depositK) + num0(keyMoneyK) + num0(brokerageK) + num0(consultK) + num0(constructionAssistanceK);

    return {
      depositK: num0(depositK),
      keyMoneyK: num0(keyMoneyK),
      brokerageK: num0(brokerageK),
      consultK: num0(consultK),
      constructionAssistanceK: num0(constructionAssistanceK),
      initialInputTotalK: num0(initialInputTotalK),
    };
  }

  async function ensureConstructionReady() {
    if (readCurrentConstruction()) return true;

    const btn = document.getElementById("btnConstructionCalc");
    if (!btn) return false;

    if (btn.dataset.pdfCalcKick !== "1") {
      btn.dataset.pdfCalcKick = "1";
      try { btn.click(); } catch (_) {}
      setTimeout(() => { delete btn.dataset.pdfCalcKick; }, 1500);
    }

    const t0 = Date.now();
    return await new Promise((resolve) => {
      const timer = setInterval(() => {
        if (readCurrentConstruction()) {
          clearInterval(timer);
          resolve(true);
          return;
        }
        if (Date.now() - t0 > 3500) {
          clearInterval(timer);
          resolve(false);
        }
      }, 120);
    });
  }

  // -------------------------
  // salesCalc / storeOperatingProfitCalc の結果待ち
  // -------------------------
  function hasSalesRows() {
    return Array.isArray(window.__plRows) && window.__plRows.length > 0;
  }
  function hasStoreOpRows() {
    return Array.isArray(window.__storeOpProfitK) && window.__storeOpProfitK.length > 0;
  }

  async function ensureSalesReady() {
    if (hasSalesRows()) return true;

    const btn = document.getElementById("btnCalc");
    if (!btn) return false;

    if (btn.dataset.pdfSalesKick !== "1") {
      btn.dataset.pdfSalesKick = "1";
      try { btn.click(); } catch (_) {}
      setTimeout(() => { delete btn.dataset.pdfSalesKick; }, 1500);
    }

    const t0 = Date.now();
    return await new Promise((resolve) => {
      const timer = setInterval(() => {
        if (hasSalesRows()) {
          clearInterval(timer);
          resolve(true);
          return;
        }
        if (Date.now() - t0 > 3500) {
          clearInterval(timer);
          resolve(false);
        }
      }, 120);
    });
  }

  async function ensureStoreOpReady() {
    if (hasStoreOpRows()) return true;

    const okSales = await ensureSalesReady();
    if (!okSales) return false;

    const t0 = Date.now();
    return await new Promise((resolve) => {
      const timer = setInterval(() => {
        if (hasStoreOpRows()) {
          clearInterval(timer);
          resolve(true);
          return;
        }
        if (Date.now() - t0 > 3500) {
          clearInterval(timer);
          resolve(false);
        }
      }, 120);
    });
  }

  function computeInvestmentPlanFromConstructionCard() {
    const cc = readCurrentConstruction() || {};

    const buildingCostK = num0(parseNumberLoose(getInputValue("building-cost-k")));

    const generalK =
      num0(cc.interior) +
      num0(cc.airConditioning) +
      num0(cc.partition) +
      num0(cc.shutter);

    const refrigerationK = num0(cc.refrigeration);

    const buildingFixturesK =
      num0(cc.lighting) +
      num0(cc.flooring) +
      num0(cc.rollScreen);

    const displayFixturesK =
      num0(cc.gondola) +
      num0(cc.hcFixtures) +
      num0(cc.drinkFixtures);

    const signageK = num0(cc.signNewDesign);

    const otherEquipDesignK =
      num0(cc.design) +
      num0(cc.equipment1Kajun) +
      num0(cc.equipment2Taiko) +
      num0(cc.photocatalyst) +
      num0(cc.tobaccoFixtures) +
      num0(cc.miscBackroomItems);

    const usageChangeK = num0(cc.usageChange);
    const preDemolitionK = num0(cc.preDemolition);
    const bWorkK = num0(cc.bWork);
    const fireAlarmEtcK = num0(cc.fireAlarmEtc);
    const asbestosK = num0(cc.asbestos);

    const nonStandardK =
      usageChangeK + preDemolitionK + bWorkK + fireAlarmEtcK + asbestosK;

    const systemK = num0(cc.otherSystem);
    const registerK = num0(cc.registerSystem);

    const staffedRegisters = num0(parseNumberLoose(getInputValue("serviceCounter")));
    const cashSelf = num0(parseNumberLoose(getInputValue("cashSelf")));
    const cashless = num0(parseNumberLoose(getInputValue("cashless")));
    const selfRegisters = cashSelf + cashless;

    const investSubtotalK =
      buildingCostK +
      generalK +
      refrigerationK +
      buildingFixturesK +
      displayFixturesK +
      signageK +
      otherEquipDesignK +
      nonStandardK +
      systemK +
      registerK;

    const init = getInitialCostInputsK_likeConstructionCard();
    const brokerageConsultK = init.brokerageK + init.consultK;
    const brokerageEtcTotalK = init.keyMoneyK + init.brokerageK + init.consultK;

    const totalInvestK = investSubtotalK + brokerageEtcTotalK + init.depositK + init.constructionAssistanceK;

    return {
      buildingCostK,
      generalK,
      refrigerationK,
      buildingFixturesK,
      displayFixturesK,
      signageK,
      otherEquipDesignK,
      nonStandardK,

      usageChangeK,
      preDemolitionK,

      systemK,
      registerK,
      staffedRegisters,
      selfRegisters,

      investSubtotalK,

      brokerageEtcTotalK,
      brokerageConsultK,
      keyMoneyK: init.keyMoneyK,

      depositK: init.depositK,

      constructionAssistK: init.constructionAssistanceK,
      constructionAssistMonths: num0(parseNumberLoose(getInputValue("construction-assistance-months"))),

      totalInvestK,
    };
  }

  // -------------------------
  // ✅ 営業計画（年度合計）を作る
  // -------------------------
  function computeBusinessPlan5y() {
    const rows = Array.isArray(window.__plRows) ? window.__plRows : [];
    const opArr = Array.isArray(window.__storeOpProfitK) ? window.__storeOpProfitK : [];

    const open = parseYmdLoose(getInputValue("plannedOpeningDate")) ||
      (() => {
        const first = rows[0]?.ymLabel || "";
        const m = String(first).match(/^(\d{4})年(\d{1,2})月/);
        if (!m) return null;
        return { y: Number(m[1]), mo: Number(m[2]), d: 1 };
      })();

    if (!open) {
      return {
        remainMonths: "-",
        years: ["-", "-", "-", "-", "-"],
        sales: [0, 0, 0, 0, 0],
        op: [0, 0, 0, 0, 0],
        daily: [null, null, null, null, null],
      };
    }

    const fy0 = fiscalYearOf(open.y, open.mo);
    const years = [fy0, fy0 + 1, fy0 + 2, fy0 + 3, fy0 + 4].map(y => `${y}年度`);

    const salesSum = new Map();
    const opSum = new Map();

    // ✅ 今回：開店月度も含める（=除外しない）
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const y = Number(r?.year);
      const m = Number(r?.month);
      if (!Number.isFinite(y) || !Number.isFinite(m)) continue;

      const fy = fiscalYearOf(y, m);

      const monthlySales = num0(r?.monthlySales);
      salesSum.set(fy, (salesSum.get(fy) || 0) + monthlySales);

      const opv = num0(opArr[i]);
      opSum.set(fy, (opSum.get(fy) || 0) + opv);
    }

    const sales = [fy0, fy0 + 1, fy0 + 2, fy0 + 3, fy0 + 4].map(fy => num0(salesSum.get(fy)));
    const op = [fy0, fy0 + 1, fy0 + 2, fy0 + 3, fy0 + 4].map(fy => num0(opSum.get(fy)));

    const dailyIds = ["daily10y_y1", "daily10y_y2", "daily10y_y3", "daily10y_y4", "daily10y_y5plus"];
    const daily = dailyIds.map(id => {
      const t = normalizeText(document.getElementById(id)?.textContent || "");
      const n = parseNumberLoose(t);
      return (n == null) ? null : n;
    });

    const remainMonths = computeRemainingMonthsToFebExcludingOpen(open.y, open.mo);

    return {
      remainMonths,
      years,
      sales,
      op,
      daily,
    };
  }

  // -------------------------
  // fieldset/mount
  // -------------------------
  function findPdfFieldset() {
    const fieldsets = Array.from(document.querySelectorAll("fieldset"));
    for (const fs of fieldsets) {
      const lg = fs.querySelector(":scope > legend");
      if (!lg) continue;
      if (normalizeText(lg.textContent) === normalizeText(PDF_FIELDSET_LEGEND)) return fs;
    }
    for (const fs of fieldsets) {
      const lg = fs.querySelector(":scope > legend");
      if (!lg) continue;
      const label = normalizeText(lg.textContent);
      if (label.includes("経営計画書") && label.includes("PDF")) return fs;
    }
    return null;
  }

  function ensureMount(fieldset) {
    let mount = $(MOUNT_ID);
    if (mount && mount.closest("fieldset") === fieldset) return mount;

    mount = document.createElement("div");
    mount.id = MOUNT_ID;
    mount.style.marginTop = "10px";
    fieldset.appendChild(mount);
    return mount;
  }

  // -------------------------
  // DOM builder
  // -------------------------
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else node.setAttribute(k, v);
    }
    for (const ch of children) {
      if (ch == null) continue;
      node.appendChild(typeof ch === "string" ? document.createTextNode(ch) : ch);
    }
    return node;
  }

  function buildPdfDom() {
    const root = el("div", { id: PDF_ROOT_ID, class: "pdf-block" });

    // Header
    const header = el("div", { class: "pdf-header" }, [
      el("h2", { class: "pdf-title" }, [
        document.createTextNode("まいばすけっと "),
        el("span", { id: "pdf_name", class: "pdf-name" }),
        document.createTextNode(" 経営計画書"),
      ]),
      el("div", { class: "pdf-meta" }, [
        el("div", {}, [document.createTextNode("作成日："), el("span", { id: "pdf_current_date" })]),
        el("div", {}, [document.createTextNode("作成者："), el("span", { id: "pdf_manager" })]),
      ]),
    ]);
    root.appendChild(header);
    root.appendChild(el("hr", { class: "pdf-hr" }));

    // 1.
    root.appendChild(el("h3", { class: "pdf-h3", text: "1. 物件地周辺の概要" }));
    const box = el("div", { class: "pdf-box" }, [
      el("div", { class: "pdf-box-title", text: "概要" }),
      el("div", { id: "pdf_area_overview", class: "pdf-box-text", text: "-" }),
      el("div", { class: "pdf-spacer" }),
      el("div", { class: "pdf-box-title", text: "（１）狙い：商圏世帯と生活者の特徴" }),
      el("div", { id: "pdf_trade_intent", class: "pdf-box-text", text: "-" }),
    ]);
    root.appendChild(box);

    // （２）世帯数状況（50%）
    root.appendChild(el("h3", { class: "pdf-h3 mt", text: "（２）世帯数状況" }));

    const tblWrap = el("div", { class: "pdf-house-wrap" });
    tblWrap.style.width = "50%";
    tblWrap.style.maxWidth = "520px";

    const tbl = el("table", { class: "pdf-table pdf-house-table" });

    const thead = el("thead");
    thead.appendChild(el("tr", {}, [
      el("th", { class: "pdf-th", text: "" }),
      el("th", { class: "pdf-th", text: "3分商圏", colspan: "3" }),
    ]));
    thead.appendChild(el("tr", {}, [
      el("th", { class: "pdf-th", text: "" }),
      el("th", { class: "pdf-th", text: "世帯数" }),
      el("th", { class: "pdf-th", text: "人口総数" }),
      el("th", { class: "pdf-th", text: "1世帯当り平均人口" }),
    ]));
    tbl.appendChild(thead);

    const tbody = el("tbody");
    tbody.appendChild(el("tr", {}, [
      el("th", { class: "pdf-th", text: "合計" }),
      el("td", { id: "pdf_households", class: "pdf-td-right", text: "-" }),
      el("td", { id: "pdf_population", class: "pdf-td-right", text: "-" }),
      el("td", { id: "pdf_avg_pop", class: "pdf-td-right", text: "-" }),
    ]));
    tbl.appendChild(tbody);

    tblWrap.appendChild(tbl);
    root.appendChild(tblWrap);

    // （３）
    root.appendChild(el("h3", { class: "pdf-h3 mt", text: "（３）開店予定日、開店時刻、閉店時刻" }));
    const row = el("div", { class: "pdf-row" }, [
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "開店予定月" }),
        el("div", { id: "pdf_open_month", class: "pdf-card-value", text: "-" }),
      ]),
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "開店時刻" }),
        el("div", { id: "pdf_open_time", class: "pdf-card-value", text: "-" }),
      ]),
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "閉店時刻" }),
        el("div", { id: "pdf_close_time", class: "pdf-card-value", text: "-" }),
      ]),
    ]);
    root.appendChild(row);

    // （４）建物計画
    root.appendChild(el("h3", { class: "pdf-h3 mt", text: "（４）建物計画" }));
    root.appendChild(el("div", { class: "pdf-subtitle", text: "①床面積内訳" }));

    const areaRow = el("div", { class: "pdf-row" }, [
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "賃貸借面積（坪）" }),
        el("div", { id: "pdf_contract_tsubo", class: "pdf-card-value", text: "-" }),
      ]),
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "売場面積（坪）" }),
        el("div", { id: "pdf_salesfloor_tsubo", class: "pdf-card-value", text: "-" }),
      ]),
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "後方面積（坪）" }),
        el("div", { id: "pdf_backroom_tsubo", class: "pdf-card-value", text: "-" }),
      ]),
    ]);
    root.appendChild(areaRow);

    // （５）収益予測（月間）
    root.appendChild(el("h3", { class: "pdf-h3 mt", text: "（５）収益予測（月間）" }));

    const grid = el("div", { class: "pdf-rev-grid" }, [
      // --- PL(3年目月平均) ---
      el("div", { class: "pdf-rev-block" }, [
        el("div", { class: "pdf-rev-head", text: "PL（3年目月平均）" }),
        el("table", { class: "pdf-rev-table" }, [
          el("thead", {}, [
            el("tr", {}, [
              el("th", { class: "pdf-rev-th", text: "（単位千円）" }),
              el("th", { class: "pdf-rev-th", text: "金額" }),
              el("th", { class: "pdf-rev-th", text: "売比" }),
            ]),
          ]),
          el("tbody", {}, [
            el("tr", {}, [ el("th", { class: "pdf-rev-thl", text: "売上高" }), el("td", { id: "pdf_pl_sales_y3", class: "pdf-rev-tdr", text: "-" }), el("td", { id: "pdf_pl_sales_y3_r", class: "pdf-rev-tdr", text: "-" }) ]),
            el("tr", {}, [ el("th", { class: "pdf-rev-thl", text: "営業総利益" }), el("td", { id: "pdf_pl_gp_y3", class: "pdf-rev-tdr", text: "-" }), el("td", { id: "pdf_pl_gp_y3_r", class: "pdf-rev-tdr", text: "-" }) ]),
            el("tr", {}, [ el("th", { class: "pdf-rev-thl", text: "人件費" }), el("td", { id: "pdf_pl_labor_y3", class: "pdf-rev-tdr", text: "-" }), el("td", { id: "pdf_pl_labor_y3_r", class: "pdf-rev-tdr", text: "-" }) ]),
            el("tr", {}, [ el("th", { class: "pdf-rev-thl", text: "販売管理費計" }), el("td", { id: "pdf_pl_sga_y3", class: "pdf-rev-tdr", text: "-" }), el("td", { id: "pdf_pl_sga_y3_r", class: "pdf-rev-tdr", text: "-" }) ]),
            el("tr", {}, [ el("th", { class: "pdf-rev-thl", text: "月額家賃" }), el("td", { id: "pdf_pl_rent_y3", class: "pdf-rev-tdr", text: "-" }), el("td", { id: "pdf_pl_rent_y3_r", class: "pdf-rev-tdr", text: "-" }) ]),
            el("tr", {}, [ el("th", { class: "pdf-rev-thl", text: "設備費計" }), el("td", { id: "pdf_pl_fac_y3", class: "pdf-rev-tdr", text: "-" }), el("td", { id: "pdf_pl_fac_y3_r", class: "pdf-rev-tdr", text: "-" }) ]),
            el("tr", {}, [ el("th", { class: "pdf-rev-thl", text: "一般費合計" }), el("td", { id: "pdf_pl_gen_y3", class: "pdf-rev-tdr", text: "-" }), el("td", { id: "pdf_pl_gen_y3_r", class: "pdf-rev-tdr", text: "-" }) ]),
            el("tr", {}, [ el("th", { class: "pdf-rev-thl", text: "販売一般管理費計" }), el("td", { id: "pdf_pl_sgat_y3", class: "pdf-rev-tdr", text: "-" }), el("td", { id: "pdf_pl_sgat_y3_r", class: "pdf-rev-tdr", text: "-" }) ]),
            el("tr", { class: "pdf-rev-strong" }, [ el("th", { class: "pdf-rev-thl", text: "店舗利益" }), el("td", { id: "pdf_pl_storeop_y3", class: "pdf-rev-tdr", text: "-" }), el("td", { id: "pdf_pl_storeop_y3_r", class: "pdf-rev-tdr", text: "-" }) ]),
          ]),
        ]),
      ]),

      // --- 売上予測 ---
      el("div", { class: "pdf-rev-block" }, [
        el("div", { class: "pdf-rev-head", text: "売上予測" }),
        el("table", { class: "pdf-rev-table" }, [
          el("thead", {}, [
            el("tr", {}, [
              el("th", { class: "pdf-rev-th", text: "（単位千円）" }),
              el("th", { class: "pdf-rev-th", text: "売上高" }),
            ]),
          ]),
          el("tbody", {}, [
            el("tr", {}, [ el("th", { class: "pdf-rev-thl", text: "新予測計算" }), el("td", { id: "pdf_sales_forecast_new", class: "pdf-rev-tdr", text: "-" }) ]),
            el("tr", {}, [ el("th", { class: "pdf-rev-thl", text: "AI予測" }), el("td", { id: "pdf_sales_forecast_ai", class: "pdf-rev-tdr", text: "0" }) ]),
          ]),
        ]),
        el("div", { class: "pdf-rev-mini" }, [
          el("div", { class: "pdf-rev-mini-row" }, [
            el("span", { class: "pdf-rev-mini-label", text: "物流費" }),
            el("span", { id: "pdf_logi_y3", class: "pdf-rev-mini-val", text: "-" }),
          ]),
          el("div", { class: "pdf-rev-warn", text: "※別途物流費発生の場合は販売管理費に計上" }),
        ]),
      ]),

      // --- 人件費 ---
      el("div", { class: "pdf-rev-block" }, [
        el("div", { class: "pdf-rev-head", text: "人件費" }),
        el("table", { class: "pdf-rev-table" }, [
          el("thead", {}, [
            el("tr", {}, [
              el("th", { class: "pdf-rev-th", text: "（単位千円）" }),
              el("th", { class: "pdf-rev-th", text: "金額", colspan: "2" }),
            ]),
            el("tr", {}, [
              el("th", { class: "pdf-rev-th", text: "" }),
              el("th", { class: "pdf-rev-th", text: "1年目" }),
              el("th", { class: "pdf-rev-th", text: "2年目以降平均" }),
            ]),
          ]),
          el("tbody", {}, [
            el("tr", {}, [
              el("th", { class: "pdf-rev-thl", text: "人件費合計" }),
              el("td", { id: "pdf_labor_total_y1", class: "pdf-rev-tdr", text: "-" }),
              el("td", { id: "pdf_labor_total_y2", class: "pdf-rev-tdr", text: "-" }),
            ]),
            el("tr", {}, [
              el("th", { class: "pdf-rev-thl", text: "社員人件費" }),
              el("td", { id: "pdf_labor_staff_y1", class: "pdf-rev-tdr", text: "330" }),
              el("td", { id: "pdf_labor_staff_y2", class: "pdf-rev-tdr", text: "165" }),
            ]),
            el("tr", {}, [
              el("th", { class: "pdf-rev-thl", text: "Co社員人件費" }),
              el("td", { id: "pdf_labor_co_y1", class: "pdf-rev-tdr", text: "-" }),
              el("td", { id: "pdf_labor_co_y2", class: "pdf-rev-tdr", text: "-" }),
            ]),
            el("tr", {}, [
              el("th", { class: "pdf-rev-thl", text: "Co社員時給" }),
              el("td", { id: "pdf_labor_wage_y1", class: "pdf-rev-tdr", text: "-" }),
              el("td", { id: "pdf_labor_wage_y2", class: "pdf-rev-tdr", text: "-" }),
            ]),
            el("tr", {}, [
              el("th", { class: "pdf-rev-thl", text: "必要人時（H）" }),
              el("td", { id: "pdf_labor_hours_y1", class: "pdf-rev-tdr", text: "-" }),
              el("td", { id: "pdf_labor_hours_y2", class: "pdf-rev-tdr", text: "-" }),
            ]),
          ]),
        ]),
      ]),
    ]);

    root.appendChild(grid);

    // 2. 投資計画（単位千円）
    root.appendChild(el("h3", { class: "pdf-h3 mt", text: "2. 投資計画（単位千円）" }));

    const investRow = el("div", { class: "pdf-row" }, [
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "投資回収期間" }),
        el("div", { id: "pdf_invest_payback", class: "pdf-card-value", text: "-" }),
      ]),
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "建築モデル" }),
        el("div", { id: "pdf_build_model", class: "pdf-card-value", text: "-" }),
      ]),
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "立地特性" }),
        el("div", { id: "pdf_loc_class", class: "pdf-card-value", text: "-" }),
      ]),
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "駐車台数" }),
        el("div", { id: "pdf_parking_count", class: "pdf-card-value", text: "-" }),
      ]),
    ]);
    root.appendChild(investRow);

    // 投資計画 内訳
    root.appendChild(el("div", { class: "pdf-subtitle", text: "投資計画 内訳" }));

    const investTbl = el("table", { class: "pdf-table pdf-invest-table" }, [
      el("thead", {}, [
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "項目" }),
          el("th", { class: "pdf-th", text: "事業（千円）" }),
          el("th", { class: "pdf-th", text: "備考" }),
        ]),
      ]),
      el("tbody", {}, [
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "建築工事" }),
          el("td", { id: "pdf_inv_building", class: "pdf-td-right", text: "-" }),
          el("td", { class: "pdf-td", text: "建物建築費" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "一般工事" }),
          el("td", { id: "pdf_inv_general", class: "pdf-td-right", text: "-" }),
          el("td", { class: "pdf-td", text: "建設内装工事・電気設備・給排水工事・空調設備・諸経費" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "冷凍冷蔵・什器" }),
          el("td", { id: "pdf_inv_refrig", class: "pdf-td-right", text: "-" }),
          el("td", { class: "pdf-td", text: "冷凍冷蔵什器・オープンウォークイン・冷凍機・制御盤・冷却設備工事" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "建築・備品" }),
          el("td", { id: "pdf_inv_buildfix", class: "pdf-td-right", text: "-" }),
          el("td", { class: "pdf-td", text: "照明・器具、床タイル材、ロールスクリーン" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "陳列器具什器" }),
          el("td", { id: "pdf_inv_displayfix", class: "pdf-td-right", text: "-" }),
          el("td", { class: "pdf-td", text: "ゴンドラなど" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "看板工事" }),
          el("td", { id: "pdf_inv_signage", class: "pdf-td-right", text: "-" }),
          el("td", { class: "pdf-td", text: "看板(テント含む)・店内サイン・特注サイン" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "その他備品・設計費用" }),
          el("td", { id: "pdf_inv_other", class: "pdf-td-right", text: "-" }),
          el("td", { class: "pdf-td", text: "備品類・テナー・ムービングラック・ロッカー・電子レンジ/設計費用593千" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "標準外工事" }),
          el("td", { id: "pdf_inv_nonstd", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_inv_nonstd_note", class: "pdf-td", text: "-" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "システム費用" }),
          el("td", { id: "pdf_inv_system", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_inv_system_note", class: "pdf-td", text: "-" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "レジ費用" }),
          el("td", { id: "pdf_inv_register", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_inv_register_note", class: "pdf-td", text: "-" }),
        ]),
        el("tr", { class: "pdf-invest-strong" }, [
          el("th", { class: "pdf-th", text: "投資額合計" }),
          el("td", { id: "pdf_inv_subtotal", class: "pdf-td-right", text: "-" }),
          el("td", { class: "pdf-td", text: "" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "仲介手数料・礼金・コンサル" }),
          el("td", { id: "pdf_inv_broker_total", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_inv_broker_note", class: "pdf-td", text: "-" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "敷金" }),
          el("td", { id: "pdf_inv_deposit", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_deposit_note", class: "pdf-td", text: "-" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "建設協力金（保証金）" }),
          el("td", { id: "pdf_inv_assist", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_inv_assist_note", class: "pdf-td", text: "-" }),
        ]),
        el("tr", { class: "pdf-invest-strong" }, [
          el("th", { class: "pdf-th", text: "総投資額合計" }),
          el("td", { id: "pdf_inv_total", class: "pdf-td-right", text: "-" }),
          el("td", { class: "pdf-td", text: "仲介手数料・礼金・敷金・建設協力金含む" }),
        ]),
      ]),
    ]);
    root.appendChild(investTbl);

    // 3. 営業計画（単位千円）
    root.appendChild(el("h3", { class: "pdf-h3 mt", text: "3. 営業計画（単位千円）" }));
    root.appendChild(el("div", {
      class: "pdf-subtitle",
      text: "開店月度を含めない、本年度残り月数："
    }));
    root.appendChild(el("div", { class: "pdf-row" }, [
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "本年度残り月数" }),
        el("div", { id: "pdf_bp_remain_months", class: "pdf-card-value", text: "-" }),
      ]),
    ]));

    const bpTbl = el("table", { class: "pdf-table pdf-bp-table" }, [
      el("thead", {}, [
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "（単位：千円）" }),
          el("th", { class: "pdf-th", id: "pdf_bp_y0", text: "-" }),
          el("th", { class: "pdf-th", id: "pdf_bp_y1", text: "-" }),
          el("th", { class: "pdf-th", id: "pdf_bp_y2", text: "-" }),
          el("th", { class: "pdf-th", id: "pdf_bp_y3", text: "-" }),
          el("th", { class: "pdf-th", id: "pdf_bp_y4", text: "-" }),
        ]),
      ]),
      el("tbody", {}, [
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "売上高" }),
          el("td", { id: "pdf_bp_sales_0", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_bp_sales_1", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_bp_sales_2", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_bp_sales_3", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_bp_sales_4", class: "pdf-td-right", text: "-" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "営業利益" }),
          el("td", { id: "pdf_bp_op_0", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_bp_op_1", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_bp_op_2", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_bp_op_3", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_bp_op_4", class: "pdf-td-right", text: "-" }),
        ]),
        el("tr", {}, [
          el("th", { class: "pdf-th", text: "日販予想" }),
          el("td", { id: "pdf_bp_daily_0", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_bp_daily_1", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_bp_daily_2", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_bp_daily_3", class: "pdf-td-right", text: "-" }),
          el("td", { id: "pdf_bp_daily_4", class: "pdf-td-right", text: "-" }),
        ]),
      ]),
    ]);
    root.appendChild(bpTbl);

    // 4. 契約形態（pdf-rowで4枚）
    root.appendChild(el("h3", { class: "pdf-h3 mt", text: "4. 契約形態" }));

    const contractRow = el("div", { class: "pdf-row" }, [
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "契約区分" }),
        el("div", { id: "pdf_contract_kind", class: "pdf-card-value", text: "-" }),
      ]),
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "契約期間（年）" }),
        el("div", { id: "pdf_contract_years", class: "pdf-card-value", text: "-" }),
      ]),
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "中途解約（か月前）" }),
        el("div", { id: "pdf_early_cancel", class: "pdf-card-value", text: "-" }),
      ]),
      el("div", { class: "pdf-card" }, [
        el("div", { class: "pdf-card-label", text: "不解約期間（年）" }),
        el("div", { id: "pdf_no_cancel_years", class: "pdf-card-value", text: "-" }),
      ]),
    ]);
    root.appendChild(contractRow);

    return root;
  }

  // -------------------------
  // 値反映
  // -------------------------
  function hydratePdfDom() {
    setText("pdf_name", getPdfDisplayName());
    setText("pdf_current_date", fmtJaDate(new Date()));
    setText("pdf_manager", getInputValue("pdf_staffName") || "-");

    setText("pdf_area_overview", getInputValue("pdf_areaOverview") || "-");
    setText("pdf_trade_intent", getInputValue("pdf_tradeAreaIntent") || "-");

    // （２）平均人口 = 人口総数 / 世帯数
    const hh = parseNumberLoose(getInputValue("pdf_households3min"));
    const pop = parseNumberLoose(getInputValue("pdf_population3min"));

    const hhCell = $("pdf_households");
    const popCell = $("pdf_population");
    const avgCell = $("pdf_avg_pop");

    if (hhCell) hhCell.textContent = (hh == null ? "-" : `${Math.round(hh).toLocaleString("ja-JP")}世帯`);
    if (popCell) popCell.textContent = (pop == null ? "-" : `${Math.round(pop).toLocaleString("ja-JP")}人`);
    if (avgCell) {
      if (hh == null || pop == null || hh === 0) avgCell.textContent = "-";
      else avgCell.textContent = `${(pop / hh).toFixed(2)}人`;
    }

    // （３）
    setText("pdf_open_month", fmtOpenMonthFromAny());
    setText("pdf_open_time", getInputValue("pdf_openTime") || "-");
    setText("pdf_close_time", getInputValue("pdf_closeTime") || "-");

    // （４）建物計画
    const sm = getSpotModelFromNormalized();
    const contract = sm.contract;
    const sales = sm.sales;
    const backroom = (contract != null && sales != null) ? (contract - sales) : null;

    setText("pdf_contract_tsubo", contract == null ? "-" : fmt2(contract));
    setText("pdf_salesfloor_tsubo", sales == null ? "-" : fmt2(sales));
    setText("pdf_backroom_tsubo", backroom == null ? "-" : fmt2(backroom));

    // （５）PL（3年目）
    setTextFromDom("pdf_pl_sales_y3", "sales10y_y3");
    setTextFromDom("pdf_pl_sales_y3_r", "sales10y_y3_ratio");
    setTextFromDom("pdf_pl_gp_y3", "gp10y_y3");
    setTextFromDom("pdf_pl_gp_y3_r", "gp10y_y3_ratio");
    setTextFromDom("pdf_pl_labor_y3", "labor10y_y3");
    setTextFromDom("pdf_pl_labor_y3_r", "labor10y_y3_ratio");
    setTextFromDom("pdf_pl_sga_y3", "sga10y_y3");
    setTextFromDom("pdf_pl_sga_y3_r", "sga10y_y3_ratio");
    setTextFromDom("pdf_pl_rent_y3", "rent10y_y3");
    setTextFromDom("pdf_pl_rent_y3_r", "rent10y_y3_ratio");
    setTextFromDom("pdf_pl_fac_y3", "facility10y_y3");
    setTextFromDom("pdf_pl_fac_y3_r", "facility10y_y3_ratio");
    setTextFromDom("pdf_pl_gen_y3", "general10y_y3");
    setTextFromDom("pdf_pl_gen_y3_r", "general10y_y3_ratio");
    setTextFromDom("pdf_pl_sgat_y3", "sgatotal10y_y3");
    setTextFromDom("pdf_pl_sgat_y3_r", "sgatotal10y_y3_ratio");
    setTextFromDom("pdf_pl_storeop_y3", "storeop10y_y3");
    setTextFromDom("pdf_pl_storeop_y3_r", "storeop10y_y3_ratio");

    // 売上予測（新予測計算）
    const hdr = normalizeText($("plHdrTestSales")?.textContent || "");
    const m = hdr.match(/([0-9][0-9,\.]*)\s*千円/);
    const newForecast = m ? m[1] : normalizeText($("daily10y_y3")?.textContent || "");
    setText("pdf_sales_forecast_new", newForecast || "-");

    // 物流費（3年目）
    const logi = normalizeText($("logi10y_y3")?.textContent || "");
    setText("pdf_logi_y3", logi ? `${logi}千円` : "0千円");

    // 人件費（PDF）
    const laborPdf = getLaborPdfFromGlobal();
    const hourlyPatternText = sm.hourlyPatternText;
    const hourlyWageFallback = sm.hourlyWage;

    const laborY1_fromCalc = laborPdf ? Number(laborPdf.laborY1K ?? NaN) : NaN;
    const laborY2_fromCalc = laborPdf ? Number(laborPdf.laborY2PlusK ?? NaN) : NaN;

    const laborY1_fromDom = parseNumberLoose($("labor10y_y1")?.textContent || "");
    const laborY2_fromDom = parseNumberLoose($("labor10y_y2")?.textContent || "");

    const laborY1 = Number.isFinite(laborY1_fromCalc) ? laborY1_fromCalc : (laborY1_fromDom ?? null);
    const laborY2 = Number.isFinite(laborY2_fromCalc) ? laborY2_fromCalc : (laborY2_fromDom ?? null);

    const staffY1 = 330;
    const staffY2 = 165;

    const coY1 = (laborY1 == null) ? null : (laborY1 - staffY1);
    const coY2 = (laborY2 == null) ? null : (laborY2 - staffY2);

    setText("pdf_labor_total_y1", laborY1 == null ? "-" : fmtIntLike(laborY1));
    setText("pdf_labor_total_y2", laborY2 == null ? "-" : fmtIntLike(laborY2));

    setText("pdf_labor_staff_y1", String(staffY1));
    setText("pdf_labor_staff_y2", String(staffY2));

    setText("pdf_labor_co_y1", coY1 == null ? "-" : fmtIntLike(coY1));
    setText("pdf_labor_co_y2", coY2 == null ? "-" : fmtIntLike(coY2));

    const wageFromCalc = laborPdf ? Number(laborPdf.wageYenPerHour ?? NaN) : NaN;
    const wageNum = (Number.isFinite(wageFromCalc) && wageFromCalc > 0)
      ? wageFromCalc
      : (hourlyWageFallback != null && hourlyWageFallback > 0 ? hourlyWageFallback : null);

    const wageLabel = wageNum != null
      ? `${Math.round(wageNum).toLocaleString("ja-JP")}`
      : (hourlyPatternText || "-");

    setText("pdf_labor_wage_y1", wageLabel);
    setText("pdf_labor_wage_y2", wageLabel);

    const h1FromCalc = laborPdf ? Number(laborPdf.needHoursY1 ?? NaN) : NaN;
    const h2FromCalc = laborPdf ? Number(laborPdf.needHoursY2Plus ?? NaN) : NaN;

    const calcHoursFallback = (co, wage) => {
      if (co == null || wage == null || wage === 0) return null;
      return (co * 1000) / (wage * 30 * 1.25);
    };

    const h1 = Number.isFinite(h1FromCalc) ? h1FromCalc : calcHoursFallback(coY1, wageNum);
    const h2 = Number.isFinite(h2FromCalc) ? h2FromCalc : calcHoursFallback(coY2, wageNum);

    setText("pdf_labor_hours_y1", h1 == null ? "-" : fmtIntLike(h1));
    setText("pdf_labor_hours_y2", h2 == null ? "-" : fmtIntLike(h2));

    // 2. 投資計画（カード）
    const payback = normalizeText($("paybackPeriod10y_total")?.textContent || "") || "-";
    setText("pdf_invest_payback", payback || "-");

    const model = [sm.layout, sm.buildingType].map(normalizeText).filter(Boolean).join(" ");
    setText("pdf_build_model", model || "-");

    const locClass = getInputValue("pdf_locationFeature") || "-";
    setText("pdf_loc_class", locClass);

    const pc = sm.parkingCount;
    setText("pdf_parking_count", pc == null ? "-" : `${fmtIntLike(pc)}台`);

    // 投資計画 内訳（constructionCard.js）
    const inv = computeInvestmentPlanFromConstructionCard();

    setText("pdf_inv_building", fmtIntLike(inv.buildingCostK));
    setText("pdf_inv_general", fmtIntLike(inv.generalK));
    setText("pdf_inv_refrig", fmtIntLike(inv.refrigerationK));
    setText("pdf_inv_buildfix", fmtIntLike(inv.buildingFixturesK));
    setText("pdf_inv_displayfix", fmtIntLike(inv.displayFixturesK));
    setText("pdf_inv_signage", fmtIntLike(inv.signageK));
    setText("pdf_inv_other", fmtIntLike(inv.otherEquipDesignK));
    setText("pdf_inv_nonstd", fmtIntLike(inv.nonStandardK));

    setText("pdf_inv_nonstd_note",
      `付帯・解体工事等 ${fmtIntLike(inv.preDemolitionK)}千円　／　用途変更 ${fmtIntLike(inv.usageChangeK)}千円`
    );

    setText("pdf_inv_system", fmtIntLike(inv.systemK));
    setText("pdf_inv_system_note", `システム機器 ${fmtIntLike(inv.systemK)}千円`);

    setText("pdf_inv_register", fmtIntLike(inv.registerK));
    setText("pdf_inv_register_note",
      `レジ費用合計 ${fmtIntLike(inv.registerK)}千円　有人レジ ${fmtIntLike(inv.staffedRegisters)}台　セルフレジ ${fmtIntLike(inv.selfRegisters)}台`
    );

    setText("pdf_inv_subtotal", fmtIntLike(inv.investSubtotalK));

    setText("pdf_inv_broker_total", fmtIntLike(inv.brokerageEtcTotalK));
    setText("pdf_inv_broker_note",
      `仲介手数料・コンサル料 ${fmtIntLike(inv.brokerageConsultK)}千円　／　礼金 ${fmtIntLike(inv.keyMoneyK)}千円`
    );

    setText("pdf_inv_deposit", fmtIntLike(inv.depositK));
    setText("pdf_deposit_note", `保証金 ${fmtIntLike(inv.depositK)}千円`);

    setText("pdf_inv_assist", fmtIntLike(inv.constructionAssistK));
    setText("pdf_inv_assist_note",
      `建設協力金 ${fmtIntLike(inv.constructionAssistK)}千円　支払回数 ${fmtIntLike(inv.constructionAssistMonths)}回`
    );

    setText("pdf_inv_total", fmtIntLike(inv.totalInvestK));

    // 3. 営業計画（年度合計）
    const bp = computeBusinessPlan5y();

    setText("pdf_bp_remain_months", `${String(bp.remainMonths ?? "-")}か月`);

    setText("pdf_bp_y0", bp.years?.[0] ?? "-");
    setText("pdf_bp_y1", bp.years?.[1] ?? "-");
    setText("pdf_bp_y2", bp.years?.[2] ?? "-");
    setText("pdf_bp_y3", bp.years?.[3] ?? "-");
    setText("pdf_bp_y4", bp.years?.[4] ?? "-");

    for (let i = 0; i < 5; i++) setText(`pdf_bp_sales_${i}`, fmtIntLike(bp.sales?.[i] ?? 0));
    for (let i = 0; i < 5; i++) {
      const v = bp.op?.[i];
      setKWithNegClass(`pdf_bp_op_${i}`, v);
    }
    for (let i = 0; i < 5; i++) {
      const v = bp.daily?.[i];
      setText(`pdf_bp_daily_${i}`, (v == null) ? "-" : fmtIntLike(v));
    }

    // 4. 契約形態（カード4枚）
    const yearsVal =
      parseNumberLoose(getInputValue("disp_years")) ??
      parseNumberLoose(getInputValue("yearsToCalc")) ??
      0;

    const earlyCancelMonths = parseNumberLoose(getInputValue("pdf_earlyCancelMonths")) ?? 0;
    const noCancelYears = parseNumberLoose(getInputValue("no-cancel-years")) ?? 0;

    const modelcontractType = [sm.contractType].map(normalizeText).filter(Boolean).join(" ");
    setText("pdf_contract_kind", modelcontractType || "-");

    setText("pdf_contract_years", `${fmtIntLike(yearsVal)}年`);
    setText("pdf_early_cancel", `${fmtIntLike(earlyCancelMonths)}か月前`);
    setText("pdf_no_cancel_years", `${fmtIntLike(noCancelYears)}年`);
  }

  // -------------------------
  // 挿入（常時表示）
  // -------------------------
  function ensureInserted() {
    const fs = findPdfFieldset();
    if (!fs) return false;

    const mount = ensureMount(fs);
    const existing = $(PDF_ROOT_ID);
    if (!existing) {
      mount.innerHTML = "";
      mount.appendChild(buildPdfDom());
    }
    hydratePdfDom();
    return true;
  }

  // -------------------------
  // 折りたたみ中でもPDF生成できるよう、生成時だけhidden解除
  // -------------------------
  function withTemporarilyVisible(targetEl, fn) {
    const changed = [];
    const unhide = (el) => {
      if (!el || !(el instanceof HTMLElement)) return;
      if (el.hidden === true) {
        changed.push(el);
        el.hidden = false;
      }
    };

    let cur = targetEl;
    while (cur && cur !== document.body) {
      unhide(cur);
      cur = cur.parentElement;
    }

    const fs = findPdfFieldset();
    if (fs) Array.from(fs.children).forEach(unhide);

    try {
      return fn();
    } finally {
      for (let i = changed.length - 1; i >= 0; i--) {
        changed[i].hidden = true;
      }
    }
  }

  // -------------------------
  // PDF生成
  // -------------------------
  async function exportPdf() {
    await ensureDeps();

    // 計算を最新化（押し忘れ対策）
    await ensureSalesReady();
    await ensureStoreOpReady();
    await ensureConstructionReady();

    if (!ensureInserted()) {
      alert(`「${PDF_FIELDSET_LEGEND}」の fieldset が見つかりません。`);
      return;
    }

    const target = $(PDF_ROOT_ID);
    if (!target) {
      alert("PDF化するDOM（pdf-content）が見つかりません。");
      return;
    }

    hydratePdfDom();

    return withTemporarilyVisible(target, async () => {
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({
        orientation: PDF_ORIENTATION,
        unit: PDF_UNIT,
        format: PDF_FORMAT,
        compress: true,
      });

      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const contentWidth = pageWidth - PDF_MARGIN_L * 2;
      const contentHeight = pageHeight - PDF_MARGIN_T - PDF_MARGIN_B;

      const canvas = await window.html2canvas(target, {
        backgroundColor: "#ffffff",
        scale: PDF_SCALE,
        useCORS: true,
        logging: false,
        scrollY: -window.scrollY,
      });

      const imgData = canvas.toDataURL("image/jpeg", 1.0);
      const cw = canvas.width;
      const ch = canvas.height;

      const r = Math.min(contentWidth / cw, contentHeight / ch);
      const iw = cw * r;
      const ih = ch * r;

      pdf.addImage(imgData, "JPEG", PDF_MARGIN_L, PDF_MARGIN_T, iw, ih);

      const name = safeFileName(getPdfDisplayName());
      const fileName = `【${name}】経営計画書_${new Date().toISOString().slice(0, 10)}.pdf`;
      pdf.save(fileName);
    });
  }

  // -------------------------
  // イベント
  // -------------------------
  function bindButtonsOnce() {
    const btnPdf = document.getElementById("btnExportPdf");
    if (btnPdf && btnPdf.dataset.boundPdf !== "1") {
      btnPdf.dataset.boundPdf = "1";
      btnPdf.addEventListener("click", () => {
        exportPdf().catch((e) => {
          console.error("[pdf-export] error:", e);
          alert(`PDF生成に失敗しました: ${e?.message || e}`);
        });
      });
    }
  }

  function startAutoInsertObserver() {
    if (ensureInserted()) return;

    const obs = new MutationObserver(() => {
      if (ensureInserted()) obs.disconnect();
    });
    obs.observe(document.body, { childList: true, subtree: true });

    let tries = 0;
    const timer = setInterval(() => {
      tries++;
      if (ensureInserted() || tries >= 40) {
        clearInterval(timer);
        obs.disconnect();
      }
    }, 250);
  }

  function init() {
    bindButtonsOnce();
    startAutoInsertObserver();

    document.addEventListener("input", () => { if ($(PDF_ROOT_ID)) hydratePdfDom(); });
    document.addEventListener("change", () => { if ($(PDF_ROOT_ID)) hydratePdfDom(); });

    document.addEventListener("laborpdf:updated", () => { if ($(PDF_ROOT_ID)) hydratePdfDom(); });

    // 後から入るデータ保険
    setInterval(() => { if ($(PDF_ROOT_ID)) hydratePdfDom(); }, 1200);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();