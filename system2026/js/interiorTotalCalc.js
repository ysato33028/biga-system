// interiorTotalCalc.js
// ②内装合計 = Excel式準拠
// (SUM(D8:D9)+D17+SUM(D19:D29)+SUM(D53:D56)+仮設工事) * 1.16

import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, doc, getDoc,
  collection, query, where, limit, getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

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

function toBigIntSafe(v) {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(Math.trunc(v));
  const s = String(v ?? "").trim();
  if (!s) return 0n;
  return BigInt(s);
}

// dColumnAmounts から指定セルを BigInt で取得
function getScaled(cellMap, cell) {
  const row = cellMap?.[cell];
  if (!row) return { scaled: 0n, scale: 0 };
  const scale = Number(row.scale ?? 0) || 0;
  const scaled = toBigIntSafe(row.scaled ?? 0);
  return { scaled, scale };
}

// 異なるscaleを共通化
function alignScale(aScaled, aScale, bScaled, bScale) {
  if (aScale === bScale) return [aScaled, bScaled, aScale];
  if (aScale > bScale) {
    const diff = BigInt(10 ** (aScale - bScale));
    return [aScaled, bScaled * diff, aScale];
  }
  const diff = BigInt(10 ** (bScale - aScale));
  return [aScaled * diff, bScaled, bScale];
}

// 複数項目を合算して decimal 文字列にする
function sumCellsAsDecimal(cellMap, cells) {
  let total = 0n;
  let baseScale = 0;

  for (const c of cells) {
    const { scaled, scale } = getScaled(cellMap, c);
    if (total === 0n && baseScale === 0) {
      total = scaled;
      baseScale = scale;
      continue;
    }
    const [a, b, s] = alignScale(total, baseScale, scaled, scale);
    total = a + b;
    baseScale = s;
  }

  const neg = total < 0n ? "-" : "";
  const abs = total < 0n ? -total : total;
  const div = 10n ** BigInt(baseScale);
  const i = abs / div;
  const f = (abs % div).toString().padStart(baseScale, "0").replace(/0+$/, "");
  return f ? `${neg}${i}.${f}` : `${neg}${i}`;
}


// ===== ユーティリティ =====
function toNumberSafe(v, fallback = 0) {
  if (typeof v === "number") return Number.isFinite(v) ? v : fallback;
  if (v == null) return fallback;

  let s = String(v).trim();
  if (!s) return fallback;

  // 全角 -> 半角
  s = s.replace(/[０-９．－，]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)
  );

  // 数値・符号・小数点以外を除去（単位/通貨/空白など）
  s = s.replace(/[^0-9.\-]/g, "");

  const n = Number(s);
  return Number.isFinite(n) ? n : fallback;
}

// input/select から数値を取得（value優先）
function getValueById(id) {
  const el = document.getElementById(id);
  if (!el) return 0;
  return toNumberSafe(el.value ?? el.textContent ?? 0, 0);
}

// settings/construction.items から一式金額を取る
function getItemIkkatsu(items, key) {
  const node = items?.[key];
  return toNumberSafe(node?.["一式金額"], 0);
}

