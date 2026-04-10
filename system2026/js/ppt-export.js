// ./js/ppt-export.js
(() => {
  "use strict";

  /**
   * 目的:
   * - 既存の4枚の画像貼り付けPPTはそのまま維持
   * - その前に「本日の決議事項：新規審議」のテキスト描画スライドを1枚追加
   * - 6ページ目に1ページ目と同内容の「再掲」スライドを追加
   *
   * 仕様:
   * - PPT: 4:3（10 x 7.5 inches）
   * - 1枚目: テキスト描画スライド（Meiryo UI）
   * - 2〜5枚目: 既存どおり画像化して貼り付け
   * - 6枚目: 1枚目と同じ情報 + 右上に赤枠「再掲」ボックス
   * - waonDistTable は PPT貼り付け時のみ「レジパターン」行を除外
   * - 5枚目のエリア採算比較ページには青い右向き矢印を2つ追加
   *
   * 今回の調整:
   * - daily10yTable はキャプチャ解像度を上げ、余白を削減
   * - 「損益計算・投資効率」スライドは画像貼り付け領域を拡大
   * - CSS側の capture 用 class と連動して、PPT上で文字が見えやすい状態で書き出す
   * - 契約年数は「Excelでインポートして表示された値」か「PL表の契約年数」だけを使う
   */

  // =========================
  // 設定
  // =========================
  const CAPTURE_FONT_SCALE = 1.5;
  const CAPTURE_SCALE_DEFAULT = 2.2;
  const CAPTURE_PADDING_DEFAULT = 12;

  const COLORS = {
    text: "111111",
    muted: "666666",
    white: "FFFFFF",
    greenLine: "0F8F5A",
    headerGreen: "12C9A2",
    valueGreen: "D8EFE6",
    arrowBlue: "5B9BD5",
    arrowLine: "4F81BD",
    aeonMagenta: "C0007A",
    repeatRed: "FF0000",
  };

  const CAPTURE_PRESETS = {
    daily10y: {
      className: "ppt-capture-daily10y",
      padding: 0,
      scale: 3.4,
    },
    noCancel: {
      className: "ppt-capture-noCancel",
      padding: 4,
      scale: 2.8,
    },
  };

  // =========================
  // スライド構成
  // =========================
  const SLIDE_PLAN = [
    {
      kind: "decisionSummary",
      title: "本日の決議事項：新規審議",
    },
    {
      kind: "image",
      title: "損益計算・投資効率",
      titleX: 0.35,
      titleY: 0.28,
      titleFontSize: 28,
      items: [
        {
          id: "daily10yTable",
          x: 0.02,
          y: 0.74,
          w: 9.96,
          h: 6.66,
          capture: {
            preset: "daily10y",
          },
        },
      ],
    },
    {
      kind: "image",
      title: "不解約期間の撤退リスク",
      items: [
        {
          id: "noCancelTable",
          x: 0.3,
          y: 1.2,
          w: 9.4,
          h: 5.9,
          capture: {
            preset: "noCancel",
          },
        },
      ],
    },
    {
      kind: "image",
      title: "エリア採算",
      items: [
        {
          id: "waonDistTable",
          x: 0.9,
          y: 1.2,
          w: 8.2,
          h: 1.8,
          capture: {
            removeRowsByHeaderText: ["レジパターン"],
          },
        },
        { id: "cannibalPlTable", x: 0.7, y: 3.2, w: 8.6, h: 4.0 },
      ],
    },
    {
      kind: "image",
      title: "エリア採算",
      items: [
        { id: "cannibalPlTable1", x: 0.35, y: 1.2, w: 4.3, h: 2.8 },
        { id: "cannibalPlTable3", x: 5.35, y: 1.2, w: 4.3, h: 2.8 },
        { id: "cannibalPlTable5", x: 0.35, y: 4.15, w: 4.3, h: 2.8 },
        { id: "cannibalPlTable10", x: 5.35, y: 4.15, w: 4.3, h: 2.8 },
      ],
      shapes: [
        {
          kind: "rightArrow",
          x: 4.72,
          y: 2.26,
          w: 0.46,
          h: 0.46,
          fill: COLORS.arrowBlue,
          line: COLORS.arrowLine,
        },
        {
          kind: "rightArrow",
          x: 4.72,
          y: 5.21,
          w: 0.46,
          h: 0.46,
          fill: COLORS.arrowBlue,
          line: COLORS.arrowLine,
        },
      ],
    },
    {
      kind: "decisionSummaryRepeat",
      title: "本日の決議事項：新規審議",
    },
  ];

  const TITLE_X = 0.35;
  const TITLE_Y = 0.35;
  const TITLE_FONT_SIZE = 30;

  // =========================
  // 依存ライブラリの動的ロード
  // =========================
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

  async function ensureDepsPpt() {
    if (!window.html2canvas) {
      await loadScriptOnce("https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js");
    }
    if (!window.PptxGenJS) {
      await loadScriptOnce("https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js");
    }
    if (!window.html2canvas) throw new Error("html2canvas が読み込めませんでした");
    if (!window.PptxGenJS) throw new Error("PptxGenJS が読み込めませんでした");
  }

  // =========================
  // 文字列/数値ユーティリティ
  // =========================
  function normalizeText(s) {
    let t = String(s ?? "").trim();
    if (t.normalize) t = t.normalize("NFKC");
    t = t.replace(/\u00A0/g, " ");
    t = t.replace(/\s+/g, " ");
    t = t.replace(/[‐-‒–—―ー−]/g, "-");
    t = t.replace(/[，、]/g, ",");
    t = t.replace(/[（(]/g, "(").replace(/[）)]/g, ")");
    return t.trim();
  }

  function safeFileName(s) {
    return String(s || "")
      .replace(/[\\/:*?"<>|]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || "名称未設定";
  }

  function cleanText(s) {
    return String(s ?? "")
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .replace(/\t/g, " ")
      .replace(/[ ]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function getElementByIdSafe(id) {
    return id ? document.getElementById(id) : null;
  }

  function getElementValue(el) {
    if (!el) return "";
    if (/^(INPUT|TEXTAREA|SELECT)$/i.test(el.tagName)) {
      return cleanText(el.value);
    }
    return cleanText(el.textContent || "");
  }

  function getValueById(id) {
    return getElementValue(getElementByIdSafe(id));
  }

  function getValueBySelector(selector) {
    try {
      const el = document.querySelector(selector);
      return getElementValue(el);
    } catch (_) {
      return "";
    }
  }

  function getSelectedOptionTextById(id) {
    const el = getElementByIdSafe(id);
    if (!el || el.tagName !== "SELECT") return "";
    const opt = el.options?.[el.selectedIndex];
    return cleanText(opt?.text || opt?.value || "");
  }

  function getCheckedRadioValue(name) {
    if (!name) return "";
    try {
      const el = document.querySelector(`input[name="${name}"]:checked`);
      return getElementValue(el);
    } catch (_) {
      return "";
    }
  }

  function getDatasetValue(el, keys = []) {
    if (!el) return "";
    for (const key of keys) {
      if (el.dataset && cleanText(el.dataset[key])) return cleanText(el.dataset[key]);
      const attrName = `data-${String(key).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
      const attrVal = el.getAttribute?.(attrName);
      if (cleanText(attrVal)) return cleanText(attrVal);
    }
    return "";
  }

  function getDatasetValueBySelector(selector, keys = []) {
    try {
      const el = document.querySelector(selector);
      return getDatasetValue(el, keys);
    } catch (_) {
      return "";
    }
  }

  function firstNonEmpty(...vals) {
    for (const v of vals) {
      const t = cleanText(v);
      if (t) return t;
    }
    return "";
  }

  function formatDateYYYYMMDD(d) {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  function formatNumber(num) {
    if (!Number.isFinite(num)) return "";
    return num.toLocaleString("ja-JP");
  }

  function parseNumberLoose(value) {
    if (value == null) return NaN;
    const s = String(value).replace(/,/g, "").replace(/[^\d.\-]/g, "");
    if (!s) return NaN;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  function toYenFromKText(value) {
    const n = parseNumberLoose(value);
    if (!Number.isFinite(n)) return "";
    return `${formatNumber(Math.round(n * 1000))}円`;
  }

  function toMonthLabel(value, emptyLabel = "無し") {
    const raw = cleanText(value);
    if (!raw) return emptyLabel;

    if (/[かヶ月月]/.test(raw)) {
      const n = parseNumberLoose(raw);
      if (Number.isFinite(n)) {
        if (n <= 0) return emptyLabel;
        return `${Math.round(n)}か月`;
      }
      return raw;
    }

    const n = parseNumberLoose(raw);
    if (!Number.isFinite(n) || n <= 0) return emptyLabel;
    return `${Math.round(n)}か月`;
  }

  function toBrokerLabel(value) {
    const v = cleanText(value);
    return v ? `仲介業者：${v}` : "仲介業者：";
  }

  function toIncentivePayeeLabel(value) {
    const v = cleanText(value);
    return v ? `インセンティブ支払先：${v}` : "インセンティブ支払先：";
  }

  function toYearNoCancelLabel(value) {
    const n = parseNumberLoose(value);
    if (!Number.isFinite(n) || n <= 0) return "";
    return `${Math.round(n)}年不解約`;
  }

  function toParkingLabel(value) {
    const n = parseNumberLoose(value);
    if (!Number.isFinite(n) || n <= 0) return "";
    return `駐車場台数${Math.round(n)}台`;
  }

  function toKyenLabel(value) {
    const raw = cleanText(value);
    if (!raw) return "－";
    if (/千円|円/.test(raw)) return raw.replace(/\s+/g, "");
    const n = parseNumberLoose(raw);
    if (!Number.isFinite(n)) return raw;
    return `${formatNumber(Math.round(n))}千円`;
  }

  function toMonthLabelFlexible(value, emptyLabel = "－") {
    const raw = cleanText(value);
    if (!raw) return emptyLabel;
    if (/[かヶ月月]/.test(raw)) return raw.replace(/\s+/g, "");
    const n = parseNumberLoose(raw);
    if (!Number.isFinite(n)) return raw;
    return `${Math.round(n)}か月`;
  }

  function mapContractType(value) {
    const raw = cleanText(value);
    if (!raw) return "－";

    if (raw === "普通") return "普通借";
    if (raw === "定借") return "定地借家";
    if (raw === "借地") return "借地";

    if (raw.includes("普通")) return "普通借";
    if (raw.includes("定借") || raw.includes("定期借家") || raw.includes("定地借家")) return "定地借家";
    if (raw.includes("借地")) return "借地";

    return raw;
  }

  function formatOpenMonthShort(value) {
    const raw = cleanText(value);
    if (!raw) return "－";

    const m = raw.match(/(\d{4})\D+(\d{1,2})\D*$/);
    if (m) {
      const yy = m[1].slice(-2);
      const mm = Number(m[2]);
      return `${yy}年${mm}月`;
    }

    const m2 = raw.match(/(\d{2})\D+(\d{1,2})\D*$/);
    if (m2) {
      return `${m2[1]}年${Number(m2[2])}月`;
    }

    return raw;
  }

  function formatDeliveryStatus(value) {
    const raw = cleanText(value);
    if (!raw) return "";
    if (raw === "スケルトン（事前解体無し）") return "スケルトン";
    return raw;
  }

  function calcRentPerTsuboText(rentKText, tsuboText) {
    const rentK = parseNumberLoose(rentKText);
    const tsubo = parseNumberLoose(tsuboText);
    if (!Number.isFinite(rentK) || !Number.isFinite(tsubo) || tsubo <= 0) return "";
    const yen = Math.round((rentK * 1000) / tsubo);
    return `（坪${formatNumber(yen)}円）`;
  }

  function normalizeInlineText(s) {
    return normalizeText(cleanText(s));
  }

  function normalizeLabelText(s) {
    return normalizeInlineText(s)
      .replace(/[：:]/g, "")
      .replace(/\s+/g, "");
  }

  function normalizeContractYearsText(value) {
    const raw = cleanText(value);
    const n = parseNumberLoose(raw);
    if (!Number.isFinite(n) || n <= 0) return "";
    return `${Math.round(n)}年`;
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

      const value = getElementValue(valueEl);
      if (value) return value;
    }

    return "";
  }

  function getSalesCalcExcelImportedContractYearsRaw() {
    try {
      const api = window.salesCalc;
      if (!api) return "";

      if (typeof api.getExcelImportedContractYears === "function") {
        const n = api.getExcelImportedContractYears();
        if (Number.isFinite(n) && n > 0) return `${Math.round(n)}年`;
      }

      if (typeof api.getHeaderDisplayContractYears === "function") {
        const n = api.getHeaderDisplayContractYears();
        if (Number.isFinite(n) && n > 0) return `${Math.round(n)}年`;
      }
    } catch (_) {
      // noop
    }
    return "";
  }

  function getPlHeaderContractYearsRaw() {
    const raw = firstNonEmpty(
      getValueById("plHdrYearsToCalc"),
      getValueBySelector("#plHdrYearsToCalc"),
      getValueBySelector('[id="plHdrYearsToCalc"]')
    );
    return normalizeContractYearsText(raw);
  }

  function findValueNearLabels(labels = []) {
    const normalizedLabels = labels.map((v) => normalizeInlineText(v)).filter(Boolean);
    if (!normalizedLabels.length) return "";

    const candidates = Array.from(
      document.querySelectorAll(
        "label, th, dt, .pdf-card-label, .pdf-th, .pdf-rev-thl, .pdf-rev-thr, .label, .field-label, .card-label, .pdf-card-title, span, div, p"
      )
    );

    const isLabelMatch = (text) => {
      const t = normalizeInlineText(text);
      return normalizedLabels.some((label) => t === label || t.includes(label));
    };

    for (const el of candidates) {
      const labelText = getElementValue(el);
      if (!isLabelMatch(labelText)) continue;

      if (el.tagName === "LABEL" && el.htmlFor) {
        const target = getElementByIdSafe(el.htmlFor);
        const targetVal = getElementValue(target);
        if (targetVal && normalizeInlineText(targetVal) !== normalizeInlineText(labelText)) {
          return targetVal;
        }
      }

      let sib = el.nextElementSibling;
      while (sib) {
        const v = getElementValue(sib);
        if (v && normalizeInlineText(v) !== normalizeInlineText(labelText)) return v;
        sib = sib.nextElementSibling;
      }

      const row = el.closest("tr");
      if (row) {
        const cells = Array.from(row.children);
        const idx = cells.indexOf(el.closest("th,td") || el);
        if (idx >= 0) {
          for (let i = idx + 1; i < cells.length; i += 1) {
            const v = getElementValue(cells[i]);
            if (v) return v;
          }
        } else {
          const rowText = Array.from(row.querySelectorAll("td, th"))
            .map((node) => getElementValue(node))
            .filter(Boolean);
          if (rowText.length >= 2) return rowText.slice(1).join(" ");
        }
      }

      const parent = el.parentElement;
      if (parent) {
        const children = Array.from(parent.children);
        for (const child of children) {
          if (child === el) continue;
          const v = getElementValue(child);
          if (v && normalizeInlineText(v) !== normalizeInlineText(labelText)) {
            return v;
          }
        }
      }
    }

    return "";
  }

  function findValueFromRowLikeByKey(key, labels = []) {
    const safeKey = String(key || "").replace(/"/g, '\\"');
    const selectors = [
      `[data-key="${safeKey}"] [data-role="value"]`,
      `[data-key="${safeKey}"] .spot-value`,
      `[data-key="${safeKey}"] .value`,
      `[data-key="${safeKey}"] .pdf-card-value`,
      `[data-key="${safeKey}"] td:last-child`,
      `[data-key="${safeKey}"] dd`,
      `[data-card-key="${safeKey}"] .spot-value`,
      `[data-card-key="${safeKey}"] .value`,
      `[data-card-key="${safeKey}"] .pdf-card-value`,
      `[data-card-key="${safeKey}"]`,
    ];

    for (const selector of selectors) {
      const v = getValueBySelector(selector);
      if (v) return v;
    }

    const dataVal = firstNonEmpty(
      getDatasetValueBySelector(`[data-key="${safeKey}"]`, ["value", "text", "label", safeKey]),
      getDatasetValueBySelector(`[data-card-key="${safeKey}"]`, ["value", "text", "label", safeKey])
    );
    if (dataVal) return dataVal;

    if (labels.length) {
      return findValueNearLabels(labels);
    }

    return "";
  }

  function getContractTypeRaw() {
    return cleanText(
      getValueById("pdf_contract_kind") ||
      getValueById("disp_contract_type") ||
      getValueById("contractType") ||
      findValueFromRowLikeByKey("contractType", ["契約形態"]) ||
      findValueNearLabels(["契約形態"]) ||
      ""
    );
  }

  function getContractYearsRaw() {
    return firstNonEmpty(
      normalizeContractYearsText(getSalesCalcExcelImportedContractYearsRaw()),
      normalizeContractYearsText(getSpotCardValueByLabel("契約年数")),
      normalizeContractYearsText(getPlHeaderContractYearsRaw())
    );
  }

  function getNameForFile() {
    const spotValues = Array.from(document.querySelectorAll(".spot-value"))
      .map((el) => normalizeText(getElementValue(el)))
      .filter(Boolean);

    if (spotValues.length) {
      spotValues.sort((a, b) => b.length - a.length);
      return spotValues[0];
    }

    const propertyName = getValueById("pdf_propertyName");
    if (propertyName) return propertyName;

    const bodyText = normalizeText(document.body?.innerText || "");
    const m = bodyText.match(/選択中[:：]\s*([^\n\r]+)/);
    if (m && m[1]) return normalizeText(m[1]);

    return "名称未設定";
  }

  // =========================
  // 1枚目用データ組み立て
  // =========================
  function buildDecisionSummaryData() {
    const storeName = firstNonEmpty(getValueById("pdf_propertyName"), getNameForFile(), "－");

    const rentK = getValueById("pdf_pl_rent_y3");
    const rentYen = toYenFromKText(rentK);
    const tsubo = getValueById("pdf_contract_tsubo");
    const rentPerTsubo = calcRentPerTsuboText(rentK, tsubo);
    const rentManagement = firstNonEmpty(
      rentYen && rentPerTsubo ? `${rentYen}\n${rentPerTsubo}` : "",
      rentYen,
      "－"
    );

    const deposit = firstNonEmpty(toYenFromKText(getValueById("pdf_inv_deposit")), "－");
    const keyMoney = toMonthLabel(getValueById("init-keymoney-months"), "無し");
    const brokerageFee = toMonthLabel(getValueById("init-brokerage-months"), "無し");
    const consultingFee = toMonthLabel(getValueById("init-consult-months"), "無し");

    const contractTypeRaw = getContractTypeRaw();
    const contractType = mapContractType(contractTypeRaw);

    const contractYearsRaw = getContractYearsRaw();
    const contractPeriod = cleanText(contractYearsRaw) || "－";

    const contractParts = [];
    if (contractType && contractType !== "－") contractParts.push(contractType);
    if (contractPeriod && contractPeriod !== "－") contractParts.push(contractPeriod);
    const contractTypePeriod = contractParts.length ? contractParts.join("\n") : "－";

    const cancellationNotice = toMonthLabelFlexible(getValueById("pdf_early_cancel"), "－");
    const renewalFee = toMonthLabel(getValueById("renewal-fee-count"), "無し");

    const deliveryStatus = formatDeliveryStatus(getValueById("deliveryStatusDisplay"));
    const handoverCondition = cleanText(getValueById("handover-condition"));
    const noCancelYears = toYearNoCancelLabel(getValueById("pdf_no_cancel_years"));
    const parkingText = toParkingLabel(getValueById("pdf_parking_count"));
    const brokerText = toBrokerLabel(getValueById("pdf_broker"));
    const incentivePayeeText = toIncentivePayeeLabel(getValueById("pdf_incentive_payee"));

    const otherConditionLines = [];
    if (deliveryStatus || handoverCondition) {
      const a = deliveryStatus ? `引渡し状態：${deliveryStatus}` : "";
      const b = handoverCondition ? `明渡し状態：${handoverCondition}` : "";
      otherConditionLines.push([a, b].filter(Boolean).join(" "));
    }

    if (brokerText) otherConditionLines.push(brokerText);
    if (incentivePayeeText) otherConditionLines.push(incentivePayeeText);
    if (noCancelYears) otherConditionLines.push(noCancelYears);
    if (parkingText) otherConditionLines.push(parkingText);

    const otherConditions = otherConditionLines.length
      ? otherConditionLines.map((line) => `・${line}`).join("\n")
      : "－";

    const salesForecast = toKyenLabel(getValueById("pdf_sales_forecast_new"));
    const investmentTotal = firstNonEmpty(
      cleanText(getValueById("investmentTotalK_total")).replace(/\s+/g, ""),
      "－"
    );
    const paybackPeriod = toMonthLabelFlexible(getValueById("pdf_invest_payback"), "－");
    const openingSchedule = formatOpenMonthShort(getValueById("pdf_open_month"));

    return {
      storeName,
      rentManagement,
      deposit,
      keyMoney,
      brokerageFee,
      consultingFee,
      contractTypePeriod,
      cancellationNotice,
      renewalFee,
      otherConditions,
      salesForecast,
      investmentTotal,
      paybackPeriod,
      openingSchedule,
      note: "※3年目日販とは、開店後25か月目〜36か月目となります。",
    };
  }

  // =========================
  // キャプチャ用クローン加工
  // =========================
  function removeRowsByHeaderTextFromTable(tableEl, headerTexts = []) {
    if (!tableEl || tableEl.tagName !== "TABLE") return;
    if (!Array.isArray(headerTexts) || !headerTexts.length) return;

    const normalizedTargets = headerTexts.map((t) => normalizeText(t));
    const rows = Array.from(tableEl.querySelectorAll("tr"));

    rows.forEach((tr) => {
      const th = tr.querySelector("th");
      if (!th) return;

      const thText = normalizeText(th.textContent);
      if (normalizedTargets.includes(thText)) {
        tr.remove();
      }
    });
  }

  function resolveCaptureOptions(options = {}) {
    const preset = options.preset && CAPTURE_PRESETS[options.preset]
      ? CAPTURE_PRESETS[options.preset]
      : null;
    return {
      ...(preset || {}),
      ...options,
    };
  }

  function applyCaptureTransforms(clone, options = {}) {
    if (!clone) return;

    const resolved = resolveCaptureOptions(options);

    if (clone.tagName === "TABLE") {
      if (Array.isArray(resolved.removeRowsByHeaderText) && resolved.removeRowsByHeaderText.length) {
        removeRowsByHeaderTextFromTable(clone, resolved.removeRowsByHeaderText);
      }

      clone.style.width = "max-content";
      clone.style.maxWidth = "none";
      clone.style.borderCollapse = "collapse";
    }

    if (resolved.className) {
      clone.classList.add(resolved.className);
    }

    clone.style.fontSize = `${(resolved.fontScale ?? CAPTURE_FONT_SCALE) * 100}%`;

    clone.querySelectorAll("*").forEach((node) => {
      if (node && node.style) {
        if (node.style.position === "sticky") node.style.position = "static";
      }
    });
  }

  function cloneForCapture(el, options = {}) {
    const resolved = resolveCaptureOptions(options);
    const clone = el.cloneNode(true);
    applyCaptureTransforms(clone, resolved);

    const wrap = document.createElement("div");
    wrap.style.position = "fixed";
    wrap.style.left = "-100000px";
    wrap.style.top = "0";
    wrap.style.background = "#ffffff";
    wrap.style.padding = `${resolved.padding ?? CAPTURE_PADDING_DEFAULT}px`;
    wrap.style.zIndex = "999999";
    wrap.appendChild(clone);
    document.body.appendChild(wrap);

    return { wrap, node: clone, resolved };
  }

  async function captureElementToDataUrl(el, options = {}) {
    const { wrap, node, resolved } = cloneForCapture(el, options);
    try {
      const canvas = await window.html2canvas(node, {
        backgroundColor: "#ffffff",
        scale: resolved.scale ?? CAPTURE_SCALE_DEFAULT,
        useCORS: true,
        logging: false,
      });
      return canvas.toDataURL("image/png");
    } finally {
      wrap.remove();
    }
  }

  // =========================
  // 必要IDチェック
  // =========================
  function getRequiredIds() {
    return Array.from(
      new Set(
        SLIDE_PLAN
          .filter((s) => s.kind === "image")
          .flatMap((s) => (s.items || []).map((it) => it.id))
      )
    );
  }

  function ensureTablesExist() {
    const requiredIds = getRequiredIds();
    const missing = requiredIds.filter((id) => !document.getElementById(id));
    if (missing.length) {
      alert(`出力対象テーブルが見つかりません:\n${missing.join(", ")}`);
      return { ok: false, missing };
    }
    return { ok: true, requiredIds };
  }

  // =========================
  // 図形関連
  // =========================
  function getShapeType(kind) {
    const shapeType = window.PptxGenJS?.ShapeType;
    if (shapeType && shapeType[kind]) return shapeType[kind];
    return kind;
  }

  function addSlideShapes(slide, shapes) {
    if (!Array.isArray(shapes) || !shapes.length) return;

    shapes.forEach((shape) => {
      slide.addShape(getShapeType(shape.kind), {
        x: shape.x,
        y: shape.y,
        w: shape.w,
        h: shape.h,
        fill: {
          color: shape.fill || COLORS.arrowBlue,
          transparency: 0,
        },
        line: {
          color: shape.line || shape.fill || COLORS.arrowBlue,
          width: 1,
        },
      });
    });
  }

  // =========================
  // テキスト描画ヘルパー
  // =========================
  function addTextBox(slide, text, x, y, w, h, opts = {}) {
    if (opts.fillColor || opts.lineColor) {
      slide.addShape(getShapeType("rect"), {
        x,
        y,
        w,
        h,
        fill: opts.fillColor ? { color: opts.fillColor } : { transparency: 100 },
        line: opts.lineColor
          ? { color: opts.lineColor, width: opts.lineWidth ?? 0.8 }
          : { color: "FFFFFF", transparency: 100, width: 0.1 },
      });
    }

    slide.addText(String(text ?? ""), {
      x,
      y,
      w,
      h,
      fontFace: "Meiryo UI",
      fontSize: opts.fontSize ?? 14,
      bold: !!opts.bold,
      color: opts.color || COLORS.text,
      underline: opts.underline ? { style: "sng" } : undefined,
      align: opts.align || "left",
      valign: opts.valign || "mid",
      margin: opts.margin ?? 0.04,
      fit: opts.fit || "shrink",
      breakLine: false,
      paraSpaceAfterPt: 0,
      lineSpacingMultiple: opts.lineSpacingMultiple || 1.0,
    });
  }

  function addRepeatBadge(slide) {
    addTextBox(slide, "再掲", 6.7, 0.12, 1.6, 0.65, {
      fontSize: 32,
      bold: false,
      align: "center",
      valign: "mid",
      margin: 0,
      lineColor: COLORS.repeatRed,
      lineWidth: 3,
    });
  }

  function renderDecisionSummarySlide(slide, data, options = {}) {
    slide.background = { color: "FFFFFF" };

    addTextBox(slide, "本日の決議事項：新規審議", 0.1, 0.10, 9.5, 0.65, {
      fontSize: 36,
      margin: 0,
    });

    if (options.showRepeatBadge) {
      addRepeatBadge(slide);
    }

    addTextBox(slide, "1.店名", 0.1, 0.96, 1.20, 0.30, {
      fontSize: 20,
      margin: 0,
      underline: true,
    });
    addTextBox(slide, data.storeName, 0.1, 1.30, 7.80, 0.30, {
      fontSize: 20,
      margin: 0,
    });

    addTextBox(slide, "2.店舗賃貸借契約の内容", 0.1, 1.70, 3.60, 0.30, {
      fontSize: 20,
      margin: 0,
      underline: true,
    });

    const contractX = 0.1;
    const contractY = 2.0;
    const contractHeaderH = 0.6;
    const contractValueH = 0.6;
    const contractCols = [
      { w: 1.8, head: "賃料・管理費\n(税別)", val: data.rentManagement, vSize: 16 },
      { w: 2, head: "敷金", val: data.deposit, vSize: 16 },
      { w: 0.75, head: "礼金", val: data.keyMoney, vSize: 16 },
      { w: 0.85, head: "仲介料", val: data.brokerageFee, vSize: 16 },
      { w: 0.9, head: "コンサル費用", val: data.consultingFee, vSize: 16 },
      { w: 1.2, head: "契約形態\n期間", val: data.contractTypePeriod, vSize: 16 },
      { w: 1, head: "解約\n予告", val: data.cancellationNotice, vSize: 16 },
      { w: 0.85, head: "更新料", val: data.renewalFee, vSize: 16 },
    ];

    let cx = contractX;
    contractCols.forEach((col) => {
      addTextBox(slide, col.head, cx, contractY, col.w, contractHeaderH, {
        fillColor: COLORS.headerGreen,
        lineColor: COLORS.white,
        lineWidth: 0.8,
        fontSize: 16,
        bold: true,
        align: "center",
        valign: "mid",
        margin: 0.03,
      });

      addTextBox(slide, col.val, cx, contractY + contractHeaderH, col.w, contractValueH, {
        fillColor: COLORS.valueGreen,
        lineColor: COLORS.white,
        lineWidth: 0.8,
        fontSize: col.vSize,
        align: "center",
        valign: "mid",
        margin: 0.03,
      });

      cx += col.w;
    });

    addTextBox(slide, "【その他契約条件、別途費用、特約等】", 0.1, 3.3, 4.5, 0.4, {
      fontSize: 20,
      margin: 0,
    });

    addTextBox(slide, data.otherConditions, 0.1, 3.75, 7.8, 2.0, {
      fontSize: 20,
      valign: "top",
      margin: 0,
      fit: "shrink",
      lineSpacingMultiple: 1.02,
    });

    addTextBox(slide, "3.経営計画", 0.1, 5.5, 1.5, 0.3, {
      fontSize: 20,
      margin: 0,
      underline: true,
    });

    const planX = 0.1;
    const planY = 5.8;
    const planHeaderH = 0.6;
    const planValueH = 0.45;
    const planCols = [
      { w: 1.8, head: "売上予測\n(3年目日販)", val: data.salesForecast },
      { w: 2, head: "投資総額", val: data.investmentTotal },
      { w: 1.8, head: "投資回収期間", val: data.paybackPeriod },
      { w: 1.8, head: "開店予定", val: data.openingSchedule },
    ];

    let px = planX;
    planCols.forEach((col) => {
      addTextBox(slide, col.head, px, planY, col.w, planHeaderH, {
        fillColor: COLORS.headerGreen,
        lineColor: COLORS.white,
        lineWidth: 0.8,
        fontSize: 16,
        bold: true,
        align: "center",
        valign: "mid",
        margin: 0.03,
      });

      addTextBox(slide, col.val, px, planY + planHeaderH, col.w, planValueH, {
        fillColor: COLORS.valueGreen,
        lineColor: COLORS.white,
        lineWidth: 0.8,
        fontSize: 16,
        align: "center",
        valign: "mid",
        margin: 0.03,
      });

      px += col.w;
    });

    addTextBox(slide, data.note, 0.1, 6.85, 7.40, 0.40, {
      fontSize: 18,
      margin: 0,
    });
  }

  // =========================
  // PPT生成
  // =========================
  async function exportPpt() {
    await ensureDepsPpt();

    const check = ensureTablesExist();
    if (!check.ok) return;

    const pptx = new window.PptxGenJS();
    pptx.defineLayout({ name: "LAYOUT_4x3", width: 10, height: 7.5 });
    pptx.layout = "LAYOUT_4x3";

    const imgCache = new Map();
    for (const slideDef of SLIDE_PLAN) {
      if (slideDef.kind !== "image") continue;

      for (const item of slideDef.items || []) {
        if (imgCache.has(item.id)) continue;

        const el = document.getElementById(item.id);
        const img = await captureElementToDataUrl(el, item.capture || {});
        imgCache.set(item.id, img);
      }
    }

    const decisionData = buildDecisionSummaryData();

    for (const slideDef of SLIDE_PLAN) {
      const slide = pptx.addSlide();

      if (slideDef.kind === "decisionSummary") {
        renderDecisionSummarySlide(slide, decisionData, { showRepeatBadge: false });
        continue;
      }

      if (slideDef.kind === "decisionSummaryRepeat") {
        renderDecisionSummarySlide(slide, decisionData, { showRepeatBadge: true });
        continue;
      }

      slide.addText(slideDef.title, {
        x: slideDef.titleX ?? TITLE_X,
        y: slideDef.titleY ?? TITLE_Y,
        fontSize: slideDef.titleFontSize ?? TITLE_FONT_SIZE,
        fontFace: "Meiryo UI",
        bold: true,
        color: COLORS.text,
        margin: 0,
      });

      for (const it of slideDef.items || []) {
        slide.addImage({
          data: imgCache.get(it.id),
          x: it.x,
          y: it.y,
          w: it.w,
          h: it.h,
        });
      }

      addSlideShapes(slide, slideDef.shapes);
    }

    const today = new Date();
    const formattedDate = formatDateYYYYMMDD(today);
    const name = safeFileName(getNameForFile());
    const fileName = `店舗開発会議提案資料【${name}】_${formattedDate}.pptx`;

    await pptx.writeFile({ fileName });
  }

  // =========================
  // HTMLボタンにバインド
  // =========================
  function bindButtonsOnce() {
    const pptBtn = document.getElementById("btnExportPpt");

    if (pptBtn && pptBtn.dataset.bound !== "1") {
      pptBtn.dataset.bound = "1";
      pptBtn.addEventListener("click", () => {
        exportPpt().catch((e) => {
          console.error("[ppt-export] PPT error:", e);
          alert(`PPT生成に失敗しました: ${e?.message || e}`);
        });
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindButtonsOnce);
  } else {
    bindButtonsOnce();
  }
})();