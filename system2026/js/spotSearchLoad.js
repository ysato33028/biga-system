// ./js/spotSearchLoad.js（丸ごと差し替え）
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-app.js";
import {
  getFirestore,
  collection,
  query,
  orderBy,
  startAt,
  endAt,
  limit,
  getDocs,
} from "https://www.gstatic.com/firebasejs/9.6.1/firebase-firestore.js";

// formSave.js のローダー + 表示同期関数を再利用
import {
  loadLatestFormToUI,
  loadLatestFormSaveToUI,
  resetSaveButtonUI,
  syncFreezerAndHandoverDisplayFromInputs
} from "./formSave.js";

// excelSpotImport.js と同じ工事項目描画系（必要最小限）
import {
  setCurrentSpotId,
  renderSpotType,
  renderParkingStatus,
  renderFreezerSheetsByFormDocId,
  renderHandoverConditionByFormDocId,
  renderFreezerAmountFromConstruction,
  renderHandoverAmountFromConstruction
} from "./initialCost.js";

// ===== Firebase =====
const firebaseConfig = {
  apiKey: "AIzaSyB6W5BFWF2F4N9PAMAPFQCZgeHzs0mQZgs",
  authDomain: "biga-1151f.firebaseapp.com",
  projectId: "biga-1151f",
  storageBucket: "biga-1151f.firebasestorage.app",
  messagingSenderId: "143231196199",
  appId: "1:143231196199:web:e77ea690698a5e2c1f4202"
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const db = getFirestore(app);

// ===== UI IDs =====
const IDS = {
  input: "spotSearchInput",
  status: "spotSearchStatus",     // 常に display:none
  suggest: "spotSearchSuggest",
  selected: "spotSearchSelected", // 長文は display:none で保持
};

// ===== excelSpotImport.js に合わせた反映定義（読み込み専用） =====
const IMPORT_FIELD_BINDINGS = [
  { key: "spotName", outId: "disp_spot_name", cardKey: "propertyName" },
  { key: "inout", outId: "disp_inout", cardKey: "buildingType" },
  { key: "handoverDate", outId: "disp_handover", bindHidden: "handover-date", type: "ymd", cardKey: "handoverDate" },
  { key: "parkingSpaces", outId: "disp_parking", type: "int", cardKey: "parkingCount" },
  { key: "hqMeetingDate", outId: "disp_hq_meeting", type: "ymd", cardKey: "devMeetingDate" },
  { key: "devMeetingDate", outId: "disp_dev_meeting", bindHidden: "dev-meeting-date", type: "ymd", cardKey: "storeMeetingDate" },
  { key: "reviewType", outId: "disp_review", cardKey: "reviewType" },
  { key: "contractType", outId: "disp_contract_type", cardKey: "contractType" },
  { key: "contractYears", outId: "disp_years", bindHidden: "yearsToCalc", type: "int_year_label", cardKey: "contractYears" },
  { key: "rentK", outId: "disp_rent_k", bindHidden: "rent-yen", type: "rentK", cardKey: "rent" },
  { key: "contractAreaTsubo", outId: "disp_contract_tsubo", cardKey: "contractArea" },
  { key: "salesFloorTsubo", outId: "disp_salesfloor_tsubo", cardKey: "salesArea" },
  { key: "layout", outId: "disp_layout", cardKey: "layout" },
  { key: "license", outId: "disp_license", cardKey: "licenseItem" },
  { key: "bl", outId: "disp_bl", cardKey: "blType" },
  { key: "wagePattern", outId: "disp_wage", bindHidden: "wage-pattern", type: "select", cardKey: "hourlyPattern" },
  { key: "plannedOpeningDate", outId: "disp_opening", bindHidden: "plannedOpeningDate", type: "ymd", cardKey: "openDate" },
];

const D_COLUMN_ID_MAP = {
  D8:  "typeAmountDisplay",
  D9:  "deliveryAmountDisplay",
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

// ===== ★追加：PDF必須項目をUIへ反映する定義 =====
const PDF_REQUIRED_BINDINGS = [
  { key: "pdf_propertyName", type: "string", outId: "pdf_propertyName" },
  { key: "pdf_staffName", type: "string", outId: "pdf_staffName" },
  { key: "pdf_areaOverview", type: "string", outId: "pdf_areaOverview" },
  { key: "pdf_tradeAreaIntent", type: "string", outId: "pdf_tradeAreaIntent" },
  { key: "pdf_households3min", type: "number", outId: "pdf_households3min" },
  { key: "pdf_population3min", type: "number", outId: "pdf_population3min" },
  { key: "pdf_openTime", type: "select", outId: "pdf_openTime" },
  { key: "pdf_closeTime", type: "select", outId: "pdf_closeTime" },
  { key: "pdf_locationFeature", type: "string", outId: "pdf_locationFeature" },
  { key: "pdf_earlyCancelMonths", type: "number", outId: "pdf_earlyCancelMonths" },
];

// ===== utils =====
function byId(id) { return document.getElementById(id); }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function waitForElement(id, timeoutMs = 2500) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = byId(id);
    if (el) return el;
    await sleep(50);
  }
  return null;
}

