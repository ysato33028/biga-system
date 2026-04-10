// ./js/excelSpotImport.js
import { saveSpotFromNormalized } from "./spotSave.js";
import { loadLatestFormToUI, loadLatestFormSaveToUI } from "./formSave.js";
import {
  setCurrentSpotId,
  renderSpotType,
  renderParkingStatus,
  renderFreezerSheetsByFormDocId,
  renderHandoverConditionByFormDocId,
  renderFreezerAmountFromConstruction,
  renderHandoverAmountFromConstruction,
  renderDeliveryAmountFromConstruction,
  initDeliveryStatusSelect,
  initAsbestosStatusSelect,
  renderAsbestosAmountFromConstruction,
  initUsageIssueSelect,
  renderUsageIssueAmountFromConstruction,
  initSiteConditionSelect,
  renderSiteConditionAmountFromConstruction,
  initEntranceSashSelect,
  renderEntranceSashAmountFromConstruction,
  initSashDemolitionSelect,
  renderSashDemolitionAmountFromConstruction,
  initFloorDropSelect,
  renderFloorDropAmountFromConstruction,
  initWaterproofSelect,
  renderWaterproofAmountFromConstruction,
  initCeilingSelect,
  renderCeilingAmountFromConstruction,
  initWallSelect,
  renderWallAmountFromConstruction,
  initPartitionSelect,
  renderPartitionAmountFromConstruction,
  initInuHashiriSelect,
  renderInuHashiriAmountFromConstruction,
  initOutdoorUnitPlacePlasterSelect,
  renderOutdoorUnitPlacePlasterAmountFromConstruction,
  initBreakRoomSelect,
  renderBreakRoomAmountFromConstruction,
  initGondolaSelect,
  renderGondolaAmountFromConstruction,
  initNousanSelect,
  renderNousanAmountFromConstruction,
  initChikusanSelect,
  renderChikusanAmountFromConstruction,
  initDelicaSelect,
  renderDelicaAmountFromConstruction,
  initWalkinSelect,
  renderWalkinAmountFromConstruction,
  initMachineRoomSelect,
  renderMachineRoomAmountFromConstruction,
  initOutdoorUnitPlaceSelect,
  renderOutdoorUnitPlaceAmountFromConstruction,
  initAirconShapeSelect,
  renderAirconShapeAmountFromConstruction,
  initSignEntranceCountSelect,
  renderSignEntranceCountAmountFromConstruction,
  initTentSelect,
  renderTentAmountFromConstruction,
  initSignBaseSelect,
  renderSignBaseAmountFromConstruction,
  initAeonChannelSelect,
  renderAeonChannelAmountFromConstruction,
  initGraphicSelect,
  renderGraphicAmountFromConstruction
} from "./initialCost.js";

