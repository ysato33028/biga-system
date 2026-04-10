import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  collection,
  addDoc,
  getDocs,
  query,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/9.6.1/firebase-firestore.js";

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

// ===== UI =====
const BTN_SAVE_ID = "btnSave";

/* =========================
   保存対象フィールド定義
   - forms: inputs に入る（互換用）
   - formsSave: uiSnapshot は全画面なので追加フィールドも自動で入るが、
               「inputsにも必ず入れておきたい」ためここに追加
========================= */

// ===== 既存＋追加フォーム保存対象（互換用）=====
const FORM_FIELDS = [
  // ===== 売上予測 / 付加価値（追加・変更分）=====
  { id: "testSales_y1", type: "number" },
  { id: "testSales_y2", type: "number" },
  { id: "testSales", type: "number" }, // 既存の3年目
  { id: "testSales_y4", type: "number" },
  { id: "addedValue", type: "number" },
  { id: "salesPlusAdded_y1", type: "number" },
  { id: "salesPlusAdded_y2", type: "number" },
  { id: "salesPlusAdded_y3", type: "number" },
  { id: "salesPlusAdded_y4", type: "number" },

  // ===== 既存フォーム =====
  { id: "testCustomers", type: "number" },
  { id: "area-type", type: "string" },
  { id: "operation-mode", type: "string" },
  { id: "logistics-cost", type: "number" },

  // 冷凍枚数（数値保存）
  { id: "freezer-sheets", type: "freezer_number" },

  { id: "handover-condition", type: "string" },

  { id: "rent-start-date", type: "string" },
  { id: "landlord-tax-type", type: "string" },
  { id: "parking-signage-monthly-yen", type: "number" },

  { id: "no-cancel-years", type: "number" },
  { id: "withdraw-risk-years", type: "number" },

  { id: "renewal-fee-yen", type: "number" },
  { id: "renewal-fee-count", type: "number" },

  { id: "building-cost-k", type: "number" },

  // 初期費用（千円）
  { id: "init-deposit-k", type: "number" },
  { id: "init-deposit-months", type: "number" },
  { id: "init-keymoney-k", type: "number" },
  { id: "init-keymoney-months", type: "number" },
  { id: "init-brokerage-k", type: "number" },
  { id: "init-brokerage-months", type: "number" },
  { id: "init-consult-k", type: "number" },
  { id: "init-consult-months", type: "number" },

  // 建設協力金
  { id: "construction-assistance-k", type: "number" },
  { id: "construction-assistance-months", type: "number" },
  { id: "construction-assistance-amort-k", type: "number" },

  // レジ台数
  { id: "serviceCounter", type: "number" },
  { id: "cashSelf", type: "number" },
  { id: "cashless", type: "number" },
  { id: "kioskSelf", type: "number" },
  { id: "registerTotal", type: "number" },

  // ===== PDF必須項目 =====
  { id: "pdf_propertyName", type: "string" },
  { id: "pdf_staffName", type: "string" },
  { id: "pdf_areaOverview", type: "string" },
  { id: "pdf_tradeAreaIntent", type: "string" },
  { id: "pdf_households3min", type: "number" },
  { id: "pdf_population3min", type: "number" },

  { id: "pdf_openTime", type: "string" },
  { id: "pdf_closeTime", type: "string" },
  { id: "pdf_locationFeature", type: "string" },
  { id: "pdf_earlyCancelMonths", type: "number" },
];

function byId(id) {
  return document.getElementById(id);
}

