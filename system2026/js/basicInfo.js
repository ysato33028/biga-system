(() => {
  "use strict";

  const CONTAINER_ID = "spotFieldContainer";

  function getSpotContainer() {
    return document.getElementById(CONTAINER_ID);
  }

  function fmt(v) {
    if (v == null || v === "") return "-";
    return String(v);
  }

  function normalizeSpot(raw = {}) {
    return {
      propertyName:      raw.propertyName ?? raw.spot ?? raw.物件名 ?? "",
      buildingType:      raw.buildingType ?? raw["居抜／新築"] ?? "",
      handoverDate:      raw.handoverDate ?? raw.引渡日 ?? "",
      parkingCount:      raw.parkingCount ?? raw["駐車場(台)"] ?? "",
      devMeetingDate:    raw.devMeetingDate ?? raw.開発建設本部会議日 ?? "",
      storeMeetingDate:  raw.storeMeetingDate ?? raw.店舗開発会議日 ?? "",
      reviewType:        raw.reviewType ?? raw["新規審議／再審議"] ?? "",
      contractType:      raw.contractType ?? raw.契約形態 ?? "",
      contractYears:     raw.contractYears ?? raw.契約年数 ?? "",
      rent:              raw.rent ?? raw.賃料 ?? "",
      contractArea:      raw.contractArea ?? raw.契約面積 ?? "",
      salesArea:         raw.salesArea ?? raw.売場面積 ?? "",
      layout:            raw.layout ?? raw.レイアウト ?? "",
      licenseItem:       raw.licenseItem ?? raw.免許品 ?? "",
      blType:            raw.blType ?? raw.BL ?? "",
      hourlyPattern:     raw.hourlyPattern ?? raw.時給パターン ?? "",
      openDate:          raw.openDate ?? raw.開店日 ?? ""
    };
  }

  const ROWS = [
    { key: "propertyName",      label: "物件名" },
    { key: "buildingType",      label: "居抜／新築" },
    { key: "handoverDate",      label: "引渡日" },
    { key: "parkingCount",      label: "駐車場(台)" },
    { key: "devMeetingDate",    label: "開発建設本部会議日" },
    { key: "storeMeetingDate",  label: "店舗開発会議日" },
    { key: "reviewType",        label: "新規審議／再審議" },
    { key: "contractType",      label: "契約形態" },
    { key: "contractYears",     label: "契約年数" },
    { key: "rent",              label: "賃料" },
    { key: "contractArea",      label: "契約面積" },
    { key: "salesArea",         label: "売場面積" },
    { key: "layout",            label: "レイアウト" },
    { key: "licenseItem",       label: "免許品" },
    { key: "blType",            label: "BL" },
    { key: "hourlyPattern",     label: "時給パターン" },
    { key: "openDate",          label: "開店日" }
  ];

  function createCard(label, value) {
    const card = document.createElement("div");
    card.className = "spot-card";

    const l = document.createElement("div");
    l.className = "spot-label";
    l.textContent = label;

    const v = document.createElement("div");
    v.className = "spot-value";
    v.textContent = fmt(value);

    card.append(l, v);
    return card;
  }

  function renderSpotInfo(rawData = {}) {
    const container = getSpotContainer();
    if (!container) return;

    container.classList.add("spot-grid");
    const data = normalizeSpot(rawData);

    const frag = document.createDocumentFragment();
    for (const r of ROWS) frag.appendChild(createCard(r.label, data[r.key]));

    container.replaceChildren(frag);
  }

  // 初期は必ず "-" カード
  const emptySpot = {
    propertyName: "-", buildingType: "-", handoverDate: "-", parkingCount: "-",
    devMeetingDate: "-", storeMeetingDate: "-", reviewType: "-", locationJudgement: "-",
    contractType: "-", contractYears: "-", rent: "-", contractArea: "-", salesArea: "-",
    layout: "-", licenseItem: "-", blType: "-", hourlyPattern: "-", openDate: "-"
  };

  // 公開（excelSpotImport.js から呼べるように）
  window.renderSpotInfo = renderSpotInfo;

  // currentSpot setterで自動再描画
  let _spot = window.currentSpot || null;
  try {
    Object.defineProperty(window, "currentSpot", {
      configurable: true,
      enumerable: true,
      get() { return _spot; },
      set(v) {
        _spot = v;
        renderSpotInfo(v || emptySpot);
      }
    });
  } catch (_) {}

  renderSpotInfo(window.currentSpot || emptySpot);
})();