function getSelectedTextById(id) {
  const el = byId(id);
  if (!el) return "-";
  const v = String(el.value ?? "").trim();
  if (v) return v;
  const t = String(el.selectedOptions?.[0]?.textContent ?? "").trim();
  return t || "-";
}

function normalizeText(s) {
  let t = String(s ?? "").trim();
  if (t.normalize) t = t.normalize("NFKC");
  t = t.replace(/\s+/g, " ");
  return t.trim();
}

function safeSpotId(s) {
  let t = normalizeText(s).replace(/[\/#?[\]]/g, "_");
  t = t.replace(/_+/g, "_");
  return t.slice(0, 180) || "unknown";
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatSavedAt(savedAt) {
  try {
    if (!savedAt) return "保存日時不明";
    if (typeof savedAt?.toDate === "function") return savedAt.toDate().toLocaleString("ja-JP");
    if (savedAt?.seconds) return new Date(savedAt.seconds * 1000).toLocaleString("ja-JP");
    return String(savedAt);
  } catch {
    return "保存日時不明";
  }
}

function scrollToTopSmooth() {
  try {
    window.scrollTo({ top: 0, behavior: "smooth" });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  } catch {
    window.scrollTo(0, 0);
  }
}

function setStatus(msg, color = "#666") {
  const el = byId(IDS.status);
  if (!el) return;
  el.textContent = msg;
  el.style.color = color;
  el.style.display = "none";
}
function hideStatusAlways() {
  const el = byId(IDS.status);
  if (el) el.style.display = "none";
}

function clearSuggest() {
  const box = byId(IDS.suggest);
  if (!box) return;
  box.innerHTML = "";
  box.classList.remove("is-open");
  box.style.display = "none";
}

function renderSuggest(items) {
  const box = byId(IDS.suggest);
  if (!box) return;

  box.style.display = "block";
  box.classList.add("spot-suggest");
  box.classList.add("is-open");

  if (!items.length) {
    box.innerHTML = `
      <div class="spot-tags spot-tags-empty">
        候補が見つかりませんでした。
      </div>
    `;
    return;
  }

  box.innerHTML = `
    <div class="spot-tags" role="list">
      ${items.map((it, idx) => {
        const label = it.spotName || it.spotId || "";
        return `
          <button
            type="button"
            class="spot-suggest-item spot-tag"
            role="listitem"
            data-idx="${idx}"
            title="${escapeHtml(label)}"
          >
            <span class="spot-tag__dot" aria-hidden="true"></span>
            <span class="spot-tag__name">${escapeHtml(label)}</span>
          </button>
        `;
      }).join("")}
    </div>
  `;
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
  if (!id) return;
  const el = ensureHiddenInput(id);
  if (!el) return;
  el.value = value == null ? "" : String(value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function setElementText(id, text) {
  const el = byId(id);
  if (!el) return false;
  el.textContent = String(text ?? "");
  return true;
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

function setInputValueWithEvent(id, value) {
  const el = byId(id);
  if (!el || !("value" in el)) return false;
  el.value = value == null ? "" : String(value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function toYmdLike(v) {
  const raw = String(v ?? "").trim();
  if (!raw) return "";
  const m = raw.match(/^(\d{4})[\/\-](\d{1,2})(?:[\/\-](\d{1,2}))?$/);
  if (m) {
    const y = m[1];
    const mo = String(Number(m[2])).padStart(2, "0");
    const d = String(Number(m[3] ?? 1)).padStart(2, "0");
    return `${y}/${mo}/${d}`;
  }
  return raw;
}

function formatByBinding(rawValue, type) {
  if (rawValue == null || rawValue === "") return { display: "-", hidden: "" };

  switch (type) {
    case "ymd": {
      const ymd = toYmdLike(rawValue);
      return { display: ymd || "-", hidden: ymd || "" };
    }
    case "int": {
      const n = Number(rawValue);
      if (!Number.isFinite(n)) return { display: String(rawValue), hidden: String(rawValue) };
      return { display: String(Math.round(n)), hidden: String(Math.round(n)) };
    }
    case "int_year_label": {
      const n = Number(rawValue);
      if (!Number.isFinite(n)) return { display: String(rawValue), hidden: String(rawValue) };
      return { display: `${Math.round(n)}年`, hidden: String(Math.round(n)) };
    }
    case "rentK": {
      const n = Number(rawValue);
      if (!Number.isFinite(n)) return { display: String(rawValue), hidden: String(rawValue) };
      return { display: `${n}千円/月`, hidden: String(n) };
    }
    case "select":
    default:
      return { display: String(rawValue), hidden: String(rawValue) };
  }
}

function getLatestImportedPayload(importDocData) {
  const d = importDocData || {};

  if (d.normalized && typeof d.normalized === "object") {
    return { normalized: d.normalized, dColumnAmounts: d.normalized?.dColumnAmounts || d.dColumnAmounts || null };
  }
  if (d.spotNormalized && typeof d.spotNormalized === "object") {
    return { normalized: d.spotNormalized, dColumnAmounts: d.spotNormalized?.dColumnAmounts || d.dColumnAmounts || null };
  }
  if (d.data?.normalized && typeof d.data.normalized === "object") {
    return { normalized: d.data.normalized, dColumnAmounts: d.data.normalized?.dColumnAmounts || d.dColumnAmounts || null };
  }

  const maybeNormalized = { ...d };
  delete maybeNormalized.importedAt;
  delete maybeNormalized.createdAt;
  delete maybeNormalized.updatedAt;
  delete maybeNormalized.fileName;
  delete maybeNormalized.meta;
  delete maybeNormalized.uid;
  delete maybeNormalized.userId;

  return {
    normalized: maybeNormalized,
    dColumnAmounts: d.dColumnAmounts || maybeNormalized.dColumnAmounts || null
  };
}

function applyImportedSpotDataToUI(normalized, spotIdForEvent = "") {
  if (!normalized || typeof normalized !== "object") return { appliedCount: 0, cardData: null };

  let appliedCount = 0;
  const cardData = {};

  for (const b of IMPORT_FIELD_BINDINGS) {
    if (!(b.key in normalized)) continue;
    const raw = normalized[b.key];
    const { display, hidden } = formatByBinding(raw, b.type);

    if (b.outId) {
      if (setElementText(b.outId, display)) appliedCount++;
    }
    if (b.bindHidden) {
      setHiddenValue(b.bindHidden, hidden);
    }
    if (b.cardKey) {
      cardData[b.cardKey] = display;
    }
  }

  if (Object.keys(cardData).length) {
    window.currentSpot = { ...(window.currentSpot || {}), ...cardData };
    if (typeof window.renderSpotInfo === "function") {
      try { window.renderSpotInfo(window.currentSpot); } catch (e) {
        console.warn("[spotSearchLoad] renderSpotInfo failed:", e);
      }
    }
  }

  if (normalized.spotName && byId("disp_spot_name")) {
    byId("disp_spot_name").textContent = String(normalized.spotName);
  }

  document.dispatchEvent(new CustomEvent("spot-import-loaded", {
    detail: { spotId: spotIdForEvent || "", normalized }
  }));

  return { appliedCount, cardData };
}

function applyDColumnAmountsToUI(dColumnAmounts) {
  if (!dColumnAmounts || typeof dColumnAmounts !== "object") return 0;

  let count = 0;
  for (const [cell, id] of Object.entries(D_COLUMN_ID_MAP)) {
    const entry = dColumnAmounts[cell];
    if (!entry) continue;

    let text = "";
    if (typeof entry === "object") {
      text = String(entry.text ?? "").trim();
      if (!text && Number.isFinite(entry.scaled) && Number.isFinite(entry.scale)) {
        const scale = Number(entry.scale);
        const n = Number(entry.scaled);
        const base = 10 ** scale;
        const sign = n < 0 ? "-" : "";
        const abs = Math.abs(n);
        const intPart = Math.floor(abs / base);
        let frac = String(abs % base).padStart(scale, "0").replace(/0+$/, "");
        text = frac ? `${sign}${intPart}.${frac}` : `${sign}${intPart}`;
      }
    } else {
      text = String(entry ?? "");
    }

    if (!text) continue;
    if (setElementValueIfExists(id, text)) count++;
  }

  document.dispatchEvent(new CustomEvent("spot-damounts-loaded", { detail: { dColumnAmounts } }));
  return count;
}

async function loadLatestImportToUI(spotId) {
  const importsRef = collection(db, "spots", spotId, "imports");
  const qLatestImport = query(importsRef, orderBy("importedAt", "desc"), limit(1));
  const snap = await getDocs(qLatestImport);

  if (snap.empty) return { ok: true, loaded: false, reason: "no-imports" };

  const d = snap.docs[0];
  const raw = d.data() || {};
  const { normalized, dColumnAmounts } = getLatestImportedPayload(raw);

  const applied = applyImportedSpotDataToUI(normalized, spotId);
  const dAppliedCount = applyDColumnAmountsToUI(dColumnAmounts);

  return {
    ok: true,
    loaded: true,
    importDocId: d.id,
    importedAt: raw.importedAt || null,
    normalized,
    appliedCount: (applied?.appliedCount || 0) + dAppliedCount
  };
}

function applyPdfRequiredInputsToUI(inputs = {}) {
  if (!inputs || typeof inputs !== "object") return 0;

  let count = 0;

  for (const b of PDF_REQUIRED_BINDINGS) {
    const v = inputs[b.key];

    if (v == null || v === "") continue;

    const el = byId(b.outId);
    if (!el) continue;

    const tag = (el.tagName || "").toLowerCase();
    const type = (el.type || "").toLowerCase();
    const str = String(v);

    if (b.type === "number") {
      const n = Number(String(v).replace(/,/g, ""));
      if (!Number.isFinite(n)) continue;
      el.value = String(n);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      count++;
      continue;
    }

    if (tag === "select") {
      const val = str.trim();
      if (!val) continue;

      const has = Array.from(el.options || []).some(op => String(op.value) === val);
      if (!has) {
        el.innerHTML += `<option value="${val}">${val}</option>`;
      }
      el.value = val;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      count++;
      continue;
    }

    if (("value" in el) && type !== "checkbox" && type !== "radio") {
      el.value = str;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      count++;
      continue;
    }

    el.textContent = str;
    count++;
  }

  document.dispatchEvent(new CustomEvent("pdf-required-restored", {
    detail: { appliedCount: count, keys: PDF_REQUIRED_BINDINGS.map(x => x.key) }
  }));

  return count;
}

// 過去データに pdf_propertyName が無い場合の補完
function ensurePdfPropertyNameFallback(name) {
  const el = byId("pdf_propertyName");
  if (!el || !("value" in el)) return 0;

  const cur = String(el.value || "").trim();
  const next = String(name || "").trim();
  if (cur || !next) return 0;

  el.value = next;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return 1;
}

async function reflectConstructionItemsAfterSearchLoad(spotId, formRes) {
  try { await renderSpotType(spotId); } catch (e) { console.warn("[spotSearchLoad] renderSpotType failed:", e); }
  try { await renderParkingStatus(spotId); } catch (e) { console.warn("[spotSearchLoad] renderParkingStatus failed:", e); }

  try { syncFreezerAndHandoverDisplayFromInputs(formRes?.inputs || null); } catch (e) {
    console.warn("[spotSearchLoad] syncFreezerAndHandoverDisplayFromInputs failed:", e);
  }

  if (formRes?.ok && formRes?.loaded && formRes?.formDocId) {
    try { await renderFreezerSheetsByFormDocId(formRes.formDocId); } catch (e) {
      console.warn("[spotSearchLoad] renderFreezerSheetsByFormDocId failed:", e);
    }
    try { await renderHandoverConditionByFormDocId(formRes.formDocId); } catch (e) {
      console.warn("[spotSearchLoad] renderHandoverConditionByFormDocId failed:", e);
    }
  }

  try { syncFreezerAndHandoverDisplayFromInputs(formRes?.inputs || null); } catch {}

  await waitForElement("freezerSheetsDisplay", 1500);
  await waitForElement("handoverConditionDisplay", 1500);
  await sleep(80);

  const freezerSelected = getSelectedTextById("freezerSheetsDisplay");
  const handoverSelected = getSelectedTextById("handoverConditionDisplay");

  try { await renderFreezerAmountFromConstruction(freezerSelected); } catch (e) {
    console.warn("[spotSearchLoad] renderFreezerAmountFromConstruction failed:", e);
  }
  try { await renderHandoverAmountFromConstruction(handoverSelected, spotId); } catch (e) {
    console.warn("[spotSearchLoad] renderHandoverAmountFromConstruction failed:", e);
  }
}

async function triggerConstructionCalcAuto({ retries = 4, intervalMs = 220 } = {}) {
  const btn = await waitForElement("btnConstructionCalc", 3000);
  if (!btn) {
    console.warn("[spotSearchLoad] #btnConstructionCalc not found (auto calc skipped)");
    return { ok: false, reason: "no_button" };
  }

  let clicked = 0;
  for (let i = 0; i < retries; i++) {
    try {
      document.dispatchEvent(new Event("input", { bubbles: true }));
      document.dispatchEvent(new Event("change", { bubbles: true }));
      btn.click();
      clicked++;
      await sleep(intervalMs);
    } catch (e) {
      console.warn(`[spotSearchLoad] auto construction calc click failed (try ${i + 1})`, e);
    }
  }

  document.dispatchEvent(new CustomEvent("construction-auto-calculated", {
    detail: { clickedCount: clicked }
  }));

  return { ok: true, clickedCount: clicked };
}

function renderSelectedCompact({ sname, sid, importRes, formRes, formSaveRes, pdfAppliedCount = 0 }) {
  const selectedEl = byId(IDS.selected);
  if (!selectedEl) return;

  const importText = importRes?.loaded ? `imports反映(importId: ${importRes.importDocId} / ${importRes.appliedCount || 0}項目)` : "importsなし";
  const formText = formRes?.loaded ? `forms反映(formId: ${formRes.formId || "-"} / ${formRes.appliedCount || 0}項目)` : "formsなし";
  const formSaveText = formSaveRes?.loaded
    ? `formsSave反映(formSaveId: ${formSaveRes.formSaveId || "-"} / ${formSaveRes.appliedCount || 0}項目)`
    : "formsSaveなし";
  const pdfText = pdfAppliedCount ? `PDF必須項目反映(${pdfAppliedCount}項目)` : "PDF必須項目反映(0項目)";

  selectedEl.innerHTML = `
    <span style="color:#111;">選択中:</span>
    <b>${escapeHtml(sname || sid)}</b>

    <span style="display:none;color:#059669;">
      （${escapeHtml(importText)} / ${escapeHtml(formText)} / ${escapeHtml(formSaveText)} / ${escapeHtml(pdfText)}）
    </span>
  `;
}

async function onChooseSpot(spot) {
  hideStatusAlways();

  const sid = safeSpotId(spot?.spotId || spot?.spotName || "");
  const sname = normalizeText(spot?.spotName || spot?.spotId || "");

  if (!sid) {
    alert("spotId を特定できませんでした。");
    return;
  }

  setStatus("最新フォーム / インポート / 画面スナップショットを確認しています…");
  clearSuggest();

  let importRes = { ok: true, loaded: false };
  try {
    importRes = await loadLatestImportToUI(sid);
  } catch (e) {
    console.warn("[spotSearchLoad] latest import load failed:", e);
    importRes = { ok: false, loaded: false, error: e };
  }

  const formsRef = collection(db, "spots", sid, "forms");
  const qLatestForm = query(formsRef, orderBy("savedAt", "desc"), limit(1));
  const latestFormSnap = await getDocs(qLatestForm);
  const latestFormDoc = latestFormSnap.empty ? null : latestFormSnap.docs[0];
  const latestFormData = latestFormDoc?.data?.() || {};
  const formSavedAtText = latestFormDoc ? formatSavedAt(latestFormData.savedAt) : "なし";

  const formsSaveRef = collection(db, "spots", sid, "formsSave");
  const qLatestFormSave = query(formsSaveRef, orderBy("savedAt", "desc"), limit(1));
  const latestFormSaveSnap = await getDocs(qLatestFormSave);
  const latestFormSaveDoc = latestFormSaveSnap.empty ? null : latestFormSaveSnap.docs[0];
  const latestFormSaveData = latestFormSaveDoc?.data?.() || {};
  const formSaveSavedAtText = latestFormSaveDoc ? formatSavedAt(latestFormSaveData.savedAt) : "なし";
  const snapshotReducedText = latestFormSaveDoc
    ? (latestFormSaveData.snapshotReduced ? "あり（軽量化保存）" : "なし")
    : "-";

  const importImportedAtText = importRes?.loaded ? formatSavedAt(importRes.importedAt) : "なし";

  const ok = window.confirm(
    `物件名「${sname || sid}」の保存データを取得しますか？\n\n` +
    `【Excelインポート(imports)】\n` +
    `最新importId: ${importRes?.loaded ? importRes.importDocId : "なし"}\n` +
    `importedAt: ${importImportedAtText}\n\n` +
    `【フォーム(forms)】\n` +
    `最新formId: ${latestFormDoc?.id || "なし"}\n` +
    `savedAt: ${formSavedAtText}\n\n` +
    `【全画面(formsSave)】\n` +
    `最新formSaveId: ${latestFormSaveDoc?.id || "なし"}\n` +
    `savedAt: ${formSaveSavedAtText}\n` +
    `軽量化保存: ${snapshotReducedText}\n\n` +
    `「はい」= 物件情報 / 入力フォーム / 工事項目 / PL / カニバリを可能な限り反映`
  );

  if (!ok) {
    setStatus("読み込みをキャンセルしました。");
    return;
  }

  localStorage.setItem("currentSpotId", sid);
  try { setCurrentSpotId(sid); } catch {}

  try {
    const freshImportRes = await loadLatestImportToUI(sid);
    if (freshImportRes?.ok && freshImportRes?.loaded) importRes = freshImportRes;
  } catch (e) {
    console.warn("[spotSearchLoad] imports apply error:", e);
  }

  let formRes = { ok: true, loaded: false };
  try {
    formRes = await loadLatestFormToUI(sid);
  } catch (e) {
    formRes = { ok: false, loaded: false, error: e };
  }

  let pdfAppliedCount = 0;
  try {
    pdfAppliedCount = applyPdfRequiredInputsToUI(formRes?.inputs || {});
  } catch (e) {
    console.warn("[spotSearchLoad] applyPdfRequiredInputsToUI failed:", e);
  }

  let formSaveRes = { ok: true, loaded: false };
  try {
    formSaveRes = await loadLatestFormSaveToUI(sid);
  } catch (e) {
    formSaveRes = { ok: false, loaded: false, error: e };
  }

  try {
    const second = applyPdfRequiredInputsToUI(formRes?.inputs || {});
    pdfAppliedCount = Math.max(pdfAppliedCount, second);
  } catch {}

  // 保存済み pdf_propertyName が無い過去データ向けフォールバック
  try {
    pdfAppliedCount += ensurePdfPropertyNameFallback(sname || sid);
  } catch (e) {
    console.warn("[spotSearchLoad] ensurePdfPropertyNameFallback failed:", e);
  }

  try {
    await reflectConstructionItemsAfterSearchLoad(sid, formRes);
  } catch (e) {
    console.warn("[spotSearchLoad] reflectConstructionItemsAfterSearchLoad failed:", e);
  }

  try {
    await sleep(120);
    await triggerConstructionCalcAuto({ retries: 4, intervalMs: 220 });
  } catch (e) {
    console.warn("[spotSearchLoad] triggerConstructionCalcAuto failed:", e);
  }

  const disp = byId("disp_spot_name");
  if (disp) disp.textContent = sname || sid;

  renderSelectedCompact({ sname, sid, importRes, formRes, formSaveRes, pdfAppliedCount });

  if (formRes?.ok === false || formSaveRes?.ok === false) {
    setStatus("一部失敗（詳細はコンソールを参照）", "#b91c1c");
    alert(
      `一部の読み込みに失敗しました。\n\n` +
      `forms: ${formRes?.ok === false ? String(formRes?.error?.message || formRes?.error || "") : "OK"}\n` +
      `formsSave: ${formSaveRes?.ok === false ? String(formSaveRes?.error?.message || formSaveRes?.error || "") : "OK"}`
    );
  } else if (!formRes?.loaded && !importRes?.loaded && !formSaveRes?.loaded) {
    setStatus("保存済みデータ（imports / forms / formsSave）が見つかりませんでした。", "#b45309");
  } else {
    const msg =
      `${importRes?.loaded ? `imports反映(importId: ${importRes.importDocId} / ${importRes.appliedCount || 0}項目)` : "importsなし"} / ` +
      `${formRes?.loaded ? `forms反映(formId: ${formRes.formId || "-"} / ${formRes.appliedCount || 0}項目)` : "formsなし"} / ` +
      `${formSaveRes?.loaded ? `formsSave反映(formSaveId: ${formSaveRes.formSaveId || "-"} / ${formSaveRes.appliedCount || 0}項目)` : "formsSaveなし"} / ` +
      `PDF必須項目反映(${pdfAppliedCount}項目) / ` +
      `工事費自動計算`;
    setStatus(msg, "#059669");
  }

  document.dispatchEvent(new CustomEvent("spot-form-loaded", {
    detail: {
      spotId: sid,
      spotName: sname,
      formId: formRes?.formId || null,
      formSaveId: formSaveRes?.formSaveId || null,
      importDocId: importRes?.importDocId || null,
      pdfAppliedCount
    }
  }));

  document.dispatchEvent(new CustomEvent("spot-all-data-restored", {
    detail: {
      spotId: sid,
      spotName: sname,
      importsLoaded: !!importRes?.loaded,
      formsLoaded: !!formRes?.loaded,
      formsSaveLoaded: !!formSaveRes?.loaded,
      snapshotReduced: !!formSaveRes?.snapshotReduced,
      pdfAppliedCount
    }
  }));
  document.dispatchEvent(new CustomEvent("excel-spot-import-restored", {
    detail: { spotId: sid, formDocId: formRes?.formDocId || null }
  }));
  document.dispatchEvent(new Event("input", { bubbles: true }));
  document.dispatchEvent(new Event("change", { bubbles: true }));

  try { resetSaveButtonUI(); } catch (e) {
    console.warn("[spotSearchLoad] resetSaveButtonUI failed:", e);
  }

  scrollToTopSmooth();
}

async function searchSpotCandidates(prefix) {
  const p = normalizeText(prefix);
  if (!p) return [];

  const spotsRef = collection(db, "spots");
  const qSpots = query(
    spotsRef,
    orderBy("spotNameNorm"),
    startAt(p),
    endAt(p + "\uf8ff"),
    limit(15)
  );

  const snap = await getDocs(qSpots);

  return snap.docs.map(d => {
    const data = d.data() || {};
    return {
      docId: d.id,
      spotId: data.spotId || d.id,
      spotName: data.spotName || "",
      spotNameNorm: data.spotNameNorm || "",
    };
  });
}

// ===== debounce =====
let searchTimer = null;
let latestReqNo = 0;
let currentItems = [];

function bindSearch() {
  const input = byId(IDS.input);
  const suggest = byId(IDS.suggest);

  if (!input || !suggest) {
    console.warn("[spotSearchLoad] search UI not found");
    return;
  }

  input.addEventListener("input", () => {
    const keyword = normalizeText(input.value);

    if (searchTimer) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }

    if (!keyword) {
      clearSuggest();
      setStatus("文字を入力すると候補が表示されます。");
      return;
    }

    searchTimer = setTimeout(async () => {
      const reqNo = ++latestReqNo;
      setStatus("検索中…");

      try {
        const items = await searchSpotCandidates(keyword);
        if (reqNo !== latestReqNo) return;

        currentItems = items;
        renderSuggest(items);

        if (items.length) setStatus(`${items.length}件の候補があります。候補をクリックしてください。`, "#2563eb");
        else setStatus("候補が見つかりませんでした。", "#b45309");
      } catch (e) {
        console.error(e);
        clearSuggest();
        setStatus(`検索エラー: ${String(e?.message || e)}`, "#b91c1c");
      }
    }, 250);
  });

  suggest.addEventListener("click", async (e) => {
    const btn = e.target?.closest?.(".spot-suggest-item");
    if (!btn) return;

    const idx = Number(btn.dataset.idx);
    if (!Number.isFinite(idx) || !currentItems[idx]) return;

    try {
      await onChooseSpot(currentItems[idx]);
    } catch (err) {
      console.error(err);
      setStatus(`読み込みエラー: ${String(err?.message || err)}`, "#b91c1c");
      alert(`読み込みエラー: ${String(err?.message || err)}`);
    }
  });

  document.addEventListener("click", (e) => {
    const wrap = byId(IDS.input)?.closest("#spotSearchFieldset");
    if (!wrap) return;
    if (!wrap.contains(e.target)) clearSuggest();
  });
}

function init() {
  bindSearch();
  hideStatusAlways();
  setStatus("文字を入力すると候補が表示されます。");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

window.onChooseSpot = onChooseSpot;