function normalizeText(s) {
  let t = String(s ?? "").trim();
  if (t.normalize) t = t.normalize("NFKC");
  t = t.replace(/\s+/g, " ");
  t = t.replace(/[\/#?[\]]/g, "_");
  return t.trim();
}

function safeSpotId(s) {
  return normalizeText(s).replace(/_+/g, "_").slice(0, 180) || "unknown";
}

function resolveSpotNameFromUI() {
  const n0 = String(byId("pdf_propertyName")?.value || "").trim();
  if (n0) return n0;

  const n1 = String(window.__excelSpotNormalized?.spotName || "").trim();
  if (n1) return n1;

  const disp = byId("disp_spot_name");
  const n2 = String(disp?.textContent || "").trim();
  if (n2 && n2 !== "-") return n2;

  const input = byId("spotName");
  const n3 = String(input?.value || "").trim();
  if (n3) return n3;

  const input2 = byId("name");
  const n4 = String(input2?.value || "").trim();
  if (n4) return n4;

  return "";
}

function resolveSpotIdOrAsk() {
  const fromLs = localStorage.getItem("currentSpotId") || "";
  if (fromLs) return safeSpotId(fromLs);

  const spotName = resolveSpotNameFromUI();
  if (spotName) return safeSpotId(spotName);

  const p = window.prompt("保存先 spotId が見つかりません。\nspotId を入力してください（例：国分寺市富士本2-5-3）");
  return safeSpotId(p || "");
}

// ===== 冷凍枚数 / 明渡し 表示同期ヘルパ =====
function setSingleOptionToSelectSafely(selectId, label) {
  const el = byId(selectId);
  if (!el) return false;

  const v = String(label ?? "").trim();
  if (!v) return false;

  const has = Array.from(el.options || []).some(op => String(op.value) === v);
  if (!has) {
    el.innerHTML = `<option value="${v}">${v}</option>`;
  }
  el.value = v;

  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function freezerValueToLabel(v, fallbackLabel = "") {
  const s = String(v ?? "").trim();
  if (s === "9") return "9枚";
  if (s === "15") return "15枚";
  if (s === "18") return "18枚";
  if (s === "24") return "24枚+冷凍プレハブ";
  if (s) return s;
  return String(fallbackLabel || "").trim() || "-";
}

function handoverValueToLabel(v, fallbackLabel = "") {
  const s = String(v ?? "").trim();
  if (s) return s;
  return String(fallbackLabel || "").trim() || "-";
}

// 外部からも使える：hidden/input → 表示select を強制同期
export function syncFreezerAndHandoverDisplayFromInputs(explicitInputs = null) {
  let applied = 0;

  const freezerHidden = byId("freezer-sheets")?.value ?? "";
  const freezerLabelSaved = explicitInputs?.["freezer-sheets-label"] ?? "";
  const freezerLabel = freezerValueToLabel(freezerHidden, freezerLabelSaved);
  if (freezerLabel && freezerLabel !== "-") {
    if (setSingleOptionToSelectSafely("freezerSheetsDisplay", freezerLabel)) applied++;
  }

  const handoverHidden = byId("handover-condition")?.value ?? "";
  const handoverLabelSaved = explicitInputs?.["handover-condition-label"] ?? "";
  const handoverLabel = handoverValueToLabel(handoverHidden, handoverLabelSaved);
  if (handoverLabel && handoverLabel !== "-") {
    if (setSingleOptionToSelectSafely("handoverConditionDisplay", handoverLabel)) applied++;
  }

  return applied;
}

// 冷凍枚数の文字列を数値へ
function parseFreezerSheetsValue(raw) {
  let s = String(raw ?? "").trim();
  if (!s) return null;

  if (s.normalize) s = s.normalize("NFKC");
  s = s.replace(/,/g, "");

  const m = s.match(/-?\d+(\.\d+)?/);
  if (!m) return null;

  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

function readFieldValue(id, type) {
  const el = byId(id);
  if (!el) return { ok: false, value: null, reason: "not_found" };

  const raw = (el.value ?? "").toString().trim();

  if (type === "freezer_number") {
    if (raw === "") return { ok: true, value: 0 };
    const n = parseFreezerSheetsValue(raw);
    if (!Number.isFinite(n)) return { ok: false, value: null, reason: "freezer_nan" };
    return { ok: true, value: n };
  }

  if (type === "number") {
    if (raw === "") return { ok: true, value: 0 };
    const n = Number(String(raw).replace(/,/g, ""));
    if (!Number.isFinite(n)) return { ok: false, value: null, reason: "nan" };
    return { ok: true, value: n };
  }

  return { ok: true, value: raw };
}

function writeFieldValue(id, value) {
  const el = byId(id);
  if (!el) return false;

  const tag = (el.tagName || "").toLowerCase();
  const v = value == null ? "" : String(value);

  if (tag === "select") {
    const has = Array.from(el.options || []).some(op => String(op.value) === v);
    if (!has && v !== "") {
      el.innerHTML += `<option value="${v}">${v}</option>`;
    }
    el.value = v;
  } else {
    el.value = v;
  }

  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

// 外部からも使える保存ボタンUI復旧関数
export function resetSaveButtonUI() {
  const btn = byId(BTN_SAVE_ID);
  if (!btn) return;

  btn.disabled = false;

  const txt = String(btn.textContent || "").trim();
  if (txt === "保存中..." || txt === "保存中") {
    btn.textContent = btn.dataset.defaultLabel || "保存";
  }
  btn.removeAttribute("aria-busy");
  btn.classList?.remove?.("is-loading", "loading");
}

function buildFormPayload() {
  const inputs = {};
  const warnings = [];

  for (const f of FORM_FIELDS) {
    const r = readFieldValue(f.id, f.type);
    if (!r.ok) {
      warnings.push(`"${f.id}" が読めません（${r.reason}）`);
      continue;
    }
    inputs[f.id] = r.value;
  }

  // ===== 冷凍枚数の強化フォールバック =====
  const freezerRawHidden = byId("freezer-sheets")?.value ?? "";
  const freezerFromHidden = parseFreezerSheetsValue(freezerRawHidden);

  const freezerDisplayEl = byId("freezerSheetsDisplay");
  const freezerDisplayText =
    freezerDisplayEl?.value ||
    freezerDisplayEl?.selectedOptions?.[0]?.textContent ||
    "";
  const freezerFromDisplay = parseFreezerSheetsValue(freezerDisplayText);

  const freezerFinal =
    Number.isFinite(freezerFromHidden) ? freezerFromHidden :
    Number.isFinite(freezerFromDisplay) ? freezerFromDisplay :
    0;

  inputs["freezer-sheets"] = freezerFinal;
  inputs["freezer-sheets-label"] = String(freezerDisplayText || freezerValueToLabel(freezerFinal)).trim() || "";

  // ===== 明渡しの強化フォールバック =====
  const handoverHidden = String(inputs["handover-condition"] ?? byId("handover-condition")?.value ?? "").trim();
  const handoverDisplayEl = byId("handoverConditionDisplay");
  const handoverDisplayText =
    String(handoverDisplayEl?.value || handoverDisplayEl?.selectedOptions?.[0]?.textContent || "").trim();

  inputs["handover-condition"] = handoverHidden || handoverDisplayText || "";
  inputs["handover-condition-label"] = handoverDisplayText || handoverHidden || "";

  return { inputs, warnings };
}

/* ==============================
   全画面スナップショット収集（安全寄り）
============================== */

function compactText(s) {
  return String(s ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\r/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function getDomPath(el) {
  if (!el || !el.parentElement) return (el?.tagName || "node").toLowerCase();
  const parts = [];
  let cur = el;
  let depth = 0;
  while (cur && cur.nodeType === 1 && depth < 6) {
    const tag = cur.tagName.toLowerCase();
    if (cur.id) {
      parts.unshift(`${tag}#${cur.id}`);
      break;
    }
    const parent = cur.parentElement;
    if (!parent) {
      parts.unshift(tag);
      break;
    }
    const siblings = Array.from(parent.children).filter(c => c.tagName === cur.tagName);
    const idx = siblings.indexOf(cur);
    parts.unshift(`${tag}[${idx}]`);
    cur = parent;
    depth++;
  }
  return parts.join(" > ");
}

function readControlAny(el) {
  const tag = (el.tagName || "").toLowerCase();
  const type = (el.type || "").toLowerCase();

  if (tag === "select") {
    const selectedOptions = Array.from(el.selectedOptions || []).map(op => ({
      value: op.value,
      text: compactText(op.textContent)
    }));
    return {
      kind: "select",
      value: el.value ?? "",
      selectedText: selectedOptions.map(x => x.text).join(", "),
      selectedOptions,
      disabled: !!el.disabled
    };
  }

  if (type === "checkbox") {
    return {
      kind: "checkbox",
      checked: !!el.checked,
      value: el.value ?? "on",
      disabled: !!el.disabled
    };
  }

  if (type === "radio") {
    return {
      kind: "radio",
      checked: !!el.checked,
      value: el.value ?? "",
      name: el.name || "",
      disabled: !!el.disabled
    };
  }

  return {
    kind: tag,
    type,
    value: el.value ?? "",
    disabled: !!el.disabled,
    readOnly: !!el.readOnly
  };
}

function safeCssEscape(v) {
  try {
    if (window.CSS && typeof window.CSS.escape === "function") {
      return window.CSS.escape(v);
    }
  } catch {}
  return String(v).replace(/["\\]/g, "\\$&");
}

function collectAllControls() {
  const controls = Array.from(document.querySelectorAll("input, select, textarea"));
  const list = [];
  const byIdMap = {};
  const byNameMap = {};

  controls.forEach((el, idx) => {
    let label = "";
    if (el.id) {
      try {
        const labelEl = document.querySelector(`label[for="${safeCssEscape(el.id)}"]`);
        label = compactText(labelEl?.textContent || "");
      } catch {
        label = "";
      }
    }

    const rec = {
      key: el.id || el.name || `__control_${idx}`,
      id: el.id || "",
      name: el.name || "",
      tag: (el.tagName || "").toLowerCase(),
      path: getDomPath(el),
      label,
      ...readControlAny(el)
    };

    list.push(rec);
    if (rec.id) byIdMap[rec.id] = rec;
    if (rec.name) {
      if (!byNameMap[rec.name]) byNameMap[rec.name] = [];
      byNameMap[rec.name].push(rec);
    }
  });

  return { list, byIdMap, byNameMap, count: list.length };
}

// textByIdは葉ノード寄りだけに限定
function collectTextById(maxPerText = 220) {
  const nodes = Array.from(document.querySelectorAll("[id]"));
  const out = {};

  for (const el of nodes) {
    const tag = (el.tagName || "").toLowerCase();

    if (["script", "style", "link", "meta", "head", "html", "body"].includes(tag)) continue;
    if (["input", "select", "textarea", "table", "thead", "tbody", "tr", "td", "th", "button"].includes(tag)) continue;
    if (el.closest && el.closest("table")) continue;

    if (el.querySelector && el.querySelector("input, select, textarea, button, table")) continue;
    if (el.children && el.children.length > 0) continue;

    let txt = compactText(el.textContent || "");
    if (!txt) continue;
    if (txt.length > maxPerText) txt = txt.slice(0, maxPerText) + "…";

    out[el.id] = { tag, text: txt };
  }

  return out;
}

function collectTables() {
  return {};
}

function collectNamedBlocks(maxTextLength = 600) {
  const ids = ["excelImportStatus"];
  const blocks = {};
  for (const id of ids) {
    const el = byId(id);
    if (!el) continue;

    let text = compactText(el.textContent || "");
    if (text.length > maxTextLength) text = text.slice(0, maxTextLength) + "…";

    blocks[id] = { text };
  }
  return blocks;
}

function collectMetaSummary() {
  return {
    title: document.title || "",
    url: location.href,
    savedAtClientIso: new Date().toISOString(),
    userAgent: navigator.userAgent,
    excelSpotNormalized: window.__excelSpotNormalized || null
  };
}

function buildFullUiSnapshot() {
  const controls = collectAllControls();
  const textById = collectTextById();
  const tables = collectTables();
  const namedBlocks = collectNamedBlocks();
  const meta = collectMetaSummary();

  return {
    version: 6,
    meta,
    controls,
    textById,
    tables,
    namedBlocks
  };
}

function approxBytes(obj) {
  try {
    return new TextEncoder().encode(JSON.stringify(obj)).length;
  } catch {
    return -1;
  }
}

export async function loadLatestFormToUI(spotId) {
  const sid = safeSpotId(spotId);
  if (!sid) return { ok: false, loaded: false, reason: "no_spotId" };

  const formsRef = collection(db, "spots", sid, "forms");
  const q = query(formsRef, orderBy("savedAt", "desc"), limit(1));
  const snap = await getDocs(q);

  if (snap.empty) {
    return { ok: true, loaded: false };
  }

  const d = snap.docs[0];
  const data = d.data() || {};
  const inputs = data.inputs || {};

  let applied = 0;
  for (const f of FORM_FIELDS) {
    if (!(f.id in inputs)) continue;
    if (writeFieldValue(f.id, inputs[f.id])) applied++;
  }

  try {
    applied += syncFreezerAndHandoverDisplayFromInputs(inputs);
  } catch (e) {
    console.warn("[formSave] syncFreezerAndHandoverDisplayFromInputs failed:", e);
  }

  // 売上予測＋付加価値の再計算が必要な場合に備えて呼ぶ
  try {
    if (typeof window.recalcAllSalesForm === "function") {
      window.recalcAllSalesForm();
    }
  } catch (e) {
    console.warn("[formSave] recalcAllSalesForm failed:", e);
  }

  document.dispatchEvent(new CustomEvent("form-inputs-loaded", {
    detail: { spotId: sid, formId: d.id, inputs }
  }));
  document.dispatchEvent(new Event("input", { bubbles: true }));
  document.dispatchEvent(new Event("change", { bubbles: true }));

  return {
    ok: true,
    loaded: true,
    formId: d.id,
    formDocId: d.id,
    appliedCount: applied,
    inputs
  };
}

// ==============================
// formsSave（全画面スナップショット）読込
// ==============================

function setControlFromSnapshotRecord(rec) {
  if (!rec || typeof rec !== "object") return false;

  let el = rec.id ? byId(rec.id) : null;

  if (!el && rec.name) {
    const list = Array.from(document.querySelectorAll(`[name="${safeCssEscape(rec.name)}"]`));
    if (rec.kind === "radio") {
      const target = list.find(x => String(x.value) === String(rec.value));
      if (target) el = target;
    } else if (rec.kind === "checkbox") {
      const target = list.find(x => String(x.value) === String(rec.value));
      if (target) el = target;
      else if (list.length === 1) el = list[0];
    } else if (list.length === 1) {
      el = list[0];
    }
  }

  if (!el) return false;

  const tag = (el.tagName || "").toLowerCase();
  const type = (el.type || "").toLowerCase();

  try {
    if (rec.kind === "checkbox" || type === "checkbox") {
      el.checked = !!rec.checked;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    if (rec.kind === "radio" || type === "radio") {
      if (String(el.value) === String(rec.value)) {
        el.checked = !!rec.checked;
        if (rec.checked) {
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        }
        return true;
      }
      return false;
    }

    if (tag === "select") {
      const v = rec.value == null ? "" : String(rec.value);
      const has = Array.from(el.options || []).some(op => String(op.value) === v);
      if (!has && v !== "") {
        el.innerHTML += `<option value="${v}">${v}</option>`;
      }
      el.value = v;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    if ("value" in el) {
      el.value = rec.value == null ? "" : String(rec.value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    return false;
  } catch (e) {
    console.warn("[formSave] setControlFromSnapshotRecord failed:", rec, e);
    return false;
  }
}

// 親コンテナを textContent で潰さない
function applySnapshotTextByIdSafely(textById) {
  if (!textById || typeof textById !== "object") return 0;
  let count = 0;

  const BLOCKED_IDS = new Set([
    "plBody",
    "cbStoreInputContainer",
    "constructionFieldContainer",
    "spotFieldContainer",
    "noCancelRiskNote",
    "noCancelTermNote",
    "constructionCard",
    "constructionSummary",
    "cannibalCard",
    "cannibalSection",
    "cannibalTableWrap",
    "resultTableWrap"
  ]);

  for (const [id, rec] of Object.entries(textById)) {
    if (BLOCKED_IDS.has(id)) continue;

    const el = byId(id);
    if (!el) continue;

    const tag = (el.tagName || "").toLowerCase();
    if (["input", "select", "textarea", "table", "thead", "tbody", "tr", "td", "th", "button"].includes(tag)) continue;
    if (el.closest && el.closest("table")) continue;
    if (el.querySelector && el.querySelector("input, select, textarea, button, table")) continue;
    if (el.children && el.children.length > 0) continue;

    const txt = typeof rec === "object" ? String(rec.text ?? "") : String(rec ?? "");
    if (!txt) continue;
    if (txt.length > 240) continue;

    el.textContent = txt;
    count++;
  }

  return count;
}

function applyUiSnapshotToUI(uiSnapshot, spotId = "") {
  if (!uiSnapshot || typeof uiSnapshot !== "object") {
    return { ok: false, reason: "no_uiSnapshot" };
  }

  let controlApplied = 0;
  let textApplied = 0;

  const controlList = Array.isArray(uiSnapshot?.controls?.list) ? uiSnapshot.controls.list : [];
  for (const rec of controlList) {
    if (setControlFromSnapshotRecord(rec)) controlApplied++;
  }

  textApplied = applySnapshotTextByIdSafely(uiSnapshot.textById);

  try {
    if (typeof window.recalcAllSalesForm === "function") {
      window.recalcAllSalesForm();
    }
  } catch (e) {
    console.warn("[formSave] recalcAllSalesForm after snapshot apply failed:", e);
  }

  document.dispatchEvent(new CustomEvent("formsave-snapshot-loaded", {
    detail: {
      spotId,
      version: uiSnapshot.version || null,
      applied: {
        controls: controlApplied,
        namedBlocks: 0,
        tables: 0,
        textById: textApplied
      }
    }
  }));

  document.dispatchEvent(new Event("change", { bubbles: true }));
  document.dispatchEvent(new Event("input", { bubbles: true }));

  return {
    ok: true,
    appliedCount: controlApplied + textApplied,
    controlApplied,
    blockApplied: 0,
    tableApplied: 0,
    textApplied
  };
}

export async function loadLatestFormSaveToUI(spotId) {
  const sid = safeSpotId(spotId);
  if (!sid) return { ok: false, loaded: false, reason: "no_spotId" };

  const ref = collection(db, "spots", sid, "formsSave");
  const qLatest = query(ref, orderBy("savedAt", "desc"), limit(1));
  const snap = await getDocs(qLatest);

  if (snap.empty) {
    return { ok: true, loaded: false, reason: "no-formsSave" };
  }

  const d = snap.docs[0];
  const data = d.data() || {};
  const uiSnapshot = data.uiSnapshot || null;

  if (!uiSnapshot) {
    return { ok: true, loaded: false, reason: "formsSave-has-no-uiSnapshot", formSaveId: d.id };
  }

  const applyRes = applyUiSnapshotToUI(uiSnapshot, sid);

  try {
    syncFreezerAndHandoverDisplayFromInputs();
  } catch (e) {
    console.warn("[formSave] post-formsSave sync failed:", e);
  }

  return {
    ok: true,
    loaded: true,
    formSaveId: d.id,
    savedAt: data.savedAt || null,
    snapshotReduced: !!data.snapshotReduced,
    appliedCount: applyRes?.appliedCount || 0,
    details: applyRes
  };
}

async function saveFormToFirestore() {
  const spotId = resolveSpotIdOrAsk();
  if (!spotId) {
    alert("spotId が空のため保存できません。");
    return;
  }

  const spotName = resolveSpotNameFromUI();
  const { inputs, warnings } = buildFormPayload();

  if (warnings.length) {
    const ok = window.confirm(
      `一部の入力項目が取得できませんでした。\n保存は続行しますか？\n\n${warnings.join("\n")}`
    );
    if (!ok) return;
  }

  const spotRef = doc(db, "spots", spotId);
  const snap = await getDoc(spotRef);

  if (!snap.exists()) {
    const ok = window.confirm(`spots/${spotId} が存在しません。\n先にスポットを作成しますか？`);
    if (!ok) return;

    await setDoc(
      spotRef,
      {
        spotId,
        spotName: spotName || spotId,
        spotNameNorm: normalizeText(spotName || spotId),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        source: { type: "manual", fileName: "", importedAt: serverTimestamp() }
      },
      { merge: true }
    );
  } else {
    await setDoc(
      spotRef,
      {
        ...(spotName ? { spotName } : {}),
        lastFormSavedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  }

  const formsRef = collection(db, "spots", spotId, "forms");
  const formDoc = await addDoc(formsRef, {
    type: "investment_form",
    savedAt: serverTimestamp(),
    spotId,
    ...(spotName ? { spotName } : {}),
    inputs
  });

  const uiSnapshot = buildFullUiSnapshot();

  let payloadForFormsSave = {
    type: "investment_form_full_snapshot",
    savedAt: serverTimestamp(),
    spotId,
    ...(spotName ? { spotName } : {}),
    inputs,
    uiSnapshot
  };

  let size = approxBytes(payloadForFormsSave);
  console.log("[formSave] formsSave approx bytes:", size);

  if (size > 900000) {
    payloadForFormsSave = {
      ...payloadForFormsSave,
      snapshotReduced: true,
      uiSnapshot: {
        version: 6,
        meta: uiSnapshot.meta,
        controls: {
          count: uiSnapshot.controls?.count || 0,
          list: (uiSnapshot.controls?.list || []).slice(0, 500)
        },
        textById: {},
        tables: {},
        namedBlocks: {}
      }
    };
    size = approxBytes(payloadForFormsSave);
    console.log("[formSave] reduced formsSave approx bytes:", size);
  }

  if (size > 950000) {
    payloadForFormsSave = {
      type: "investment_form_full_snapshot",
      savedAt: serverTimestamp(),
      spotId,
      ...(spotName ? { spotName } : {}),
      inputs,
      snapshotReduced: true,
      uiSnapshot: {
        version: 6,
        meta: uiSnapshot.meta,
        controls: { count: 0, list: [] },
        textById: {},
        tables: {},
        namedBlocks: {}
      }
    };
    console.warn("[formSave] formsSave payload minimized due to size.");
  }

  const formsSaveRef = collection(db, "spots", spotId, "formsSave");
  const formSaveDoc = await addDoc(formsSaveRef, payloadForFormsSave);

  localStorage.setItem("currentSpotId", spotId);

  alert(
    `保存しました。\n` +
    `spotId: ${spotId}\n` +
    `forms(入力): ${formDoc.id}\n` +
    `formsSave(全画面): ${formSaveDoc.id}`
  );
}

function bind() {
  const btn = byId(BTN_SAVE_ID);
  if (!btn) {
    console.warn("[formSave] #btnSave not found");
    return;
  }

  if (!btn.dataset.defaultLabel) {
    btn.dataset.defaultLabel = String(btn.textContent || "").trim() || "保存";
  }

  btn.addEventListener("click", async () => {
    try {
      btn.disabled = true;
      btn.setAttribute("aria-busy", "true");
      const oldText = btn.textContent;
      btn.textContent = "保存中...";

      await saveFormToFirestore();

      btn.textContent = oldText || btn.dataset.defaultLabel || "保存";
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
    } catch (e) {
      console.error(e);

      btn.disabled = false;
      btn.textContent = btn.dataset.defaultLabel || "保存";
      btn.removeAttribute("aria-busy");

      const msg = String(e?.message || e || "");

      if (/Firebase App named '[DEFAULT]'.*already exists/i.test(msg)) {
        alert("Firebase初期化が重複しています。今回のコードでは対策済みですが、他JSでも initializeApp を直接呼んでいる箇所がないか確認してください。");
        return;
      }

      if (/The query requires an index/i.test(msg)) {
        alert(
          "Firestoreインデックスが不足しています。\n" +
          "コンソールのエラーログに表示されるリンクから index を作成してください。\n\n" +
          msg
        );
        return;
      }

      if (/maximum allowed size|Document too large|size/i.test(msg)) {
        alert(
          "保存エラー: Firestoreの1ドキュメントサイズ上限を超えた可能性があります。\n" +
          "今回のコードでは自動で軽量化するよう改善していますが、まだ大きい場合は保存対象をさらに絞る必要があります。\n\n" +
          msg
        );
        return;
      }

      alert(`保存エラー: ${msg}`);
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bind);
} else {
  bind();
}