// ===== 入力D列（画面側）対応 =====
const ID_MAP = {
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

// ===== settings/construction items キー =====
const KEY_D53_D56 = [
  "②内装__金属工事__-",
  "②内装__塗装工事__-",
  "②内装__内外装工事__-",
  "②内装__雑工事__-"
];

const KEY_TEMP = {
  LE165: "②内装__仮設工事__～165㎡", // D14
  LE230: "②内装__仮設工事__～230㎡", // D15
  GT230: "②内装__仮設工事__230㎡超"  // D16
};

function resolvePropertyId(explicitId) {
  if (explicitId && String(explicitId).trim()) return String(explicitId).trim();

  const qid = new URLSearchParams(location.search).get("id");
  if (qid && qid.trim()) return qid.trim();

  const sid = sessionStorage.getItem("propertyId");
  if (sid && sid.trim()) return sid.trim();

  return "";
}

// ===== 物件面積(㎡) =====
function getContractAreaFromSpotCardDOM() {
  // spotFieldContainer の「契約面積」カードを探す
  const container = document.getElementById("spotFieldContainer");
  if (!container) return null;

  const cards = container.querySelectorAll(".spot-card");
  for (const card of cards) {
    const labelEl = card.querySelector(".spot-label");
    const valueEl = card.querySelector(".spot-value");
    if (!labelEl || !valueEl) continue;
    if (labelEl.textContent?.trim() === "契約面積") {
      const v = valueEl.textContent?.trim();
      if (v && v !== "-") return v;
    }
  }
  return null;
}

async function getContractSqmFromSpot(propertyIdArg) {
  const propertyId = resolvePropertyId(propertyIdArg);

  // 変換ヘルパ
  const toSqm = (raw) => {
    if (raw == null || String(raw).trim() === "") return NaN;
    const rawStr = String(raw).trim();
    const n = toNumberSafe(rawStr, NaN);
    if (!Number.isFinite(n)) return NaN;

    // ㎡表記ならそのまま
    if (/[㎡m²m2]/i.test(rawStr)) return n;
    // それ以外は坪扱い（AR5仕様）
    return (n * 400) / 121;
  };

  // A) window.currentSpot（最優先）
  const cs = window.currentSpot || null;
  const rawA =
    cs?.contractArea ??
    cs?.["契約面積"] ??
    cs?.["契約面積（坪）"] ??
    cs?.contractTsubo ??
    cs?.contractAreaTsubo;
  const sqmA = toSqm(rawA);
  if (Number.isFinite(sqmA)) return sqmA;

  // B) basicInfoカードDOM
  const rawB = getContractAreaFromSpotCardDOM();
  const sqmB = toSqm(rawB);
  if (Number.isFinite(sqmB)) return sqmB;

  // C) Firestore
  if (!propertyId) return NaN;

  let sd = null;

  // C-1: docId一致
  const snap = await getDoc(doc(db, "spots", propertyId));
  if (snap.exists()) {
    sd = snap.data() || {};
  } else {
    // C-2: フィールド一致
    const colRef = collection(db, "spots");

    let qs = await getDocs(query(colRef, where("spot", "==", propertyId), limit(1)));
    if (qs.empty) qs = await getDocs(query(colRef, where("propertyName", "==", propertyId), limit(1)));

    if (!qs.empty) sd = qs.docs[0].data() || {};
  }

  if (!sd) return NaN;

  const rawC =
    sd.contractArea ??
    sd["契約面積"] ??
    sd["契約面積（坪）"] ??
    sd.contractTsubo ??
    sd.contractAreaTsubo;

  return toSqm(rawC);
}



// ===== メイン計算 =====
export async function calcInteriorTotalK(propertyId) {
  // 1) 入力側 SUM(D8:D9)+D17+SUM(D19:D29)（小数そのまま）
  const sumD8D9 = Number(getValueById(ID_MAP.D8)) + Number(getValueById(ID_MAP.D9));
  const d17 = Number(getValueById(ID_MAP.D17));

  const sumD19D29 =
    Number(getValueById(ID_MAP.D19)) +
    Number(getValueById(ID_MAP.D20)) +
    Number(getValueById(ID_MAP.D21)) +
    Number(getValueById(ID_MAP.D22)) +
    Number(getValueById(ID_MAP.D23)) +
    Number(getValueById(ID_MAP.D24)) +
    Number(getValueById(ID_MAP.D25)) +
    Number(getValueById(ID_MAP.D26)) +
    Number(getValueById(ID_MAP.D27)) +
    Number(getValueById(ID_MAP.D28)) +
    Number(getValueById(ID_MAP.D29));

  // 2) settings/construction 取得
  const csSnap = await getDoc(doc(db, "settings", "construction"));
  const cs = csSnap.exists() ? csSnap.data() : {};
  const items = cs?.items || {};

  // 3) SUM(工事!D53:D56)（小数そのまま）
  const sumD53D56 = KEY_D53_D56.reduce((acc, k) => acc + Number(getItemIkkatsu(items, k)), 0);

  // 4) AR5(㎡) -> 仮設工事 D14/D15/D16
  const sqm = await getContractSqmFromSpot(propertyId);
  console.log("[sqm debug]", {
    propertyIdResolved: resolvePropertyId(propertyId),
    currentSpot: window.currentSpot,
    domContractArea: getContractAreaFromSpotCardDOM(),
    sqm
  });
  const d14 = Number(getItemIkkatsu(items, KEY_TEMP.LE165));
  const d15 = Number(getItemIkkatsu(items, KEY_TEMP.LE230));
  const d16 = Number(getItemIkkatsu(items, KEY_TEMP.GT230));

  let tempCost;
  if (Number.isFinite(sqm)) {
    if (sqm <= 165) tempCost = d14;
    else if (sqm <= 230) tempCost = d15;
    else tempCost = d16;
  } else {
    tempCost = d15; // フォールバック
  }

  // 5) 最終（丸めなし）
  const base = sumD8D9 + d17 + sumD19D29 + sumD53D56 + tempCost;
  const totalK = base * 1.16;

  return {
    totalK, // 丸めなし
    breakdown: {
      sumD8D9,     // 丸めなし
      d17,         // 丸めなし
      sumD19D29,   // 丸めなし
      sumD53D56,   // 丸めなし
      tempCost,    // 丸めなし
      sqm,         // 丸めなし
      base         // 丸めなし
    }
  };
}

// ===== 画面反映補助 =====
export async function applyInteriorTotalToCard(
  propertyId,
  outputSelector = '[data-key="interior"] .spot-value',
  options = { roundDisplay: true, digits: 2 } // roundDisplay:false で小数表示
) {
  const { totalK, breakdown } = await calcInteriorTotalK(propertyId);

  const out = document.querySelector(outputSelector);
  if (out) {
    if (options.roundDisplay) {
      out.textContent = Math.round(totalK).toLocaleString("ja-JP");
    } else {
      out.textContent = totalK.toLocaleString("ja-JP", {
        minimumFractionDigits: options.digits,
        maximumFractionDigits: options.digits
      });
    }
  }

  console.log("[interior total] k=", totalK, breakdown);
  return { totalK, breakdown }; // 返却値は丸めなし
}