(() => {
  "use strict";

  // ===== 入力D列（画面側）対応 =====
  const ID_MAP = {
    D8: "typeAmountDisplay",
    D9: "deliveryAmountDisplay",
    D17: "parkingAmountDisplay",
    D19: "siteConditionAmountDisplay",
    D20: "entranceSashAmountDisplay",
    D21: "sashDemolitionAmountDisplay",
    D22: "floorDropAmountDisplay",
    D23: "waterproofAmountDisplay",
    D24: "ceilingAmountDisplay",
    D25: "wallAmountDisplay",
    D26: "partitionAmountDisplay",
    D27: "inuHashiriAmountDisplay",
    D28: "outdoorUnitPlacePlasterAmountDisplay",
    D29: "breakRoomAmountDisplay"
  };

  const FILE_ID = "excelFile";
  const STATUS_ID = "excelImportStatus";

  const FIELDS = [
    { label: "物件名", excel: "スポット名称", outId: "disp_spot_name" },
    { label: "居抜／新築", excel: "【居抜/新築】", outId: "disp_inout" },
    { label: "引渡日", excel: "【引渡(yyyy/MM)】", outId: "disp_handover", bindHidden: "handover-date", type: "ymd" },
    { label: "駐車場(台)", excel: "【駐車場(台)】", outId: "disp_parking" },
    { label: "開発建設本部会議日", excel: "■開発建設本部会議日yyyy/MM/dd", outId: "disp_hq_meeting", type: "ymd" },
    { label: "店舗開発会議日", excel: "◎店舗開発会議日(yyyy/MM/dd)", outId: "disp_dev_meeting", bindHidden: "dev-meeting-date", type: "ymd" },
    { label: "新規審議／再審議", excel: "◎新規審議/再審議", outId: "disp_review" },
    { label: "契約形態", excel: "◎契約形態（普通/定借/借地）", outId: "disp_contract_type" },
    { label: "契約年数", excel: "◎契約年数（年）", outId: "disp_years", bindHidden: "yearsToCalc", type: "int" },
    { label: "賃料", excel: "◎賃料（円）", outId: "disp_rent_k", bindHidden: "rent-yen", type: "rent_to_k" },

    { label: "契約面積", excel: "◎契約面積（坪）", outId: "disp_contract_tsubo" },
    { label: "売場面積", excel: "◎売場面積（坪）", outId: "disp_salesfloor_tsubo" },
    { label: "レイアウト", excel: "◎レイアウト", outId: "disp_layout" },
    { label: "免許品", excel: "◎免許品", outId: "disp_license" },
    { label: "BL", excel: "◎BL（一棟所有/区分所有）/フリスタ", outId: "disp_bl" },

    { label: "時給パターン", excel: "◎時給パターン（ABCGG’ I’）", outId: "disp_wage", bindHidden: "wage-pattern", type: "select" },
    { label: "開店日", excel: "◎開店日(yyyy/MM/dd)", outId: "disp_opening", bindHidden: "plannedOpeningDate", type: "ymd" }
  ];

  const ALIASES = {
    "◎店舗開発会議日(yyyy/MM/dd)": ["◎店舗開発会議日(yyyy/MM/dd)", "◎店舗開発会議日yyyy/MM/dd"],
    "【引渡(yyyy/MM)】": ["【引渡(yyyy/MM)】", "【引渡日(yyyy/MM/dd)】", "【引渡日(yyyy/MM)】", "【引渡(yyyy/MM/dd)】"],
    "◎賃料（円）": ["◎賃料（円）", "◎賃料", "◎賃料（千円/月）"],
    "◎開店日(yyyy/MM/dd)": ["◎開店日(yyyy/MM/dd)", "◎開店日", "開店日"],
    "◎時給パターン（ABCGG’ I’）": ["◎時給パターン（ABCGG’ I’）", "◎時給パターン"]
  };

  const byId = (id) => document.getElementById(id);

  function resetSaveButtonsUI() {
    const candidates = [
      byId("saveBtn"),
      byId("save-button"),
      byId("formSaveBtn"),
      byId("form-save-btn"),
      byId("entrySaveBtn"),
      byId("btnSave"),
      document.querySelector('[data-act="save"]'),
      document.querySelector('button[type="submit"]')
    ].filter(Boolean);

    candidates.forEach((btn) => {
      try {
        btn.disabled = false;

        const txt = String(btn.textContent || "").trim();
        if (txt === "保存中..." || txt === "保存中") {
          btn.textContent = btn.dataset.defaultLabel || "保存";
        }

        btn.classList?.remove?.("is-loading", "loading", "disabled");
        btn.removeAttribute?.("aria-busy");
        btn.removeAttribute?.("data-loading");
      } catch (e) {
        console.warn("[excelSpotImport] resetSaveButtonsUI failed:", e);
      }
    });
  }

  function setStatus(msg) {
    const el = byId(STATUS_ID);
    if (el) el.textContent = msg;
    console.log("[excelSpotImport]", msg);
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function waitForElement(id, timeoutMs = 4000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = byId(id);
      if (el) return el;
      await sleep(50);
    }
    return null;
  }

  function ensureHiddenInput(id) {
    if (!id) return null;
    let el = byId(id);
    if (el) return el;
    el = document.createElement("input");
    el.type = "hidden";
    el.id = id;
    document.body.appendChild(el);
    return el;
  }

  function setHiddenValue(id, value) {
    const el = ensureHiddenInput(id);
    if (!el) return;
    const v = value == null ? "" : String(value);
    el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function setElementValueIfExists(id, value) {
    const el = byId(id);
    if (!el) return false;
    if ("value" in el) {
      el.value = value == null ? "" : String(value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    el.textContent = value == null ? "" : String(value);
    return true;
  }

  function getElementRawValue(el) {
    if (!el) return "";
    if ("value" in el) {
      const v = String(el.value ?? "").trim();
      if (v) return v;
    }
    return String(el.textContent ?? "").trim();
  }

  function normalizeDecimalText(raw) {
    let s = String(raw ?? "").trim();
    if (!s) return "";

    s = s.replace(/[０-９．－，]/g, (ch) => {
      const map = {
        "０": "0", "１": "1", "２": "2", "３": "3", "４": "4",
        "５": "5", "６": "6", "７": "7", "８": "8", "９": "9",
        "．": ".", "－": "-", "，": ","
      };
      return map[ch] ?? ch;
    });

    s = s.replace(/[^\d\-\.,]/g, "");
    s = s.replace(/,/g, "");
    s = s.replace(/(?!^)-/g, "");

    const firstDot = s.indexOf(".");
    if (firstDot >= 0) {
      s = s.slice(0, firstDot + 1) + s.slice(firstDot + 1).replace(/\./g, "");
    }

    if (s === "-" || s === "." || s === "-.") return "";
    return s;
  }

  function decimalTextToScaledInt(decimalText, scale = 3) {
    const s = normalizeDecimalText(decimalText);
    if (!s) return 0;

    const neg = s.startsWith("-");
    const body = neg ? s.slice(1) : s;
    const [intPartRaw, fracRaw = ""] = body.split(".");
    const intPart = intPartRaw || "0";
    const frac = (fracRaw + "0".repeat(scale)).slice(0, scale);

    const n = Number(intPart) * (10 ** scale) + Number(frac);
    return neg ? -n : n;
  }

  function collectDColumnAmounts(scale = 3) {
    const out = {};
    for (const [cell, id] of Object.entries(ID_MAP)) {
      const el = byId(id);
      const raw = getElementRawValue(el);
      const text = normalizeDecimalText(raw);
      const scaled = decimalTextToScaledInt(text, scale);
      out[cell] = { id, text, scaled };
    }
    return out;
  }

  function collectDColumnAmountsForSave(scale = 6) {
    const raw = collectDColumnAmounts(scale);
    const out = {};
    for (const [cell, v] of Object.entries(raw)) {
      out[cell] = { id: v.id, text: v.text, scaled: v.scaled, scale };
    }
    return out;
  }

  // ===== Excel読みユーティリティ =====
  function normalizeHeader(h) {
    return String(h ?? "").trim();
  }

  function normalizeCell(v) {
    if (v == null) return "";
    if (typeof v === "number") return String(v);
    return String(v).trim();
  }

  function resolveKey(record, want) {
    if (want in record) return want;
    const al = ALIASES[want] || [];
    for (const k of al) {
      if (k in record) return k;
    }
    return null;
  }

  function excelSerialToDateString(serial) {
    const n = Number(serial);
    if (!Number.isFinite(n)) return null;
    const utc_days = Math.floor(n - 25569);
    const d = new Date(utc_days * 86400 * 1000);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const da = String(d.getDate()).padStart(2, "0");
    return `${y}/${m}/${da}`;
  }

  function toYmdLike(s) {
    const raw = String(s || "").trim();
    if (!raw) return "";

    if (/^\d+(\.\d+)?$/.test(raw) && Number(raw) > 30000) {
      const conv = excelSerialToDateString(raw);
      if (conv) return conv;
    }

    const m = raw.match(/^(\d{4})[\/\-](\d{1,2})(?:[\/\-](\d{1,2}))?$/);
    if (m) {
      const y = m[1];
      const mo = String(Number(m[2])).padStart(2, "0");
      const d = String(Number(m[3] ?? 1)).padStart(2, "0");
      return `${y}/${mo}/${d}`;
    }

    const m2 = raw.match(/^(\d{4})年(\d{1,2})月/);
    if (m2) {
      const y = m2[1];
      const mo = String(Number(m2[2])).padStart(2, "0");
      return `${y}/${mo}/01`;
    }

    return raw;
  }

  function toIntLoose(s, fallback = "") {
    const raw = String(s ?? "").replace(/,/g, "").trim();
    const m = raw.match(/(\d+)/);
    if (!m) return fallback;
    return String(Math.round(Number(m[1])));
  }

  function rentToK(valueFromExcel) {
    const raw = String(valueFromExcel ?? "").trim();
    if (!raw) return "";
    const m = raw.match(/([\d,]+(\.\d+)?)/);
    const numPart = (m ? m[1] : raw).replace(/,/g, "");
    const n = Number(numPart);
    if (!Number.isFinite(n)) return "";

    if (n >= 100000) return String(n / 1000);
    return String(n);
  }

  function applyRecord(record) {
    const cardData = {};

    for (const f of FIELDS) {
      const key = resolveKey(record, f.excel);
      const raw = key ? record[key] : "";

      let disp = raw;
      let hidden = raw;

      if (f.type === "ymd") {
        const ymd = toYmdLike(raw);
        disp = ymd || "-";
        hidden = ymd || "";
      } else if (f.type === "int") {
        const v = toIntLoose(raw, "");
        disp = v ? `${v}年` : "-";
        hidden = v;
      } else if (f.type === "rent_to_k") {
        const k = rentToK(raw);
        disp = k ? `${k}千円/月` : "-";
        hidden = k;
      } else if (f.type === "select") {
        const v = String(raw || "").trim();
        disp = v || "-";
        hidden = v;
      } else {
        disp = String(raw || "").trim() || "-";
        hidden = String(raw || "").trim();
      }

      if (f.outId) {
        const outEl = byId(f.outId);
        if (outEl) outEl.textContent = disp;
      }
      if (f.bindHidden) setHiddenValue(f.bindHidden, hidden);

      switch (f.label) {
        case "物件名": cardData.propertyName = disp; break;
        case "居抜／新築": cardData.buildingType = disp; break;
        case "引渡日": cardData.handoverDate = disp; break;
        case "駐車場(台)": cardData.parkingCount = disp; break;
        case "開発建設本部会議日": cardData.devMeetingDate = disp; break;
        case "店舗開発会議日": cardData.storeMeetingDate = disp; break;
        case "新規審議／再審議": cardData.reviewType = disp; break;
        case "契約形態": cardData.contractType = disp; break;
        case "契約年数": cardData.contractYears = disp; break;
        case "賃料": cardData.rent = disp; break;
        case "契約面積": cardData.contractArea = disp; break;
        case "売場面積": cardData.salesArea = disp; break;
        case "レイアウト": cardData.layout = disp; break;
        case "免許品": cardData.licenseItem = disp; break;
        case "BL": cardData.blType = disp; break;
        case "時給パターン": cardData.hourlyPattern = disp; break;
        case "開店日": cardData.openDate = disp; break;
        default: break;
      }
    }

    window.currentSpot = cardData;
    if (typeof window.renderSpotInfo === "function") {
      window.renderSpotInfo(cardData);
    }
  }

  function buildNormalizedFromRecord(record) {
    const out = {};

    for (const f of FIELDS) {
      const key = resolveKey(record, f.excel);
      const raw = key ? record[key] : "";

      let hidden = raw;
      if (f.type === "ymd") hidden = toYmdLike(raw) || "";
      else if (f.type === "int") hidden = toIntLoose(raw, "");
      else if (f.type === "rent_to_k") hidden = rentToK(raw);
      else if (f.type === "select") hidden = String(raw || "").trim();
      else hidden = String(raw || "").trim();

      if (f.label === "物件名") out.spotName = hidden;
      if (f.label === "居抜／新築") out.inout = hidden;
      if (f.label === "引渡日") out.handoverDate = hidden;
      if (f.label === "賃料") out.rentK = hidden ? Number(hidden) : 0;
      if (f.label === "契約年数") out.contractYears = hidden ? Number(hidden) : 0;
      if (f.label === "時給パターン") out.wagePattern = hidden;
      if (f.label === "開店日") out.plannedOpeningDate = hidden;

      if (f.label === "契約面積") out.contractAreaTsubo = hidden ? Number(hidden) : 0;
      if (f.label === "売場面積") out.salesFloorTsubo = hidden ? Number(hidden) : 0;
      if (f.label === "レイアウト") out.layout = hidden;
      if (f.label === "免許品") out.license = hidden;
      if (f.label === "BL") out.bl = hidden;
      if (f.label === "契約形態") out.contractType = hidden;
      if (f.label === "開発建設本部会議日") out.hqMeetingDate = hidden;
      if (f.label === "店舗開発会議日") out.devMeetingDate = hidden;

      if (f.label === "駐車場(台)") {
        const parkingNum = Number(toIntLoose(hidden, "0")) || 0;

        // どの保存ロジックでも拾えるように複数キーへ入れる
        out.parkingSpaces = parkingNum;
        out.parkingCount = parkingNum;
        out.parking = parkingNum;
        out["駐車場(台)"] = parkingNum;
        out["駐車場（台）"] = parkingNum;
        out["駐車台数"] = parkingNum;
      }
    }

    return out;
  }

  function parseFirstRowFromWorkbook(wb) {
    const sheetName = wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    if (!ws) throw new Error("シートが見つかりません");

    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
    if (!rows || rows.length < 2) {
      throw new Error("ヘッダ行 + データ1行（2行目）が必要です");
    }

    const headers = rows[0].map(normalizeHeader);
    const values = rows[1].map(normalizeCell);

    const record = {};
    headers.forEach((h, i) => {
      if (!h) return;
      record[h] = values[i] ?? "";
    });
    return record;
  }

  function getSelectedTextById(id) {
    const el = byId(id);
    if (!el) return "-";

    const v = (el.value ?? "").toString().trim();
    if (v) return v;

    const txt = el.selectedOptions?.[0]?.textContent?.trim();
    if (txt) return txt;

    return "-";
  }

  function setSingleOptionToSelectSafely(selectId, label) {
    const el = byId(selectId);
    if (!el) {
      console.warn(`[excelSpotImport] select not found: #${selectId}`);
      return false;
    }
    el.innerHTML = `<option value="${String(label ?? "-")}">${String(label ?? "-")}</option>`;
    el.value = String(label ?? "-");
    el.disabled = true;
    el.style.pointerEvents = "none";
    el.style.backgroundColor = "#f5f5f5";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function unlockSelect(selectId) {
    const el = byId(selectId);
    if (!el) return;
    el.disabled = false;
    el.style.pointerEvents = "";
    el.style.backgroundColor = "";
  }

  function freezerValueToLabel(v) {
    const s = String(v ?? "").trim();
    if (s === "9") return "9枚";
    if (s === "15") return "15枚";
    if (s === "18") return "18枚";
    if (s === "24") return "24枚+冷凍プレハブ";
    if (!s) return "-";
    return s;
  }

  function handoverValueToLabel(v) {
    const s = String(v ?? "").trim();
    if (!s) return "-";
    return s;
  }

  function clearValueById(id) {
    const el = byId(id);
    if (!el) return;
    if ("value" in el) {
      el.value = "";
    } else {
      el.textContent = "";
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  async function syncFreezerAndHandoverFromFormInputs() {
    let applied = 0;

    const freezerInput = byId("freezer-sheets");
    if (freezerInput) {
      const freezerLabel = freezerValueToLabel(freezerInput.value);
      if (freezerLabel && freezerLabel !== "-") {
        if (setSingleOptionToSelectSafely("freezerSheetsDisplay", freezerLabel)) applied++;
        try {
          await renderFreezerAmountFromConstruction(freezerLabel);
        } catch (e) {
          console.warn("[excelSpotImport] renderFreezerAmountFromConstruction failed:", e);
        }
      } else {
        setSingleOptionToSelectSafely("freezerSheetsDisplay", "未登録");
        clearValueById("freezerAmountDisplay");
      }
    }

    const handoverInput = byId("handover-condition");
    if (handoverInput) {
      const handoverLabel = handoverValueToLabel(handoverInput.value);
      if (handoverLabel && handoverLabel !== "-") {
        if (setSingleOptionToSelectSafely("handoverConditionDisplay", handoverLabel)) applied++;
        try {
          await renderHandoverAmountFromConstruction(handoverLabel);
        } catch (e) {
          console.warn("[excelSpotImport] renderHandoverAmountFromConstruction failed:", e);
        }
      } else {
        setSingleOptionToSelectSafely("handoverConditionDisplay", "未登録");
        clearValueById("handoverAmountDisplay");
      }
    }

    return applied;
  }

  function bindImmediateFreezerAndHandoverSync() {
    const freezerInput = byId("freezer-sheets");
    const handoverInput = byId("handover-condition");

    if (freezerInput && !freezerInput.__syncBound) {
      freezerInput.__syncBound = true;
      freezerInput.addEventListener("change", async () => {
        await syncFreezerAndHandoverFromFormInputs();
      });
    }

    if (handoverInput && !handoverInput.__syncBound) {
      handoverInput.__syncBound = true;
      handoverInput.addEventListener("change", async () => {
        await syncFreezerAndHandoverFromFormInputs();
      });
    }

    // 初期表示も合わせる
    queueMicrotask(() => {
      syncFreezerAndHandoverFromFormInputs().catch((e) => {
        console.warn("[excelSpotImport] initial freezer/handover sync failed:", e);
      });
    });
  }

  function forceReflectFreezerAndHandoverDisplayFromFormInputs() {
    let applied = 0;

    const freezerInput = byId("freezer-sheets");
    if (freezerInput) {
      const freezerLabel = freezerValueToLabel(freezerInput.value);
      if (freezerLabel && freezerLabel !== "-") {
        if (setSingleOptionToSelectSafely("freezerSheetsDisplay", freezerLabel)) applied++;
        renderFreezerAmountFromConstruction(freezerLabel).catch((e) => {
          console.warn("[excelSpotImport] renderFreezerAmountFromConstruction failed:", e);
        });
      } else {
        clearValueById("freezerAmountDisplay");
      }
    }

    const handoverInput = byId("handover-condition");
    if (handoverInput) {
      const handoverLabel = handoverValueToLabel(handoverInput.value);
      if (handoverLabel && handoverLabel !== "-") {
        if (setSingleOptionToSelectSafely("handoverConditionDisplay", handoverLabel)) applied++;
        renderHandoverAmountFromConstruction(handoverLabel).catch((e) => {
          console.warn("[excelSpotImport] renderHandoverAmountFromConstruction failed:", e);
        });
      } else {
        clearValueById("handoverAmountDisplay");
      }
    }

    return applied;
  }

  async function settleDisplaySelects() {
    await waitForElement("freezerSheetsDisplay", 1500);
    await waitForElement("handoverConditionDisplay", 1500);
    await sleep(80);
  }

  async function reflectConstructionItemsFromSpotAndForm(spotId, loaded) {
    await waitForElement("deliveryStatusDisplay", 2000);
    await waitForElement("siteConditionDisplay", 2000);

    await renderSpotType(spotId);
    await renderParkingStatus(spotId);

    forceReflectFreezerAndHandoverDisplayFromFormInputs();

    if (loaded?.ok && loaded?.loaded && loaded?.formDocId) {
      try { await renderFreezerSheetsByFormDocId(loaded.formDocId); } catch (e) {
        console.warn("[excelSpotImport] renderFreezerSheetsByFormDocId failed:", e);
      }
      try { await renderHandoverConditionByFormDocId(loaded.formDocId); } catch (e) {
        console.warn("[excelSpotImport] renderHandoverConditionByFormDocId failed:", e);
      }
      await settleDisplaySelects();
    }

    forceReflectFreezerAndHandoverDisplayFromFormInputs();

    initFloorDropSelect();
    await renderFloorDropAmountFromConstruction(getSelectedTextById("floorDropDisplay"), spotId);

    initWaterproofSelect();
    await renderWaterproofAmountFromConstruction(getSelectedTextById("waterproofDisplay"), spotId);

    initCeilingSelect();
    await renderCeilingAmountFromConstruction(getSelectedTextById("ceilingDisplay"), spotId);

    initWallSelect();
    await renderWallAmountFromConstruction(getSelectedTextById("wallDisplay"), spotId);

    initDeliveryStatusSelect();
    await renderDeliveryAmountFromConstruction(getSelectedTextById("deliveryStatusDisplay"), spotId);

    initAsbestosStatusSelect();
    await renderAsbestosAmountFromConstruction(byId("asbestosStatusDisplay")?.value || "対応不要");

    initUsageIssueSelect();
    await renderUsageIssueAmountFromConstruction(byId("usageIssueDisplay")?.value || "既存物販（問題なし）");

    initSiteConditionSelect();
    await renderSiteConditionAmountFromConstruction(byId("siteConditionDisplay")?.value || "上記以外の道路");

    initEntranceSashSelect();
    await renderEntranceSashAmountFromConstruction(byId("entranceSashDisplay")?.value || "新規自動ドア");

    initSashDemolitionSelect();
    await renderSashDemolitionAmountFromConstruction(byId("sashDemolitionDisplay")?.value || "サッシ解体無し");

    initPartitionSelect();
    await renderPartitionAmountFromConstruction(byId("partitionDisplay")?.value || "(間仕切り)壁新規・不明");

    initInuHashiriSelect();
    await renderInuHashiriAmountFromConstruction(byId("inuHashiriDisplay")?.value || "土間補修必要・不明");

    initOutdoorUnitPlacePlasterSelect();
    await renderOutdoorUnitPlacePlasterAmountFromConstruction(byId("outdoorUnitPlacePlasterDisplay")?.value || "1階");

    initBreakRoomSelect();
    await renderBreakRoomAmountFromConstruction(byId("breakRoomDisplay")?.value || "無し");

    initGondolaSelect();
    await renderGondolaAmountFromConstruction(byId("gondolaDisplay")?.value || "D495");

    initNousanSelect();
    await renderNousanAmountFromConstruction(byId("nousanDisplay")?.value || "6尺");

    initChikusanSelect();
    await renderChikusanAmountFromConstruction(byId("chikusanDisplay")?.value || "6尺");

    initDelicaSelect();
    await renderDelicaAmountFromConstruction(byId("delicaDisplay")?.value || "12尺");

    initWalkinSelect();
    await renderWalkinAmountFromConstruction(byId("walkinDisplay")?.value || "17尺（3＋4）");

    initMachineRoomSelect();
    await renderMachineRoomAmountFromConstruction(byId("machineRoomDisplay")?.value || "機械室不要");

    initOutdoorUnitPlaceSelect();
    await renderOutdoorUnitPlaceAmountFromConstruction(byId("outdoorUnitPlaceDisplay")?.value || "1階");

    initAirconShapeSelect();
    await renderAirconShapeAmountFromConstruction(byId("airconShapeDisplay")?.value || "区画整形 □");

    initSignEntranceCountSelect();
    await renderSignEntranceCountAmountFromConstruction(byId("signEntranceCountDisplay")?.value || "出入口1か所");

    initTentSelect();
    await renderTentAmountFromConstruction(byId("tentDisplay")?.value || "有り");

    initSignBaseSelect();
    await renderSignBaseAmountFromConstruction(byId("signBaseDisplay")?.value || "外壁取付け");

    initAeonChannelSelect();
    await renderAeonChannelAmountFromConstruction(byId("aeonChannelDisplay")?.value || "袖看板1か所");

    initGraphicSelect();
    await renderGraphicAmountFromConstruction(byId("graphicDisplay")?.value || "ガラス面4面まで");

    await settleDisplaySelects();
    const handoverSelected = getSelectedTextById("handoverConditionDisplay");
    const freezerSelected = getSelectedTextById("freezerSheetsDisplay");

    await renderHandoverAmountFromConstruction(handoverSelected, spotId);
    await renderFreezerAmountFromConstruction(freezerSelected);

    unlockSelect("freezerSheetsDisplay");
    unlockSelect("handoverConditionDisplay");

    document.dispatchEvent(new CustomEvent("excel-spot-import-restored", {
      detail: { spotId, formDocId: loaded?.formDocId || null }
    }));
    document.dispatchEvent(new Event("input", { bubbles: true }));
    document.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /**
   * ✅ 追加：constructionCard.js の「工事費用計算」ボタン処理を自動実行
   * - bindCalcButtonOnce() が既に click に runAllCalculationsAndLogs() を紐づけている前提
   * - 直接 import せず click 発火で既存構成を壊しにくくする
   */
  async function triggerConstructionCalcAuto({ retries = 4, intervalMs = 220 } = {}) {
    const btn = await waitForElement("btnConstructionCalc", 3500);
    if (!btn) {
      console.warn("[excelSpotImport] #btnConstructionCalc not found (auto calc skipped)");
      return { ok: false, reason: "no_button" };
    }

    // click handler がまだ bind されていない可能性があるので、少し待って複数回
    let clicked = 0;
    for (let i = 0; i < retries; i++) {
      try {
        // 他JSの再計算フックも起こす
        document.dispatchEvent(new Event("input", { bubbles: true }));
        document.dispatchEvent(new Event("change", { bubbles: true }));

        btn.click();
        clicked++;
        await sleep(intervalMs);
      } catch (e) {
        console.warn(`[excelSpotImport] auto construction calc click failed (try ${i + 1})`, e);
      }
    }

    document.dispatchEvent(new CustomEvent("construction-auto-calculated", {
      detail: { clickedCount: clicked, via: "excelSpotImport" }
    }));

    return { ok: true, clickedCount: clicked };
  }

  async function handleFile(file) {
    if (!file) return;

    const possibleSaveBtn =
      byId("saveBtn") ||
      byId("save-button") ||
      byId("formSaveBtn") ||
      byId("form-save-btn") ||
      byId("entrySaveBtn") ||
      byId("btnSave") ||
      document.querySelector('[data-act="save"]') ||
      document.querySelector('button[type="submit"]');

    if (possibleSaveBtn && !possibleSaveBtn.dataset.defaultLabel) {
      possibleSaveBtn.dataset.defaultLabel = String(possibleSaveBtn.textContent || "").trim() || "保存";
    }

    try {
      alert("Excelを読み込みます: " + file.name);
      setStatus(`読み込み中: ${file.name}`);

      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });

      const record = parseFirstRowFromWorkbook(wb);
      window.__excelSpotRecord = record;

      applyRecord(record);

      const normalized = buildNormalizedFromRecord(record);
      window.__excelSpotNormalized = normalized;

      // D列の画面金額を小数保持で収集
      const dAmounts = collectDColumnAmountsForSave(6);
      window.__dAmounts = dAmounts;
      normalized.dColumnAmounts = dAmounts;

      const res = await saveSpotFromNormalized(
        normalized,
        { fileName: file.name },
        { confirm: true, alert: true }
      );

      if (!res || res.ok === false) {
        setStatus("保存キャンセル");
        return;
      }

      setCurrentSpotId(res.spotId);
      localStorage.setItem("currentSpotId", res.spotId);
      console.log("[excelSpotImport] setCurrentSpotId =", res.spotId);

      await renderSpotType(res.spotId);
      await renderParkingStatus(res.spotId);

      let formSaveLoaded = null;
      try {
        formSaveLoaded = await loadLatestFormSaveToUI(res.spotId);
      } catch (e) {
        console.warn("[excelSpotImport] loadLatestFormSaveToUI failed:", e);
      }

      let loaded = null;
      try {
        loaded = await loadLatestFormToUI(res.spotId);
      } catch (e) {
        console.warn("[excelSpotImport] loadLatestFormToUI failed:", e);
        loaded = { ok: false, loaded: false };
      }

      forceReflectFreezerAndHandoverDisplayFromFormInputs();

      if (!(loaded?.ok && loaded?.loaded && loaded?.formDocId)) {
        const freezerInputVal = byId("freezer-sheets")?.value || "";
        const freezerLabel = freezerValueToLabel(freezerInputVal);
        if (freezerLabel !== "-") {
          setSingleOptionToSelectSafely("freezerSheetsDisplay", freezerLabel);
        }

        const hv = byId("handover-condition")?.value || "";
        const hvLabel = handoverValueToLabel(hv);
        if (hvLabel !== "-") {
          setSingleOptionToSelectSafely("handoverConditionDisplay", hvLabel);
        }
      }

      // 工事項目の自動反映
      await reflectConstructionItemsFromSpotAndForm(res.spotId, loaded);

      // ✅ 追加：工事費用計算ボタン処理を自動実行（ここが今回の要件）
      try {
        // 反映直後の取りこぼし防止に少し待つ
        await sleep(140);
        await triggerConstructionCalcAuto({ retries: 4, intervalMs: 240 });
      } catch (e) {
        console.warn("[excelSpotImport] triggerConstructionCalcAuto failed:", e);
      }

      if (loaded?.ok && loaded?.loaded) {
        alert(`保存済みフォームを反映しました（最新1件）。\nspotId: ${res.spotId}`);
        setStatus(`反映＆保存完了 + フォーム反映 + 工事費自動計算: ${file.name} / spotId=${res.spotId}`);
      } else {
        const extra = formSaveLoaded?.loaded ? " / formsSave反映あり" : "";
        setStatus(`反映＆保存完了（フォーム保存は未検出）+ 工事費自動計算: ${file.name} / spotId=${res.spotId}${extra}`);
      }
    } finally {
      resetSaveButtonsUI();
    }
  }

  function bind() {
    bindImmediateFreezerAndHandoverSync();

    const fileInput = byId(FILE_ID);
    if (!fileInput) {
      console.warn("[excelSpotImport] file input not found:", FILE_ID);
      return;
    }

    fileInput.addEventListener("change", async (e) => {
      const f = e.target?.files?.[0];
      if (!f) return;
      await handleFile(f);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bind);
  } else {
    bind();
  }
})();