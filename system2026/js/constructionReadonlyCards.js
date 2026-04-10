// ./js/constructionReadonlyCard.js
(() => {
  "use strict";

  const CONTAINER_ID = "constructionFieldContainer";

  function getContainer() {
    return document.getElementById(CONTAINER_ID);
  }

  function toNumberSafe(v) {
    const n = Number(String(v ?? "").replace(/,/g, "").trim());
    return Number.isFinite(n) ? n : NaN;
  }

  // 表示フォーマット（数値なら3桁区切り）
  function fmt(v) {
    if (v == null || v === "") return "-";
    const n = toNumberSafe(v);
    if (Number.isNaN(n)) return String(v);
    return Math.round(n).toLocaleString("ja-JP");
  }

  // Excel/Firestoreから来るキー揺れを吸収
  function normalizeConstruction(raw = {}) {
    return {
      // 一般工事(電気・給排水含む)
      interior:               raw.interior ?? raw["②内装"] ?? "",
      airConditioning:        raw.airConditioning ?? raw["④空調"] ?? "",
      partition:              raw.partition ?? raw["⑦間仕切り"] ?? "",
      shutter:                raw.shutter ?? raw["⑨シャッター"] ?? "",

      // 冷凍冷蔵・什器
      refrigeration:          raw.refrigeration ?? raw["③冷設"] ?? "",

      // 建築・備品
      lighting:               raw.lighting ?? raw["⑧照明"] ?? "",
      flooring:               raw.flooring ?? raw["⑩床材"] ?? "",
      rollScreen:             raw.rollScreen ?? raw["⑭ロールスクリーン"] ?? "",

      // 陳列器具什器
      gondola:                raw.gondola ?? raw["⑥ゴンドラ"] ?? "",
      hcFixtures:             raw.hcFixtures ?? raw["⑪H&C什器"] ?? "",
      drinkFixtures:          raw.drinkFixtures ?? raw["⑯ドリンク什器"] ?? "",

      // 看板工事
      signNewDesign:          raw.signNewDesign ?? raw["⑤看板・ニューデザイン"] ?? "",

      // その他備品・設計費用
      design:                 raw.design ?? raw["①設計"] ?? "",
      equipment1Kajun:        raw.equipment1Kajun ?? raw["⑫備品1(河淳)"] ?? "",
      equipment2Taiko:        raw.equipment2Taiko ?? raw["⑬備品2(太幸)"] ?? "",
      photocatalyst:          raw.photocatalyst ?? raw["⑮光触媒"] ?? "",
      tobaccoFixtures:        raw.tobaccoFixtures ?? raw["タバコ什器"] ?? "",
      miscBackroomItems:      raw.miscBackroomItems ?? raw["ロッカー、電子レンジ、ポット、酒ボード、黒イフコ、買い物かご"] ?? "",

      // 標準外工事
      usageChange:            raw.usageChange ?? raw["⑰用途変更"] ?? raw["⑰用途の問題"] ?? "",
      preDemolition:          raw.preDemolition ?? raw["先行解体"] ?? "",
      bWork:                  raw.bWork ?? raw["B工事"] ?? "",
      fireAlarmEtc:           raw.fireAlarmEtc ?? raw["全館自火報等その他標準外工事"] ?? "",
      asbestos:               raw.asbestos ?? raw["アスベスト"] ?? "",

      // システム費用
      registerSystem:         raw.registerSystem ?? raw["レジ"] ?? "",
      otherSystem:            raw.otherSystem ?? raw["その他システム"] ?? ""
    };
  }

  const ROWS = [
    // 一般工事(電気・給排水含む)
    { key: "interior",          category: "一般工事(電気・給排水含む)", label: "②内装", is10y: true },
    { key: "airConditioning",   category: "一般工事(電気・給排水含む)", label: "④空調", is10y: true },
    { key: "partition",         category: "一般工事(電気・給排水含む)", label: "⑦間仕切り", is10y: true },
    { key: "shutter",           category: "一般工事(電気・給排水含む)", label: "⑨シャッター", is10y: true },

    // 冷凍冷蔵・什器
    { key: "refrigeration",     category: "冷凍冷蔵・什器", label: "③冷設", is10y: true },

    // 建築・備品
    { key: "lighting",          category: "建築・備品", label: "⑧照明", is10y: true },
    { key: "flooring",          category: "建築・備品", label: "⑩床材", is10y: true },
    { key: "rollScreen",        category: "建築・備品", label: "⑭ロールスクリーン", is10y: true },

    // 陳列器具什器
    { key: "gondola",           category: "陳列器具什器", label: "⑥ゴンドラ", is10y: true },
    { key: "hcFixtures",        category: "陳列器具什器", label: "⑪H&C什器", is10y: true },
    { key: "drinkFixtures",     category: "陳列器具什器", label: "⑯ドリンク什器", is10y: true },

    // 看板工事
    { key: "signNewDesign",     category: "看板工事", label: "⑤看板・ニューデザイン", is10y: true },

    // その他備品・設計費用
    { key: "design",            category: "その他備品・設計費用", label: "①設計", is10y: true },
    { key: "equipment1Kajun",   category: "その他備品・設計費用", label: "⑫備品1(河淳)", is10y: false },
    { key: "equipment2Taiko",   category: "その他備品・設計費用", label: "⑬備品2(太幸)", is10y: false },
    { key: "photocatalyst",     category: "その他備品・設計費用", label: "⑮光触媒", is10y: true },
    { key: "tobaccoFixtures",   category: "その他備品・設計費用", label: "タバコ什器", is10y: true },
    { key: "miscBackroomItems", category: "その他備品・設計費用", label: "ロッカー、電子レンジ、ポット、酒ボード、黒イフコ、買い物かご", is10y: false },

    // 標準外工事
    { key: "usageChange",       category: "標準外工事", label: "⑰用途変更", is10y: true },
    { key: "preDemolition",     category: "標準外工事", label: "先行解体", is10y: true },
    { key: "bWork",             category: "標準外工事", label: "B工事", is10y: true },
    { key: "fireAlarmEtc",      category: "標準外工事", label: "全館自火報等その他標準外工事", is10y: true },
    { key: "asbestos",          category: "標準外工事", label: "アスベスト", is10y: true },

    // システム費用
    { key: "registerSystem",    category: "システム費用", label: "レジ", is10y: true },
    { key: "otherSystem",       category: "システム費用", label: "その他システム", is10y: true }
  ];

  function createCard(category, label, value, is10y = false, key = "") {
    const card = document.createElement("div");
    card.className = "spot-card";
    if (key) card.dataset.key = key;

    const c = document.createElement("div");
    c.className = "spot-category";
    if (is10y) c.classList.add("is-10y");
    c.textContent = category;

    const l = document.createElement("div");
    l.className = "spot-label";
    l.textContent = label;

    const v = document.createElement("div");
    v.className = "spot-value";
    v.textContent = fmt(value);

    card.append(c, l, v);
    return card;
  }

  function renderConstructionInfo(rawData = {}) {
    const container = getContainer();
    if (!container) return;

    container.classList.add("spot-grid");
    const data = normalizeConstruction(rawData);

    const frag = document.createDocumentFragment();
    for (const r of ROWS) {
      frag.appendChild(createCard(r.category, r.label, data[r.key], !!r.is10y, r.key));
    }
    container.replaceChildren(frag);
  }

  const emptyConstruction = Object.fromEntries(ROWS.map(r => [r.key, "-"]));

  // 公開：外部から明示的にも呼べる
  window.renderConstructionInfo = renderConstructionInfo;

  // currentConstruction setter で自動再描画
  let _construction = window.currentConstruction || null;
  try {
    Object.defineProperty(window, "currentConstruction", {
      configurable: true,
      enumerable: true,
      get() { return _construction; },
      set(v) {
        _construction = v;
        renderConstructionInfo(v || emptyConstruction);
      }
    });
  } catch (_) {}

  renderConstructionInfo(window.currentConstruction || emptyConstruction);
})();
