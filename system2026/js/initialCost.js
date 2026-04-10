// ./js/initialCost.js
// ===== Firebase 初期化 =====
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.4/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js";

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

// initialCost.js の上部あたり 「現在物件ID」を1か所で管理する
let CURRENT_SPOT_ID = "";

// これだけを真実のIDにする
export function setCurrentSpotId(spotId) {
  CURRENT_SPOT_ID = String(spotId || "").trim();
  if (CURRENT_SPOT_ID) localStorage.setItem("currentSpotId", CURRENT_SPOT_ID);
}

export function getCurrentSpotId() {
  return (
    CURRENT_SPOT_ID ||
    (localStorage.getItem("currentSpotId") || "").trim() ||
    (document.getElementById("disp_spot_name")?.textContent || "").trim() ||
    ""
  );
}


function lockAmountInput(el) {
  if (!el) return;
  el.readOnly = true;                 // 入力不可
  el.setAttribute("aria-readonly", "true");
  el.style.pointerEvents = "none";    // マウス操作も不可
  el.style.backgroundColor = "#f5f5f5";
}


// 物件ID解決（spotsのdoc id）
function resolveSpotDocId(explicitDocId) {
  // 1) 引数最優先（今回の呼び出しで明示されたID）
  if (explicitDocId && String(explicitDocId).trim()) {
    return String(explicitDocId).trim();
  }

  // 2) 単一の真実ソース
  const cur = getCurrentSpotId();
  if (cur) return cur;

  return "";
}


// 面積取得を置換
async function getSpotArea(propertyId) {
  const docId = resolveSpotDocId(propertyId);
  if (!docId) return { docId: "", tsubo: NaN, sqm: NaN };

  const spotRef = doc(db, "spots", docId);
  const spotSnap = await getDoc(spotRef);
  if (!spotSnap.exists()) return { docId, tsubo: NaN, sqm: NaN };

  const sd = spotSnap.data() || {};

  // ㎡は直接値を優先
  const rawSqm =
    sd.contractSqm ??
    sd.contractAreaSqm ??
    sd.sqm ??
    sd["契約面積（㎡）"] ??
    sd["契約面積㎡"];

  // 坪はフォールバック
  const rawTsubo =
    sd.contractTsubo ??
    sd.contractAreaTsubo ??
    sd.tsubo ??
    sd["契約面積"] ??
    sd["契約面積（坪）"];

  const sqmDirect = toNumberSafe(rawSqm);
  const tsubo = toNumberSafe(rawTsubo);
  const sqm = Number.isFinite(sqmDirect)
    ? sqmDirect
    : (Number.isFinite(tsubo) ? tsubo * 3.305785123966942 : NaN);

  return { docId, tsubo, sqm };
}


/**
 * typeLabel から construction金額を計算
 * - 基本: 一式金額 + (㎡単価 × ㎡) + (坪単価 × 坪)
 * - 条件一致する「タイプ」系行を合算
 * - #typeAmountDisplay に反映
 */
export async function renderTypeAmountFromConstruction(typeLabel, propertyDocId) {
  const amountEl = document.getElementById("typeAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    // ① spots/{物件ID} から坪/㎡取得
    const docId = resolveSpotDocId(propertyDocId);
    let tsubo = NaN;
    let sqm = NaN;

    if (docId) {
      const spotRef = doc(db, "spots", docId);
      const spotSnap = await getDoc(spotRef);

      if (spotSnap.exists()) {
        const sd = spotSnap.data() || {};

        // 坪候補
        const rawTsubo =
          sd.contractTsubo ??
          sd.contractAreaTsubo ??
          sd.tsubo ??
          sd["契約面積"] ??
          sd["契約面積（坪）"];

        // ㎡候補（もし直接持っているなら優先）
        const rawSqm =
          sd.contractSqm ??
          sd.contractAreaSqm ??
          sd.sqm ??
          sd["契約面積（㎡）"];

        tsubo = toNumberSafe(rawTsubo);
        const sqmDirect = toNumberSafe(rawSqm);

        if (Number.isFinite(sqmDirect)) {
          sqm = sqmDirect;
        } else if (Number.isFinite(tsubo)) {
          // 1坪 = 3.305785123966942 ㎡
          sqm = tsubo * 3.305785123966942;
        }
      } else {
        console.warn("[construction] spots が存在しません:", docId);
      }
    } else {
      console.warn("[construction] propertyDocId が解決できません");
    }

    // ② construction 取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      console.warn("[construction] settings/construction が存在しません");
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const condNorm = normalizeText(typeLabel);

    let total = 0;
    let hitCount = 0;

    for (const row of rows) {
      const item = normalizeText(row["項目"]);
      const cond = normalizeText(row["条件"]);
      const group = normalizeText(row["カテゴリ"] ?? row["分類"] ?? row["大項目"] ?? "");

      // 条件一致は必須
      if (cond !== condNorm) continue;

      // 「タイプ」系かどうか（項目名ゆれ耐性）
      const isTypeRow =
        item.includes("タイプ") ||
        item.includes("排水") ||
        item.includes("タイル") ||
        item.includes("電気設備") ||
        group.includes("排水・タイル、電気設備");

      if (!isTypeRow) continue;

      const lump = toNumberSafe(row["一式金額"]);
      const unitSqm = toNumberSafe(row["㎡単価"]);
      const unitTsubo = toNumberSafe(row["坪単価"]);

      let part = 0;
      if (Number.isFinite(lump)) part += lump;
      if (Number.isFinite(unitSqm) && Number.isFinite(sqm)) part += unitSqm * sqm;
      if (Number.isFinite(unitTsubo) && Number.isFinite(tsubo)) part += unitTsubo * tsubo;

      // 何も取れない行は無視
      if (part !== 0 || Number.isFinite(lump) || Number.isFinite(unitSqm) || Number.isFinite(unitTsubo)) {
        total += part;
        hitCount++;
      }
    }

    // フォールバック：key名にも項目語が入っているケース
    if (hitCount === 0) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        if (cond !== condNorm) continue;

        const isTypeKey =
          key.includes("タイプ") ||
          key.includes("排水") ||
          key.includes("タイル") ||
          key.includes("電気設備");

        if (!isTypeKey) continue;

        const lump = toNumberSafe(row?.["一式金額"]);
        const unitSqm = toNumberSafe(row?.["㎡単価"]);
        const unitTsubo = toNumberSafe(row?.["坪単価"]);

        let part = 0;
        if (Number.isFinite(lump)) part += lump;
        if (Number.isFinite(unitSqm) && Number.isFinite(sqm)) part += unitSqm * sqm;
        if (Number.isFinite(unitTsubo) && Number.isFinite(tsubo)) part += unitTsubo * tsubo;

        total += part;
        hitCount++;
      }
    }

    if (hitCount === 0) {
      console.warn("[construction] 条件一致なし:", typeLabel, "docId=", docId);
      amountEl.value = "";
      return;
    }

    // ★丸めなし（小数点そのまま表示）
    amountEl.value = String(total);

    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderTypeAmountFromConstruction] error:", e);
  }
}

// ===== 共通 =====
// ===== Excel picker 安定化 =====
function setupExcelPicker() {
  const fileInput = document.getElementById("btnPickExcel");
  const fileInfo  = document.getElementById("excelFile");
  if (!fileInput) return;

  // 同じファイルを選び直した時にも change を発火させる
  fileInput.addEventListener("click", (e) => {
    // フォームの副作用回避
    e.stopPropagation();
    fileInput.value = "";
  });

  fileInput.addEventListener("change", async (e) => {
    e.preventDefault();
    e.stopPropagation();

    const file = e.target.files?.[0];
    if (!file) {
      if (fileInfo) fileInfo.textContent = "ファイルが選択されていません";
      return;
    }

    if (fileInfo) {
      fileInfo.textContent = `選択中: ${file.name} (${Math.round(file.size / 1024)} KB)`;
    }

    // ここで「リロード」は絶対しない
    // 既存のExcel取込処理がある場合はその関数を呼ぶ
    // 例: await handleExcelFile(file);
  });
}

// DOM準備後に1回だけ実行
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupExcelPicker, { once: true });
} else {
  setupExcelPicker();
}

function toNumberSafe(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;

  const s = String(v ?? "")
    .replace(/[，,]/g, "")
    .replace(/[ー−–―]/g, "-")
    .replace(/[０-９．－]/g, ch => {
      // 全角数字/記号 → 半角
      const map = { "．": ".", "－": "-" };
      if (map[ch]) return map[ch];
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    })
    .replace(/[^\d.\-]/g, "") // "坪" 等を除去
    .trim();

  if (!s) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function normalizeText(v) {
  return String(v ?? "")
    .normalize("NFKC")          // ← 互換文字を正規化（（）や全角英数など）
    .replace(/\u3000/g, " ")    // 全角スペース→半角
    .replace(/\s+/g, " ")       // 連続空白を1個
    .trim();
}

/**
 * spots/{spotId} の inout + bl を連結して select に表示
 * 例: inout="居抜", bl="フリスタ" => "居抜フリスタ"
 */
export async function renderSpotType(spotId) {
  const el = document.getElementById("typeDisplay");
  if (!el) return;

  try {
    const ref = doc(db, "spots", spotId);
    const snap = await getDoc(ref);

    let display = "未登録";
    if (snap.exists()) {
      const d = snap.data() || {};
      const inout = String(d.inout ?? "").trim();
      const bl = String(d.bl ?? "").trim();
      display = `${inout}${bl}`.trim() || "-";
    }

    el.innerHTML = "";
    const opt = document.createElement("option");
    opt.value = display;
    opt.textContent = display;
    opt.selected = true;
    el.appendChild(opt);

    // ★重要: spotIdを必ず渡す
    await renderTypeAmountFromConstruction(display, spotId);

    el.disabled = true;
    el.setAttribute("aria-readonly", "true");
    el.style.pointerEvents = "none";
    el.style.backgroundColor = "#f5f5f5";
  } catch (err) {
    console.error("[renderSpotType] spots読込エラー:", err);
    el.innerHTML = `<option>読込エラー</option>`;
    el.disabled = true;
  }
}

/**
 * 駐車場ステータス（駐車場有り/無し）に応じて
 * settings/construction.items(map) から金額を反映
 *
 * 優先: 項目="駐車場" かつ 条件=parkingLabel
 * 見つからない場合は key文字列フォールバック（"__駐車場__駐車場有り" など）
 */
/**
 * 駐車場合計を反映
 * 合計 = 一式金額 + (1台単価 × parkingCount)
 *
 * @param {string} parkingLabel - "駐車場有り" / "駐車場無し"
 * @param {string} propertyId   - spots のドキュメントID（例: 国分寺市富士本2-5-3）
 */
function getParkingCountFromSpotData(data = {}) {
  const candidates = [
    data.parkingCount,
    data.parkingSpaces,
    data.parking,
    data["駐車場(台)"],
    data["駐車場（台）"],
    data["駐車台数"],
    data.parking_count
  ];

  for (const v of candidates) {
    const n = toNumberSafe(v);
    if (Number.isFinite(n)) return n;
  }

  return NaN;
}

function getParkingCountFromUi() {
  const candidates = [
    document.getElementById("disp_parking")?.textContent,
    document.getElementById("disp_parking")?.value,
    document.getElementById("parkingCount")?.value,
    document.getElementById("parkingSpaces")?.value
  ];

  for (const v of candidates) {
    const n = toNumberSafe(v);
    if (Number.isFinite(n)) return n;
  }

  return NaN;
}

export async function renderParkingAmountFromConstruction(parkingLabel, propertyId, explicitParkingCount = NaN) {
  const amountEl = document.getElementById("parkingAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(parkingLabel);

    if (labelNorm === "駐車場無し") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    const spotId =
      (propertyId && String(propertyId).trim()) ||
      (localStorage.getItem("currentSpotId") || "").trim() ||
      (document.getElementById("disp_spot_name")?.textContent || "").trim();

    let parkingCount = Number.isFinite(explicitParkingCount) ? explicitParkingCount : NaN;

    if (!Number.isFinite(parkingCount) && spotId) {
      const spotRef = doc(db, "spots", spotId);
      const spotSnap = await getDoc(spotRef);

      if (spotSnap.exists()) {
        const sd = spotSnap.data() || {};
        parkingCount = getParkingCountFromSpotData(sd);
      } else {
        console.warn("[construction] spots が存在しません:", spotId);
      }
    }

    if (!Number.isFinite(parkingCount)) {
      parkingCount = getParkingCountFromUi();
    }

    if (!Number.isFinite(parkingCount)) {
      parkingCount = 0;
    }

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      console.warn("[construction] settings/construction が存在しません");
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      return cond === labelNorm && item.includes("駐車場");
    });

    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        if (cond !== labelNorm) continue;
        if (key.includes("駐車場")) {
          hit = row;
          break;
        }
      }
    }

    if (!hit) {
      console.warn("[construction] 駐車場 条件一致なし:", parkingLabel);
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    const lump = toNumberSafe(hit["一式金額"]);
    const perUnit = toNumberSafe(hit["1台単価"]);

    let total = 0;
    if (Number.isFinite(lump)) total += lump;
    if (Number.isFinite(perUnit) && Number.isFinite(parkingCount)) {
      total += perUnit * parkingCount;
    }

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderParkingAmountFromConstruction] error:", e);
  }
}


/**
 * spots/{spotId}.parkingCount から駐車場ステータス表示
 * >0: 駐車場有り / それ以外: 駐車場無し
 */
export async function renderParkingStatus(spotId) {
  const el = document.getElementById("parkingStatus");
  if (!el) return;

  try {
    const resolvedSpotId =
      (spotId && String(spotId).trim()) ||
      (localStorage.getItem("currentSpotId") || "").trim() ||
      (document.getElementById("disp_spot_name")?.textContent || "").trim();

    let parkingCount = NaN;

    if (resolvedSpotId) {
      const ref = doc(db, "spots", resolvedSpotId);
      const snap = await getDoc(ref);

      if (snap.exists()) {
        const d = snap.data() || {};
        parkingCount = getParkingCountFromSpotData(d);
      }
    }

    // Firestore未反映やキーゆれ時のUIフォールバック
    if (!Number.isFinite(parkingCount)) {
      parkingCount = getParkingCountFromUi();
    }

    const label = Number.isFinite(parkingCount) && parkingCount > 0
      ? "駐車場有り"
      : "駐車場無し";

    el.innerHTML = "";
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    opt.selected = true;
    el.appendChild(opt);

    await renderParkingAmountFromConstruction(label, resolvedSpotId, parkingCount);

    el.disabled = true;
    el.setAttribute("aria-readonly", "true");
    el.style.pointerEvents = "none";
    el.style.backgroundColor = "#f5f5f5";
  } catch (err) {
    console.error("[renderParkingStatus] 読込エラー:", err);
    el.innerHTML = "<option>読込エラー</option>";
    el.disabled = true;
  }
}

/** freezer-sheets の値を表示ラベルへ */
function freezerSheetsToLabel(v) {
  const s = String(v ?? "").trim();
  switch (s) {
    case "9":  return "9枚";
    case "15": return "15枚";
    case "18": return "18枚";
    case "24": return "24枚+冷凍プレハブ";
    default:   return "-";
  }
}

/**
 * 冷凍枚数ラベル（例: 15枚）に対応する construction金額を反映
 * settings/construction.items は map 前提
 */
export async function renderFreezerAmountFromConstruction(freezerLabel) {
  const amountEl = document.getElementById("freezerAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const condNorm = normalizeText(freezerLabel);

    // ★ 未登録・空・不明は検索しない
    if (!condNorm || condNorm === "未登録" || condNorm === "-" || condNorm === "選んでください") {
      amountEl.value = "";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) return;

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    let hit = rows.find((row) => {
      const item = normalizeText(row["項目"]);
      const cond = normalizeText(row["条件"]);
      return item.includes("冷凍") && cond === condNorm;
    });

    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        if (cond !== condNorm) continue;
        if (key.includes("冷凍")) {
          hit = row;
          break;
        }
      }
    }

    if (!hit) {
      console.warn("[construction] 冷凍枚数 条件一致なし:", freezerLabel);
      amountEl.value = "";
      return;
    }

    const amount = toNumberSafe(hit["一式金額"]);
    if (Number.isFinite(amount)) {
      amountEl.value = String(Math.round(amount));
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
    }
  } catch (e) {
    console.error("[renderFreezerAmountFromConstruction] error:", e);
  }
}

/**
 * forms/{formDocId}.inputs["freezer-sheets"] を表示し、
 * あわせて construction から金額反映
 */
export async function renderFreezerSheetsByFormDocId(formDocId) {
  const el = document.getElementById("freezerSheetsDisplay");
  if (!el) return;

  try {
    const ref = doc(db, "forms", formDocId);
    const snap = await getDoc(ref);

    let label = "未登録";
    if (snap.exists()) {
      const data = snap.data() || {};
      const inputs = data.inputs || {};
      const val = inputs["freezer-sheets"];
      label = freezerSheetsToLabel(val);
    }

    el.innerHTML = "";
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    opt.selected = true;
    el.appendChild(opt);

    // ★ 金額反映
    await renderFreezerAmountFromConstruction(label);

    el.disabled = true;
    el.setAttribute("aria-readonly", "true");
    el.style.pointerEvents = "none";
    el.style.backgroundColor = "#f5f5f5";
  } catch (e) {
    console.error("[renderFreezerSheetsByFormDocId] error:", e);
    el.innerHTML = "<option>読込エラー</option>";
    el.disabled = true;
  }
}

/**
 * spotId から forms の最新1件を探して freezer-sheets を表示
 * （formsに spotId フィールドがある前提）
 */
export async function renderFreezerSheetsBySpotId(spotId) {
  const el = document.getElementById("freezerSheetsDisplay");
  if (!el) return;

  try {
    // 例: forms の各docに spotId, updatedAt(Timestamp) がある想定
    const q = query(
      collection(db, "forms"),
      where("spotId", "==", spotId),
      orderBy("updatedAt", "desc"),
      limit(1)
    );
    const qs = await getDocs(q);

    let label = "未登録";
    if (!qs.empty) {
      const d = qs.docs[0].data() || {};
      const inputs = d.inputs || {};
      const val = inputs["freezer-sheets"];
      label = freezerSheetsToLabel(val);
    }

    el.innerHTML = "";
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    opt.selected = true;
    el.appendChild(opt);

    el.disabled = true;
    el.style.pointerEvents = "none";
    el.style.backgroundColor = "#f5f5f5";
  } catch (e) {
    console.error("[renderFreezerSheetsBySpotId] error:", e);
    el.innerHTML = "<option>読込エラー</option>";
    el.disabled = true;
  }
}

export async function renderHandoverAmountFromConstruction(handoverLabel) {
  const amountEl = document.getElementById("handoverAmountDisplay");
  if (!amountEl) {
    console.warn("[handover] #handoverAmountDisplay が見つかりません");
    return;
  }

  lockAmountInput(amountEl);

  try {
    const condNorm = normalizeText(handoverLabel);

    // ★ 未登録・空・不明は検索しない
    if (!condNorm || condNorm === "未登録" || condNorm === "-" || condNorm === "選択してください") {
      amountEl.value = "";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) return;

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    let hit = rows.find((row) => {
      const item = normalizeText(row["項目"]);
      const cond = normalizeText(row["条件"]);
      const isHandoverItem =
        item.includes("明渡") || item.includes("引き渡し") || item.includes("引渡");
      return isHandoverItem && cond === condNorm;
    });

    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        const isHandoverKey =
          key.includes("明渡") || key.includes("引き渡し") || key.includes("引渡");
        if (!isHandoverKey) continue;
        if (cond !== condNorm) continue;
        hit = row;
        break;
      }
    }

    if (!hit) {
      console.warn("[construction] 明渡し 条件一致なし:", handoverLabel);
      amountEl.value = "";
      return;
    }

    const amount = toNumberSafe(hit["一式金額"]);
    if (Number.isFinite(amount)) {
      amountEl.value = String(Math.round(amount));
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      console.warn("[construction] 明渡し 一式金額が数値でない:", hit);
    }
  } catch (e) {
    console.error("[renderHandoverAmountFromConstruction] error:", e);
  }
}

/** handover-condition の値を表示ラベルへ */
function handoverConditionToLabel(v) {
  const s = String(v ?? "").trim();
  switch (s) {
    case "スケルトン":
    case "動産撤去":
    case "事務所・その他":
      return s;
    default:
      return "-";
  }
}

/**
 * forms/{formDocId}.inputs["handover-condition"] を表示
 */
export async function renderHandoverConditionByFormDocId(formDocId) {
  const el = document.getElementById("handoverConditionDisplay");
  if (!el) return;

  try {
    const ref = doc(db, "forms", formDocId);
    const snap = await getDoc(ref);

    let label = "未登録";
    if (snap.exists()) {
      const data = snap.data() || {};
      const inputs = data.inputs || {};
      const val = inputs["handover-condition"];
      label = handoverConditionToLabel(val);
    }

    el.innerHTML = "";
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    opt.selected = true;
    el.appendChild(opt);

    el.disabled = true;
    el.setAttribute("aria-readonly", "true");
    el.style.pointerEvents = "none";
    el.style.backgroundColor = "#f5f5f5";
  } catch (e) {
    console.error("[renderHandoverConditionByFormDocId] error:", e);
    el.innerHTML = "<option>読込エラー</option>";
    el.disabled = true;
  }
}

// =========================
// 引き渡し状態（delivery）
// =========================
const DELIVERY_OPTIONS = [
  "スケルトン（事前解体無し）",
  "WC等、小規模解体",
  "先行解体",
  "現状 事務所仕様",
  "現状 飲食等（間仕切多）"
];

/** spots/{propertyId} から㎡を計算（㎡ = 坪 * 400 / 121） */
async function getSpotSquareMeter(propertyId) {
  const docId = resolveSpotDocId(propertyId);
  if (!docId) return 0;

  const spotRef = doc(db, "spots", docId);
  const spotSnap = await getDoc(spotRef);
  if (!spotSnap.exists()) return 0;

  const sd = spotSnap.data() || {};
  const rawTsubo =
    sd.contractTsubo ??
    sd.contractAreaTsubo ??
    sd["契約面積"] ??
    sd["契約面積（坪）"] ??
    0;

  const tsubo = toNumberSafe(rawTsubo);
  if (!Number.isFinite(tsubo) || tsubo <= 0) return 0;

  return (tsubo * 400) / 121;
}

/** 引き渡し状態selectを5択で初期化 */
export function initDeliveryStatusSelect(defaultValue = "スケルトン（事前解体無し）") {
  const sel = document.getElementById("deliveryStatusDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  DELIVERY_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  // 編集可にするなら false、固定表示にするなら true
  sel.disabled = false;
}

/**
 * 引き渡し金額を計算して反映
 * ルール:
 * - スケルトン（事前解体無し）: 0
 * - WC等、小規模解体: 一式金額のみ
 * - 先行解体: 0
 * - 現状 事務所仕様: ㎡単価 × ㎡
 * - 現状 飲食等（間仕切多）: ㎡単価 × ㎡
 */
export async function renderDeliveryAmountFromConstruction(deliveryLabel, propertyId) {
  const amountEl = document.getElementById("deliveryAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const resolvedDocId = resolveSpotDocId(propertyId);
    const { docId, sqm, tsubo } = await getSpotArea(propertyId);

    const rawLabelNorm = normalizeText(deliveryLabel);
    const canonicalMap = new Map([
      ["スケルトン（事前解体無し）", "スケルトン（事前解体無し）"],
      ["スケルトン(事前解体無し)", "スケルトン（事前解体無し）"],
      ["wc等、小規模解体", "WC等、小規模解体"],
      ["ＷＣ等、小規模解体", "WC等、小規模解体"],
      ["先行解体", "先行解体"],
      ["現状 事務所仕様", "現状 事務所仕様"],
      ["現状事務所仕様", "現状 事務所仕様"],
      ["現状 飲食等（間仕切多）", "現状 飲食等（間仕切多）"],
      ["現状 飲食等(間仕切多)", "現状 飲食等（間仕切多）"],
      ["現状飲食等（間仕切多）", "現状 飲食等（間仕切多）"],
      ["現状飲食等(間仕切多)", "現状 飲食等（間仕切多）"]
    ]);
    const labelNorm = canonicalMap.get(rawLabelNorm) || rawLabelNorm;

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const isDeliveryItem = (item) => {
      const s = normalizeText(item);
      return (
        s.includes("引き渡し状態") || s.includes("引渡し状態") || s.includes("明渡し状態") ||
        s.includes("引き渡し") || s.includes("引渡し") || s.includes("明渡し")
      );
    };

    const normalizeCond = (c) => canonicalMap.get(normalizeText(c)) || normalizeText(c);

    let hit = rows.find((row) => {
      const item = row["項目"];
      const cond = row["条件"];
      return isDeliveryItem(item) && normalizeCond(cond) === labelNorm;
    });

    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeCond(row?.["条件"]);
        const isDeliveryKey =
          key.includes("引き渡し状態") || key.includes("引渡し状態") || key.includes("明渡し状態") ||
          key.includes("引き渡し") || key.includes("引渡し") || key.includes("明渡し");
        if (isDeliveryKey && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const unitSqm = toNumberSafe(hit?.["㎡単価"]);

    let total = 0;
    if (labelNorm === "スケルトン（事前解体無し）" || labelNorm === "先行解体") {
      total = 0;
    } else if (labelNorm === "WC等、小規模解体") {
      total = Number.isFinite(lump) ? lump : 0;
    } else if (labelNorm === "現状 事務所仕様" || labelNorm === "現状 飲食等（間仕切多）") {
      total = (Number.isFinite(unitSqm) && Number.isFinite(sqm)) ? (unitSqm * sqm) : 0;
    }

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderDeliveryAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}



/** select変更時に金額再計算するバインド */
export function bindDeliveryStatusChange() {
  const sel = document.getElementById("deliveryStatusDisplay");
  if (!sel) return;

  // 二重バインド防止
  if (sel.__deliveryBound) return;
  sel.__deliveryBound = true;

  sel.addEventListener("change", async () => {
    const latestSpotId = getCurrentSpotId(); // ← 毎回最新を取得
    await renderDeliveryAmountFromConstruction(sel.value, latestSpotId);
  });
}


/** 初期化（delivery select の option を必ず生成） */
function setupDeliveryUiOnce(explicitPropertyId) {
  const sel = document.getElementById("deliveryStatusDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initDeliveryStatusSelect("スケルトン（事前解体無し）");
  }

  // 常に最新の物件IDを返す関数を渡す
  const getPid = () => resolveSpotDocId(explicitPropertyId);

  bindDeliveryStatusChange(getPid);

  // 初期計算にも必ずpidを渡す
  renderDeliveryAmountFromConstruction(
    sel.value || "スケルトン（事前解体無し）",
    getCurrentSpotId()
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupDeliveryUiOnce, { once: true });
} else {
  setupDeliveryUiOnce();
}

// =========================
// アスベスト対応（asbestos）
// =========================
const ASBESTOS_OPTIONS = [
  "対応不要",
  "封じ込め",
  "解体撤去"
];

/** アスベスト対応selectを初期化 */
export function initAsbestosStatusSelect(defaultValue = "対応不要") {
  const sel = document.getElementById("asbestosStatusDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  ASBESTOS_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  // 必要に応じて固定表示にするなら true
  sel.disabled = false;
}

/**
 * アスベスト金額を計算して反映
 * ルール:
 * - 対応不要: 0
 * - 封じ込め: 一式金額のみ
 * - 解体撤去: 一式金額のみ
 */
export async function renderAsbestosAmountFromConstruction(asbestosLabel) {
  const amountEl = document.getElementById("asbestosAmountDisplay");
  if (!amountEl) return 0;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(asbestosLabel);

    // 1) 対応不要は常に0
    if (labelNorm === "対応不要") {
      amountEl.value = "0";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return 0;
    }

    // 2) construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return 0;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 3) アスベスト系行を検索（項目・条件）
    let hit = rows.find((row) => {
      const item = normalizeText(row["項目"]);
      const cond = normalizeText(row["条件"]);
      const isAsbestosItem = item.includes("アスベスト");
      return isAsbestosItem && cond === labelNorm;
    });

    // 4) keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        const isAsbestosKey = key.includes("アスベスト");
        if (isAsbestosKey && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    // 5) 封じ込め/解体撤去は一式金額のみ
    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
    return total;
  } catch (e) {
    console.error("[renderAsbestosAmountFromConstruction] error:", e);
    amountEl.value = "0";
    return 0;
  }
}

/** select変更時に金額再計算 */
export function bindAsbestosStatusChange() {
  const sel = document.getElementById("asbestosStatusDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderAsbestosAmountFromConstruction(sel.value);
  });
}

/** 初期化 */
function setupAsbestosUiOnce() {
  const sel = document.getElementById("asbestosStatusDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initAsbestosStatusSelect("対応不要");
  }
  bindAsbestosStatusChange();
  renderAsbestosAmountFromConstruction(sel.value || "対応不要");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupAsbestosUiOnce, { once: true });
} else {
  setupAsbestosUiOnce();
}

// =========================
// 用途の問題（usage issue）
// =========================
const USAGE_ISSUE_OPTIONS = [
  "既存物販（問題なし）",
  "用途変更必要",
  "用途変更不可"
];

/** 用途の問題selectを初期化 */
export function initUsageIssueSelect(defaultValue = "既存物販（問題なし）") {
  const sel = document.getElementById("usageIssueDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  USAGE_ISSUE_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  // 固定表示にする場合は true
  sel.disabled = false;
}

/**
 * 用途の問題 金額反映
 * ルール:
 * - 既存物販（問題なし）: 0
 * - 用途変更必要: 一式金額のみ
 * - 用途変更不可: 0
 */
export async function renderUsageIssueAmountFromConstruction(usageLabel) {
  const amountEl = document.getElementById("usageIssueAmountDisplay");
  if (!amountEl) return 0;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(usageLabel);

    // 0固定ルール
    if (
      labelNorm === "既存物販（問題なし）" ||
      labelNorm === "用途変更不可"
    ) {
      amountEl.value = "0";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return 0;
    }

    // construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return 0;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 「用途」系の行で条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      const isUsageItem = item.includes("用途");
      return isUsageItem && cond === labelNorm;
    });

    // keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        const isUsageKey = key.includes("用途");
        if (isUsageKey && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    // 用途変更必要は一式金額のみ
    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));

    return total;
  } catch (e) {
    console.error("[renderUsageIssueAmountFromConstruction] error:", e);
    amountEl.value = "0";
    return 0;
  }
}

/** select変更時に再計算 */
export function bindUsageIssueChange() {
  const sel = document.getElementById("usageIssueDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderUsageIssueAmountFromConstruction(sel.value);
  });
}

/** 初期セットアップ */
function setupUsageIssueUiOnce() {
  const sel = document.getElementById("usageIssueDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initUsageIssueSelect("既存物販（問題なし）");
  }
  bindUsageIssueChange();
  renderUsageIssueAmountFromConstruction(sel.value || "既存物販（問題なし）");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupUsageIssueUiOnce, { once: true });
} else {
  setupUsageIssueUiOnce();
}

// =========================
// ②仮設：敷地状況（site condition）
// =========================
const SITE_CONDITION_OPTIONS = [
  "都心、国道沿い",
  "国道沿い・バス通り",
  "上記以外の道路",
  "駐車場等、搬入場所あり"
];

/** 敷地状況selectを初期化 */
export function initSiteConditionSelect(defaultValue = "上記以外の道路") {
  const sel = document.getElementById("siteConditionDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  SITE_CONDITION_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  // 固定表示にしたいなら true
  sel.disabled = false;
}

/**
 * 敷地状況の金額反映
 * ルール:
 * - 都心、国道沿い: 一式金額のみ
 * - 国道沿い・バス通り: 一式金額のみ
 * - 上記以外の道路: 一式金額のみ
 * - 駐車場等、搬入場所あり: 0
 */
export async function renderSiteConditionAmountFromConstruction(siteLabel) {
  const amountEl = document.getElementById("siteConditionAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(siteLabel);

    // 0固定ルール
    if (labelNorm === "駐車場等、搬入場所あり") {
      amountEl.value = "0";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    // construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 項目が「敷地状況」系で条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      const isSiteItem = item.includes("敷地状況");
      return isSiteItem && cond === labelNorm;
    });

    // keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        if (key.includes("敷地状況") && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderSiteConditionAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** select変更時に再計算 */
export function bindSiteConditionChange() {
  const sel = document.getElementById("siteConditionDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderSiteConditionAmountFromConstruction(sel.value);
  });
}

/** 初期セットアップ */
function setupSiteConditionUiOnce() {
  const sel = document.getElementById("siteConditionDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initSiteConditionSelect("上記以外の道路");
  }
  bindSiteConditionChange();
  renderSiteConditionAmountFromConstruction(sel.value || "上記以外の道路");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupSiteConditionUiOnce, { once: true });
} else {
  setupSiteConditionUiOnce();
}

// =========================
// ②サッシ工事：出入口・フロントサッシ
// =========================
const ENTRANCE_SASH_OPTIONS = [
  "新築既存利用",
  "既存利用",
  "新規自動ドア",
  "シャッター等新規ワイド～6ｍ",
  "シャッター等新規ワイド6～12ｍ"
];

/** 出入口・フロントサッシselect初期化 */
export function initEntranceSashSelect(defaultValue = "新規自動ドア") {
  const sel = document.getElementById("entranceSashDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  ENTRANCE_SASH_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  // 固定表示にするなら true
  sel.disabled = false;
}

/**
 * 出入口・フロントサッシ金額反映（全て一式金額のみ）
 */
export async function renderEntranceSashAmountFromConstruction(sashLabel) {
  const amountEl = document.getElementById("entranceSashAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(sashLabel);

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 項目と条件で一致検索
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      const isTargetItem =
        item.includes("出入口") ||
        item.includes("フロントサッシ") ||
        item.includes("サッシ工事");
      return isTargetItem && cond === labelNorm;
    });

    // keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        const isTargetKey =
          key.includes("出入口") ||
          key.includes("フロントサッシ") ||
          key.includes("サッシ工事");
        if (isTargetKey && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderEntranceSashAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時の再計算バインド */
export function bindEntranceSashChange() {
  const sel = document.getElementById("entranceSashDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderEntranceSashAmountFromConstruction(sel.value);
  });
}

/** 初期セットアップ */
function setupEntranceSashUiOnce() {
  const sel = document.getElementById("entranceSashDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initEntranceSashSelect("新規自動ドア");
  }
  bindEntranceSashChange();
  renderEntranceSashAmountFromConstruction(sel.value || "新規自動ドア");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupEntranceSashUiOnce, { once: true });
} else {
  setupEntranceSashUiOnce();
}

// =========================
// ②解体：サッシ解体
// =========================
const SASH_DEMOLITION_OPTIONS = [
  "サッシ解体無し",
  "サッシ解体有り",
  "フロント外壁込み解体"
];

/** サッシ解体select初期化 */
export function initSashDemolitionSelect(defaultValue = "サッシ解体無し") {
  const sel = document.getElementById("sashDemolitionDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  SASH_DEMOLITION_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示なら true
}

/**
 * サッシ解体金額を反映
 * - サッシ解体無し: 0
 * - サッシ解体有り: 一式金額のみ
 * - フロント外壁込み解体: 一式金額のみ
 */
export async function renderSashDemolitionAmountFromConstruction(sashDemoLabel) {
  const amountEl = document.getElementById("sashDemolitionAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(sashDemoLabel);

    // 0固定条件
    if (labelNorm === "サッシ解体無し") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 1) 項目・条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      const isTargetItem =
        item.includes("サッシ解体") ||
        item.includes("解体");
      return isTargetItem && cond === labelNorm;
    });

    // 2) keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        const isTargetKey =
          key.includes("サッシ解体") ||
          key.includes("フロント外壁込み解体") ||
          key.includes("解体");
        if (isTargetKey && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderSashDemolitionAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時再計算 */
export function bindSashDemolitionChange() {
  const sel = document.getElementById("sashDemolitionDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderSashDemolitionAmountFromConstruction(sel.value);
  });
}

/** 初期セットアップ */
function setupSashDemolitionUiOnce() {
  const sel = document.getElementById("sashDemolitionDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initSashDemolitionSelect("サッシ解体無し");
  }
  bindSashDemolitionChange();
  renderSashDemolitionAmountFromConstruction(sel.value || "サッシ解体無し");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupSashDemolitionUiOnce, { once: true });
} else {
  setupSashDemolitionUiOnce();
}

// =========================
// 共通: ラベル正規化ヘルパー（追加）
// =========================
function canonicalizeLabel(raw, dict) {
  const n = normalizeText(raw);
  return dict.get(n) || n;
}

// construction行検索の共通（追加）
function findConstructionRow(itemsMap, {
  itemKeywords = [],
  keyKeywords = [],
  condNorm = "",
  categoryKeywords = []
}) {
  const rows = Object.values(itemsMap || {}).filter(v => v && typeof v === "object");

  const hasKw = (s, kws) => kws.some(k => s.includes(k));

  // 1) row本体検索
  let hit = rows.find((row) => {
    const item = normalizeText(row?.["項目"]);
    const cond = normalizeText(row?.["条件"]);
    const cat  = normalizeText(row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? row?.["大項目"] ?? "");

    const itemOk = itemKeywords.length ? hasKw(item, itemKeywords) : true;
    const catOk  = categoryKeywords.length ? hasKw(cat, categoryKeywords) : true;

    return itemOk && catOk && cond === condNorm;
  });
  if (hit) return hit;

  // 2) keyフォールバック
  for (const [k, row] of Object.entries(itemsMap || {})) {
    const key  = normalizeText(k);
    const cond = normalizeText(row?.["条件"]);
    if (cond !== condNorm) continue;

    const keyOk = keyKeywords.length ? hasKw(key, keyKeywords) : true;
    if (!keyOk) continue;

    return row;
  }

  return null;
}

// =========================
// ②土間工事：床下がり
// =========================
const FLOOR_DROP_OPTIONS = [
  "無し・不明",
  "～150",
  "～300"
];

const FLOOR_DROP_CANON = new Map([
  ["無し・不明", "無し・不明"],
  ["なし・不明", "無し・不明"],
  ["なし", "無し・不明"],

  ["～150", "～150"],
  ["~150", "～150"],
  ["-150", "～150"],
  ["150", "～150"],

  ["～300", "～300"],
  ["~300", "～300"],
  ["-300", "～300"],
  ["300", "～300"],
]);

/** 床下がりselect初期化 */
export function initFloorDropSelect(defaultValue = "無し・不明") {
  const sel = document.getElementById("floorDropDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  FLOOR_DROP_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false;
}

/**
 * 床下がり金額を反映
 * - 無し・不明: 0
 * - ～150/～300: 一式金額 + ㎡単価×㎡
 */
export async function renderFloorDropAmountFromConstruction(floorDropLabel, propertyId) {
  const amountEl = document.getElementById("floorDropAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const resolvedDocId = resolveSpotDocId(propertyId);
    const labelNorm = canonicalizeLabel(floorDropLabel, FLOOR_DROP_CANON);

    // 0固定
    if (labelNorm === "無し・不明") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    const sqm = await getSpotSquareMeter(resolvedDocId);

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};

    // ---- ①まずは通常検索（キーワード強化版）----
    let hit = findConstructionRow(itemsMap, {
      itemKeywords: ["土間工事", "土間", "飲食対応"],
      keyKeywords:  ["土間工事", "土間", "飲食対応", "土間工事・飲食対応等"],
      condNorm: labelNorm,
      categoryKeywords: ["②内装", "内装"]
    });

    // ---- ②フォールバック：キー文字列を直接走査して拾う----
    // 想定キー: "②内装__土間工事・飲食対応等__～300"
    if (!hit) {
      const entries = Object.entries(itemsMap);
      const found = entries.find(([k, v]) => {
        const key = String(k || "");
        const item = String(v?.["項目"] || "");
        const cond = canonicalizeLabel(v?.["条件"], FLOOR_DROP_CANON);

        const categoryOk =
          key.includes("②内装") ||
          String(v?.["工事分類"] || "").includes("②内装") ||
          String(v?.["工事分類"] || "").includes("内装");

        const itemOk =
          key.includes("土間") ||
          key.includes("飲食対応") ||
          item.includes("土間") ||
          item.includes("飲食対応");

        const condOk = cond === labelNorm;

        return categoryOk && itemOk && condOk;
      });

      if (found) hit = found[1];
    }

    // ---- ③数値計算（NaN対策つき）----
    const lumpRaw = hit?.["一式金額"];
    const unitSqmRaw = hit?.["㎡単価"];

    const lump = toNumberSafe(lumpRaw);
    const unitSqm = toNumberSafe(unitSqmRaw);

    let total = 0;
    if (labelNorm === "～150" || labelNorm === "～300") {
      if (Number.isFinite(lump)) total += lump;
      if (Number.isFinite(unitSqm) && Number.isFinite(sqm)) total += unitSqm * sqm;
    }

    // 最終NaNガード
    if (!Number.isFinite(total)) total = 0;

    amountEl.value = String(total);
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderFloorDropAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}


/** 変更時に再計算（最新IDを毎回取得） */
export function bindFloorDropChange() {
  const sel = document.getElementById("floorDropDisplay");
  if (!sel) return;

  if (sel.__floorDropBound) return;
  sel.__floorDropBound = true;

  sel.addEventListener("change", async () => {
    await renderFloorDropAmountFromConstruction(sel.value, getCurrentSpotId());
  });
}

/** 初期セットアップ */
function setupFloorDropUiOnce() {
  const sel = document.getElementById("floorDropDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initFloorDropSelect("無し・不明");
  }
  bindFloorDropChange();
  renderFloorDropAmountFromConstruction(
    sel.value || "無し・不明",
    getCurrentSpotId()
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupFloorDropUiOnce, { once: true });
} else {
  setupFloorDropUiOnce();
}


// =========================
// ②防水
// =========================
const WATERPROOF_OPTIONS = [
  "地下有り",
  "地下無し"
];

const WATERPROOF_CANON = new Map([
  ["地下有り", "地下有り"],
  ["地下あり", "地下有り"],
  ["有り", "地下有り"],
  ["あり", "地下有り"],

  ["地下無し", "地下無し"],
  ["地下なし", "地下無し"],
  ["無し", "地下無し"],
  ["なし", "地下無し"],
]);

export function initWaterproofSelect(defaultValue = "地下無し") {
  const sel = document.getElementById("waterproofDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  WATERPROOF_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false;
}

export async function renderWaterproofAmountFromConstruction(waterproofLabel, propertyId) {
  const amountEl = document.getElementById("waterproofAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const resolvedDocId = resolveSpotDocId(propertyId);
    const labelNorm = canonicalizeLabel(waterproofLabel, WATERPROOF_CANON);

    if (labelNorm === "地下無し") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    const sqm = await getSpotSquareMeter(resolvedDocId);

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};

    const hit = findConstructionRow(itemsMap, {
      itemKeywords: ["防水"],
      keyKeywords: ["防水"],
      condNorm: labelNorm,
      categoryKeywords: ["②防水", "防水"]
    });

    const lump = toNumberSafe(hit?.["一式金額"]);
    const unitSqm = toNumberSafe(hit?.["㎡単価"]);

    let total = 0;
    if (labelNorm === "地下有り") {
      if (Number.isFinite(lump)) total += lump;
      if (Number.isFinite(unitSqm) && Number.isFinite(sqm)) total += unitSqm * sqm;
    }

    amountEl.value = String(total);
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderWaterproofAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時再計算（最新IDを毎回取得） */
export function bindWaterproofChange() {
  const sel = document.getElementById("waterproofDisplay");
  if (!sel) return;

  if (sel.__waterproofBound) return;
  sel.__waterproofBound = true;

  sel.addEventListener("change", async () => {
    await renderWaterproofAmountFromConstruction(sel.value, getCurrentSpotId());
  });
}

function setupWaterproofUiOnce() {
  const sel = document.getElementById("waterproofDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initWaterproofSelect("地下無し");
  }
  bindWaterproofChange();
  renderWaterproofAmountFromConstruction(
    sel.value || "地下無し",
    getCurrentSpotId()
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupWaterproofUiOnce, { once: true });
} else {
  setupWaterproofUiOnce();
}


// =========================
// ②内装 - 天井
// =========================
const CEILING_OPTIONS = [
  "天井新規・不明",
  "スケルトン天井、既存利用"
];

const CEILING_CANON = new Map([
  ["天井新規・不明", "天井新規・不明"],
  ["天井新規", "天井新規・不明"],
  ["天井新規不明", "天井新規・不明"],

  ["スケルトン天井、既存利用", "スケルトン天井、既存利用"],
  ["スケルトン天井,既存利用", "スケルトン天井、既存利用"],
  ["既存利用", "スケルトン天井、既存利用"],
]);

export function initCeilingSelect(defaultValue = "天井新規・不明") {
  const sel = document.getElementById("ceilingDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  CEILING_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false;
}

export async function renderCeilingAmountFromConstruction(ceilingLabel, propertyId) {
  const amountEl = document.getElementById("ceilingAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const resolvedDocId = resolveSpotDocId(propertyId);
    const labelNorm = canonicalizeLabel(ceilingLabel, CEILING_CANON);
    const sqm = await getSpotSquareMeter(resolvedDocId);

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};

    const hit = findConstructionRow(itemsMap, {
      itemKeywords: ["天井"],
      keyKeywords: ["天井"],
      condNorm: labelNorm,
      categoryKeywords: ["②内装", "内装"]
    });

    const lump = toNumberSafe(hit?.["一式金額"]);
    const unitSqm = toNumberSafe(hit?.["㎡単価"]);

    let total = 0;
    if (labelNorm === "天井新規・不明") {
      if (Number.isFinite(lump)) total += lump;
      if (Number.isFinite(unitSqm) && Number.isFinite(sqm)) total += unitSqm * sqm;
    } else if (labelNorm === "スケルトン天井、既存利用") {
      total = Number.isFinite(lump) ? lump : 0;
    }

    amountEl.value = String(total);
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderCeilingAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

export function bindCeilingChange() {
  const sel = document.getElementById("ceilingDisplay");
  if (!sel) return;

  if (sel.__ceilingBound) return;
  sel.__ceilingBound = true;

  sel.addEventListener("change", async () => {
    await renderCeilingAmountFromConstruction(sel.value, getCurrentSpotId());
  });
}

function setupCeilingUiOnce() {
  const sel = document.getElementById("ceilingDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initCeilingSelect("天井新規・不明");
  }
  bindCeilingChange();
  renderCeilingAmountFromConstruction(
    sel.value || "天井新規・不明",
    getCurrentSpotId()
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupCeilingUiOnce, { once: true });
} else {
  setupCeilingUiOnce();
}


// =========================
// ②内装 - 壁
// =========================
const WALL_OPTIONS = [
  "壁新規・不明",
  "既存利用"
];

const WALL_CANON = new Map([
  ["壁新規・不明", "壁新規・不明"],
  ["壁新規", "壁新規・不明"],
  ["壁新規不明", "壁新規・不明"],

  ["既存利用", "既存利用"],
]);

export function initWallSelect(defaultValue = "壁新規・不明") {
  const sel = document.getElementById("wallDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  WALL_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false;
}

export async function renderWallAmountFromConstruction(wallLabel, propertyId) {
  const amountEl = document.getElementById("wallAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const resolvedDocId = resolveSpotDocId(propertyId);
    const labelNorm = canonicalizeLabel(wallLabel, WALL_CANON);
    const sqm = await getSpotSquareMeter(resolvedDocId);

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};

    const hit = findConstructionRow(itemsMap, {
      itemKeywords: ["壁"],
      keyKeywords: ["壁"],
      condNorm: labelNorm,
      categoryKeywords: ["②内装", "内装"]
    });

    const lump = toNumberSafe(hit?.["一式金額"]);
    const unitSqm = toNumberSafe(hit?.["㎡単価"]);

    let total = 0;
    if (labelNorm === "壁新規・不明") {
      if (Number.isFinite(lump)) total += lump;
      if (Number.isFinite(unitSqm) && Number.isFinite(sqm)) total += unitSqm * sqm;
    } else if (labelNorm === "既存利用") {
      total = 0; // 仕様どおり
    }

    amountEl.value = String(total);
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderWallAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

export function bindWallChange() {
  const sel = document.getElementById("wallDisplay");
  if (!sel) return;

  if (sel.__wallBound) return;
  sel.__wallBound = true;

  sel.addEventListener("change", async () => {
    await renderWallAmountFromConstruction(sel.value, getCurrentSpotId());
  });
}

function setupWallUiOnce() {
  const sel = document.getElementById("wallDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initWallSelect("壁新規・不明");
  }
  bindWallChange();
  renderWallAmountFromConstruction(
    sel.value || "壁新規・不明",
    getCurrentSpotId()
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupWallUiOnce, { once: true });
} else {
  setupWallUiOnce();
}

// =========================
// ②内装 - 間仕切り工事
// =========================
const PARTITION_OPTIONS = [
  "(間仕切り)壁新規・不明",
  "(間仕切り)既存利用"
];

/** 間仕切りselect初期化 */
export function initPartitionSelect(defaultValue = "(間仕切り)壁新規・不明") {
  const sel = document.getElementById("partitionDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  PARTITION_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にしたい場合は true
}

/**
 * 間仕切り工事 金額反映
 * ルール:
 * - (間仕切り)壁新規・不明: 一式金額のみ
 * - (間仕切り)既存利用: 一式金額のみ
 */
export async function renderPartitionAmountFromConstruction(partitionLabel) {
  const amountEl = document.getElementById("partitionAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(partitionLabel);

    // construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return 0;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 1) 項目に「間仕切り」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      return item.includes("間仕切り") && cond === labelNorm;
    });

    // 2) keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        if (key.includes("間仕切り") && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));

    return total;

  } catch (e) {
    console.error("[renderPartitionAmountFromConstruction] error:", e);
    amountEl.value = "0";
    return 0;
  }
}

/** 変更時再計算 */
export function bindPartitionChange() {
  const sel = document.getElementById("partitionDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderPartitionAmountFromConstruction(sel.value);
  });
}

/** 初期化（1回） */
function setupPartitionUiOnce() {
  const sel = document.getElementById("partitionDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initPartitionSelect("(間仕切り)壁新規・不明");
  }
  bindPartitionChange();
  renderPartitionAmountFromConstruction(sel.value || "(間仕切り)壁新規・不明");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupPartitionUiOnce, { once: true });
} else {
  setupPartitionUiOnce();
}

// =========================
// ②解体・左官 - 犬走り
// =========================
const INU_HASHIRI_OPTIONS = [
  "土間補修必要・不明",
  "土間補修不要"
];

/** 犬走りselect初期化 */
export function initInuHashiriSelect(defaultValue = "土間補修必要・不明") {
  const sel = document.getElementById("inuHashiriDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  INU_HASHIRI_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にしたいなら true
}

/**
 * 犬走り 金額反映
 * ルール:
 * - 土間補修必要・不明: 一式金額のみ
 * - 土間補修不要: 一式金額のみ
 */
export async function renderInuHashiriAmountFromConstruction(inuHashiriLabel) {
  const amountEl = document.getElementById("inuHashiriAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(inuHashiriLabel);

    // construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 1) 項目に「犬走り」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      return item.includes("犬走り") && cond === labelNorm;
    });

    // 2) keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        if (key.includes("犬走り") && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderInuHashiriAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時再計算 */
export function bindInuHashiriChange() {
  const sel = document.getElementById("inuHashiriDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderInuHashiriAmountFromConstruction(sel.value);
  });
}

/** 初期化（1回） */
function setupInuHashiriUiOnce() {
  const sel = document.getElementById("inuHashiriDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initInuHashiriSelect("土間補修必要・不明");
  }
  bindInuHashiriChange();
  renderInuHashiriAmountFromConstruction(sel.value || "土間補修必要・不明");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupInuHashiriUiOnce, { once: true });
} else {
  setupInuHashiriUiOnce();
}

// =========================
// ②左官・冷設・空調 - 室外機置場（左官専用）
// =========================
const OUTDOOR_UNIT_PLACE_PLASTER_OPTIONS = [
  "1階",
  "2～3階",
  "4～5階"
];

/** 室外機置場select初期化 */
export function initOutdoorUnitPlacePlasterSelect(defaultValue = "1階") {
  const sel = document.getElementById("outdoorUnitPlacePlasterDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  OUTDOOR_UNIT_PLACE_PLASTER_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にするなら true
}

/**
 * 室外機置場 金額反映（左官専用）
 * - 1階: 一式金額のみ
 * - 2～3階: 一式金額のみ
 * - 4～5階: 一式金額のみ
 */
export async function renderOutdoorUnitPlacePlasterAmountFromConstruction(placeLabel) {
  const amountEl = document.getElementById("outdoorUnitPlacePlasterAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(placeLabel); // 例: "2～3階"

    // 1) construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};

    // normalizeText で取り切れない表記ゆれ対策（～, 〜 など）
    const normLoose = (v) =>
      normalizeText(v)
        .replace(/[〜~∼]/g, "～")
        .replace(/\s+/g, "");

    const targetCond = normLoose(labelNorm);

    // 工事分類が "②内装" / "内装" どちらでも通す
    const isInteriorCategory = (rawCategory, rawKey = "") => {
      const c = normLoose(rawCategory);
      const k = normLoose(rawKey);
      return c.includes("内装") || k.includes("内装");
    };

    // 項目が 室外機置場 系か
    const isOutdoorUnitItem = (rawItem, rawKey = "") => {
      const i = normLoose(rawItem);
      const k = normLoose(rawKey);
      return (
        i.includes("室外機置場") ||
        i.includes("室外機") ||
        k.includes("室外機置場") ||
        k.includes("室外機")
      );
    };

    // 条件一致（row.条件 or keyの3要素目）
    const isConditionMatch = (rawCond, rawKey = "") => {
      const c = normLoose(rawCond);

      // キーが "②内装__室外機置場__2～3階" 形式の場合
      const parts = String(rawKey).split("__");
      const condFromKey = normLoose(parts[2] || "");

      return c === targetCond || condFromKey === targetCond;
    };

    let hit = null;

    // 2) mapを [key,row] で走査（key情報も使う）
    for (const [key, row] of Object.entries(itemsMap)) {
      if (!row || typeof row !== "object") continue;

      const item = row["項目"];
      const cond = row["条件"];
      const category = row["工事分類"];

      if (
        isOutdoorUnitItem(item, key) &&
        isConditionMatch(cond, key) &&
        isInteriorCategory(category, key)
      ) {
        hit = row;
        break;
      }
    }

    // 3) 金額決定（一式金額優先）
    const lump = toNumberSafe(hit?.["一式金額"]);
    const unit = toNumberSafe(hit?.["1台単価"]);
    const sqm = toNumberSafe(hit?.["㎡単価"]);

    // 今回仕様: 一式金額を表示（無ければ0）
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderOutdoorUnitPlacePlasterAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時に再計算 */
export function bindOutdoorUnitPlacePlasterChange() {
  const sel = document.getElementById("outdoorUnitPlacePlasterDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderOutdoorUnitPlacePlasterAmountFromConstruction(sel.value);
  });
}

/** 初期化（1回） */
function setupOutdoorUnitPlacePlasterUiOnce() {
  const sel = document.getElementById("outdoorUnitPlacePlasterDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initOutdoorUnitPlacePlasterSelect("1階");
  }
  bindOutdoorUnitPlacePlasterChange();
  renderOutdoorUnitPlacePlasterAmountFromConstruction(sel.value || "1階");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupOutdoorUnitPlacePlasterUiOnce, { once: true });
} else {
  setupOutdoorUnitPlacePlasterUiOnce();
}



// =========================
// ②標準外・空調 - 休憩室
// =========================
const BREAK_ROOM_OPTIONS = [
  "無し",
  "休憩室4名まで",
  "会議室10名まで"
];

/** 休憩室select初期化 */
export function initBreakRoomSelect(defaultValue = "無し") {
  const sel = document.getElementById("breakRoomDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  BREAK_ROOM_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示なら true
}

/**
 * 休憩室 金額反映
 * - 無し: 0
 * - 休憩室4名まで: 一式金額のみ
 * - 会議室10名まで: 一式金額のみ
 */
export async function renderBreakRoomAmountFromConstruction(roomLabel) {
  const amountEl = document.getElementById("breakRoomAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(roomLabel);

    // 0) 「無し」は常に0
    if (labelNorm === "無し") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    // 1) construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 2) 項目に「休憩室」or「会議室」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      const isTargetItem = item.includes("休憩室") || item.includes("会議室");
      return isTargetItem && cond === labelNorm;
    });

    // 3) keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        const isTargetKey = key.includes("休憩室") || key.includes("会議室");
        if (isTargetKey && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderBreakRoomAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時に再計算 */
export function bindBreakRoomChange() {
  const sel = document.getElementById("breakRoomDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderBreakRoomAmountFromConstruction(sel.value);
  });
}

/** 初期化（1回） */
function setupBreakRoomUiOnce() {
  const sel = document.getElementById("breakRoomDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initBreakRoomSelect("無し");
  }
  bindBreakRoomChange();
  renderBreakRoomAmountFromConstruction(sel.value || "無し");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupBreakRoomUiOnce, { once: true });
} else {
  setupBreakRoomUiOnce();
}

// =========================
// ⑥什器 - ゴンドラ
// =========================
const GONDOLA_OPTIONS = [
  "D495",
  "D545"
];

/** ゴンドラselect初期化 */
export function initGondolaSelect(defaultValue = "D495") {
  const sel = document.getElementById("gondolaDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  GONDOLA_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にしたいなら true
}

/**
 * ゴンドラ金額反映
 * - D495: 0
 * - D545: 一式金額のみ
 */
export async function renderGondolaAmountFromConstruction(gondolaLabel) {
  const amountEl = document.getElementById("gondolaAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(gondolaLabel);

    // D495 は常に0
    if (labelNorm === "D495") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    // construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 項目に「ゴンドラ」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      return item.includes("ゴンドラ") && cond === labelNorm;
    });

    // keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        if (key.includes("ゴンドラ") && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    // D545 は一式金額のみ
    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderGondolaAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** select変更時に金額再計算 */
export function bindGondolaChange() {
  const sel = document.getElementById("gondolaDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderGondolaAmountFromConstruction(sel.value);
  });
}

/** 初期化 */
function setupGondolaUiOnce() {
  const sel = document.getElementById("gondolaDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initGondolaSelect("D495");
  }
  bindGondolaChange();
  renderGondolaAmountFromConstruction(sel.value || "D495");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupGondolaUiOnce, { once: true });
} else {
  setupGondolaUiOnce();
}

// =========================
// ③冷設 - 農産
// =========================
const NOUSAN_OPTIONS = [
  "6尺",
  "9尺"
];

/** 農産select初期化 */
export function initNousanSelect(defaultValue = "6尺") {
  const sel = document.getElementById("nousanDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  NOUSAN_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にするなら true
}

/**
 * 農産金額反映
 * - 6尺: 0
 * - 9尺: 一式金額のみ
 */
export async function renderNousanAmountFromConstruction(nousanLabel) {
  const amountEl = document.getElementById("nousanAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(nousanLabel);

    // 6尺は常に0
    if (labelNorm === "6尺") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 項目に「農産」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      return item.includes("農産") && cond === labelNorm;
    });

    // keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        if (key.includes("農産") && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    // 9尺は一式金額のみ
    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderNousanAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時再計算 */
export function bindNousanChange() {
  const sel = document.getElementById("nousanDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderNousanAmountFromConstruction(sel.value);
  });
}

/** 初期化 */
function setupNousanUiOnce() {
  const sel = document.getElementById("nousanDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initNousanSelect("6尺");
  }
  bindNousanChange();
  renderNousanAmountFromConstruction(sel.value || "6尺");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupNousanUiOnce, { once: true });
} else {
  setupNousanUiOnce();
}

// =========================
// ③冷設 - 畜産
// =========================
const CHIKUSAN_OPTIONS = [
  "6尺",
  "9尺",
  "12尺"
];

/** 畜産select初期化 */
export function initChikusanSelect(defaultValue = "6尺") {
  const sel = document.getElementById("chikusanDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  CHIKUSAN_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にする場合は true
}

/**
 * 畜産金額反映
 * - 6尺: 0
 * - 9尺: 一式金額のみ
 * - 12尺: 一式金額のみ
 */
export async function renderChikusanAmountFromConstruction(chikusanLabel) {
  const amountEl = document.getElementById("chikusanAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(chikusanLabel);

    // 6尺は固定0
    if (labelNorm === "6尺") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 項目に「畜産」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      return item.includes("畜産") && cond === labelNorm;
    });

    // keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        if (key.includes("畜産") && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    // 9尺 / 12尺 は一式金額のみ
    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderChikusanAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時に再計算 */
export function bindChikusanChange() {
  const sel = document.getElementById("chikusanDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderChikusanAmountFromConstruction(sel.value);
  });
}

/** 初期化 */
function setupChikusanUiOnce() {
  const sel = document.getElementById("chikusanDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initChikusanSelect("6尺");
  }
  bindChikusanChange();
  renderChikusanAmountFromConstruction(sel.value || "6尺");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupChikusanUiOnce, { once: true });
} else {
  setupChikusanUiOnce();
}

// =========================
// ③冷設 - デリカ
// =========================
const DELICA_OPTIONS = [
  "12尺",
  "15尺",
  "18尺"
];

/** デリカselect初期化 */
export function initDelicaSelect(defaultValue = "12尺") {
  const sel = document.getElementById("delicaDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  DELICA_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示なら true
}

/**
 * デリカ金額反映
 * - 12尺: 0
 * - 15尺: 一式金額のみ
 * - 18尺: 一式金額のみ
 */
export async function renderDelicaAmountFromConstruction(delicaLabel) {
  const amountEl = document.getElementById("delicaAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(delicaLabel);

    // 12尺は固定0
    if (labelNorm === "12尺") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 項目に「デリカ」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      return item.includes("デリカ") && cond === labelNorm;
    });

    // keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        if (key.includes("デリカ") && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderDelicaAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時再計算 */
export function bindDelicaChange() {
  const sel = document.getElementById("delicaDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderDelicaAmountFromConstruction(sel.value);
  });
}

/** 初期化 */
function setupDelicaUiOnce() {
  const sel = document.getElementById("delicaDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initDelicaSelect("12尺");
  }
  bindDelicaChange();
  renderDelicaAmountFromConstruction(sel.value || "12尺");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupDelicaUiOnce, { once: true });
} else {
  setupDelicaUiOnce();
}

// =========================
// ③冷設 - ウォークイン
// =========================
const WALKIN_OPTIONS = [
  "17尺（3＋4）",
  "20尺（4＋4）"
];

/** ウォークインselect初期化 */
export function initWalkinSelect(defaultValue = "17尺（3＋4）") {
  const sel = document.getElementById("walkinDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  WALKIN_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にするなら true
}

/**
 * ウォークイン金額反映
 * - 17尺（3＋4）: 0
 * - 20尺（4＋4）: 一式金額のみ
 */
export async function renderWalkinAmountFromConstruction(walkinLabel) {
  const amountEl = document.getElementById("walkinAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(walkinLabel);

    // 17尺は固定0
    if (labelNorm === "17尺（3＋4）") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    // construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 項目に「ウォークイン」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      return item.includes("ウォークイン") && cond === labelNorm;
    });

    // keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        if (key.includes("ウォークイン") && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderWalkinAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時再計算 */
export function bindWalkinChange() {
  const sel = document.getElementById("walkinDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderWalkinAmountFromConstruction(sel.value);
  });
}

/** 初期化 */
function setupWalkinUiOnce() {
  const sel = document.getElementById("walkinDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initWalkinSelect("17尺（3＋4）");
  }
  bindWalkinChange();
  renderWalkinAmountFromConstruction(sel.value || "17尺（3＋4）");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupWalkinUiOnce, { once: true });
} else {
  setupWalkinUiOnce();
}

// =========================
// ③冷設 - 機械室
// =========================
const MACHINE_ROOM_OPTIONS = [
  "機械室必要or不明",
  "機械室不要"
];

/** 機械室select初期化 */
export function initMachineRoomSelect(defaultValue = "機械室不要") {
  const sel = document.getElementById("machineRoomDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  MACHINE_ROOM_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にしたい場合は true
}

/**
 * 機械室金額反映
 * - 機械室必要or不明: 一式金額のみ
 * - 機械室不要: 0
 */
export async function renderMachineRoomAmountFromConstruction(machineRoomLabel) {
  const amountEl = document.getElementById("machineRoomAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(machineRoomLabel);

    // 「不要」は常に0
    if (labelNorm === "機械室不要") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    // construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 項目に「機械室」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      return item.includes("機械室") && cond === labelNorm;
    });

    // keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        if (key.includes("機械室") && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderMachineRoomAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時再計算 */
export function bindMachineRoomChange() {
  const sel = document.getElementById("machineRoomDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderMachineRoomAmountFromConstruction(sel.value);
  });
}

/** 初期化 */
function setupMachineRoomUiOnce() {
  const sel = document.getElementById("machineRoomDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initMachineRoomSelect("機械室不要");
  }
  bindMachineRoomChange();
  renderMachineRoomAmountFromConstruction(sel.value || "機械室不要");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupMachineRoomUiOnce, { once: true });
} else {
  setupMachineRoomUiOnce();
}

// =========================
// ③室外機 - 室外機置場
// =========================
const OUTDOOR_UNIT_PLACE_OPTIONS = [
  "1階",
  "2～3階",
  "4～5階"
];

/** 室外機置場select初期化 */
export function initOutdoorUnitPlaceSelect(defaultValue = "1階") {
  const sel = document.getElementById("outdoorUnitPlaceDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  OUTDOOR_UNIT_PLACE_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定にするなら true
}

/**
 * 室外機置場 金額反映
 * ルール:
 * - 1階: 0
 * - 2～3階: 一式金額のみ
 * - 4～5階: 一式金額のみ
 */
export async function renderOutdoorUnitPlaceAmountFromConstruction(placeLabel) {
  const amountEl = document.getElementById("outdoorUnitPlaceAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    // 表記ゆれ吸収
    const normLoose = (v) =>
      normalizeText(v)
        .replace(/[〜~∼]/g, "～")
        .replace(/\s+/g, "")
        .replace(/，/g, "、"); // 全角カンマ対応

    const labelNorm = normLoose(placeLabel);

    // 1階は常に0
    if (labelNorm === "1階") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    // construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};

    const TARGET_CATEGORY_TOKENS = ["冷設", "空調"];

    const isOutdoorUnitItem = (rawItem, rawKey = "") => {
      const i = normLoose(rawItem);
      const k = normLoose(rawKey);
      return (
        i.includes("室外機置場") ||
        i.includes("室外機") ||
        k.includes("室外機置場") ||
        k.includes("室外機")
      );
    };

    // 「③冷設、④空調」を厳密文字一致ではなく、両トークン含有で判定
    const isTargetCategory = (rawCategory, rawKey = "") => {
      const c = normLoose(rawCategory);
      const k = normLoose(rawKey);
      const src = `${c} ${k}`;
      return TARGET_CATEGORY_TOKENS.every(t => src.includes(t));
    };

    // 条件は row["条件"] or key3要素目 どちらでも一致可
    const isConditionMatch = (rawCond, rawKey = "") => {
      const c = normLoose(rawCond);
      const parts = String(rawKey).split("__");
      const condFromKey = normLoose(parts[2] || "");
      return c === labelNorm || condFromKey === labelNorm;
    };

    let hit = null;

    // [key,row] で探索（キー情報も使う）
    for (const [k, row] of Object.entries(itemsMap)) {
      if (!row || typeof row !== "object") continue;

      if (
        isOutdoorUnitItem(row?.["項目"], k) &&
        isTargetCategory(row?.["工事分類"], k) &&
        isConditionMatch(row?.["条件"], k)
      ) {
        hit = row;
        break;
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderOutdoorUnitPlaceAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}


/** 変更時再計算 */
export function bindOutdoorUnitPlaceChange() {
  const sel = document.getElementById("outdoorUnitPlaceDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderOutdoorUnitPlaceAmountFromConstruction(sel.value);
  });
}

/** 初期セットアップ */
function setupOutdoorUnitPlaceUiOnce() {
  const sel = document.getElementById("outdoorUnitPlaceDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initOutdoorUnitPlaceSelect("1階");
  }
  bindOutdoorUnitPlaceChange();
  renderOutdoorUnitPlaceAmountFromConstruction(sel.value || "1階");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupOutdoorUnitPlaceUiOnce, { once: true });
} else {
  setupOutdoorUnitPlaceUiOnce();
}

// =========================
// ④空調 - 区画形状
// =========================
const AIRCON_SHAPE_OPTIONS = [
  "区画整形 □",
  "区画不整形 凹"
];

/** 区画形状select初期化 */
export function initAirconShapeSelect(defaultValue = "区画整形 □") {
  const sel = document.getElementById("airconShapeDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  AIRCON_SHAPE_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にするなら true
}

/**
 * 区画形状 金額反映
 * ルール:
 * - 区画整形 □      : ㎡単価 × ㎡
 * - 区画不整形 凹   : ㎡単価 × ㎡
 * ※ 一式金額は使わない
 */
export async function renderAirconShapeAmountFromConstruction(shapeLabel, propertyId) {
  const amountEl = document.getElementById("airconShapeAmountDisplay");
  if (!amountEl) return 0;

  lockAmountInput(amountEl);

  try {
    const resolvedDocId = resolveSpotDocId(propertyId);
    const { sqm } = await getSpotArea(resolvedDocId);
    const labelNorm = normalizeText(shapeLabel);

    // construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return 0;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};

    // まずは「④空調」「空調」「区画形状」周辺を優先検索
    let hit = findConstructionRow(itemsMap, {
      itemKeywords: ["区画形状", "空調", "区画"],
      keyKeywords: ["区画形状", "空調", "区画"],
      condNorm: labelNorm,
      categoryKeywords: ["④空調", "空調"]
    });

    // フォールバック：項目/キーに「空調」or「区画」を含むものを直接探索
    if (!hit) {
      const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

      hit = rows.find((row) => {
        const item = normalizeText(row?.["項目"]);
        const cond = normalizeText(row?.["条件"]);
        const cat  = normalizeText(
          row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? row?.["大項目"] ?? ""
        );
        const isTarget =
          item.includes("空調") ||
          item.includes("区画") ||
          item.includes("区画形状");
        const isAirconCat = cat.includes("空調");
        return isTarget && isAirconCat && cond === labelNorm;
      });
    }

    // keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        const isTarget =
          key.includes("空調") ||
          key.includes("区画") ||
          key.includes("区画形状");
        if (isTarget && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    // ★㎡計算のみ
    const unitSqm = toNumberSafe(hit?.["㎡単価"]);
    let total = 0;

    if (Number.isFinite(unitSqm) && Number.isFinite(sqm)) {
      total = unitSqm * sqm;
    }

    if (!Number.isFinite(total)) total = 0;

    // 丸めなし
    amountEl.value = String(total);
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));

    return total;
  } catch (e) {
    console.error("[renderAirconShapeAmountFromConstruction] error:", e);
    amountEl.value = "0";
    return 0;
  }
}

/** 変更時再計算 */
export function bindAirconShapeChange() {
  const sel = document.getElementById("airconShapeDisplay");
  if (!sel) return;

  if (sel.__airconShapeBound) return;
  sel.__airconShapeBound = true;

  sel.addEventListener("change", async () => {
    await renderAirconShapeAmountFromConstruction(sel.value, getCurrentSpotId());
  });
}

/** 初期セットアップ */
function setupAirconShapeUiOnce() {
  const sel = document.getElementById("airconShapeDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initAirconShapeSelect("区画整形 □");
  }
  bindAirconShapeChange();
  renderAirconShapeAmountFromConstruction(
    sel.value || "区画整形 □",
    getCurrentSpotId()
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupAirconShapeUiOnce, { once: true });
} else {
  setupAirconShapeUiOnce();
}

// =========================
// ⑤看板工事 - サイン出入口の数
// =========================
const SIGN_ENTRANCE_COUNT_OPTIONS = [
  "出入口1か所",
  "出入口2か所"
];

/** サイン出入口の数 select 初期化 */
export function initSignEntranceCountSelect(defaultValue = "出入口1か所") {
  const sel = document.getElementById("signEntranceCountDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  SIGN_ENTRANCE_COUNT_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にするなら true
}

/**
 * サイン出入口の数 金額反映
 * ルール: 出入口1か所/2か所 ともに一式金額のみ
 */
export async function renderSignEntranceCountAmountFromConstruction(label) {
  const amountEl = document.getElementById("signEntranceCountAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(label);

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 項目に「サイン」or「看板」or「出入口」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      const isTarget = item.includes("サイン") || item.includes("看板") || item.includes("出入口");
      return isTarget && cond === labelNorm;
    });

    // keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        const isTarget = key.includes("サイン") || key.includes("看板") || key.includes("出入口");
        if (isTarget && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderSignEntranceCountAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時に再計算 */
export function bindSignEntranceCountChange() {
  const sel = document.getElementById("signEntranceCountDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderSignEntranceCountAmountFromConstruction(sel.value);
  });
}

/** 初期セットアップ */
function setupSignEntranceCountUiOnce() {
  const sel = document.getElementById("signEntranceCountDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initSignEntranceCountSelect("出入口1か所");
  }
  bindSignEntranceCountChange();
  renderSignEntranceCountAmountFromConstruction(sel.value || "出入口1か所");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupSignEntranceCountUiOnce, { once: true });
} else {
  setupSignEntranceCountUiOnce();
}

// =========================
// ⑤看板工事 - テント
// =========================
const TENT_OPTIONS = [
  "有り",
  "無し"
];

/** テント select 初期化 */
export function initTentSelect(defaultValue = "有り") {
  const sel = document.getElementById("tentDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  TENT_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にするなら true
}

/**
 * テント金額反映
 * ルール:
 * - 有り: 一式金額のみ
 * - 無し: 0
 */
export async function renderTentAmountFromConstruction(label) {
  const amountEl = document.getElementById("tentAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(label);

    // 「無し」は強制0
    if (labelNorm === "無し") {
      amountEl.value = "0";
      amountEl.style.backgroundColor = "#f5f5f5";
      amountEl.dispatchEvent(new Event("input", { bubbles: true }));
      amountEl.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 項目に「テント」or「看板」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      const isTarget = item.includes("テント") || item.includes("看板");
      return isTarget && cond === labelNorm;
    });

    // keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        const isTarget = key.includes("テント") || key.includes("看板");
        if (isTarget && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderTentAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** テント変更時バインド */
export function bindTentChange() {
  const sel = document.getElementById("tentDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderTentAmountFromConstruction(sel.value);
  });
}

/** 初期セットアップ */
function setupTentUiOnce() {
  const sel = document.getElementById("tentDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initTentSelect("有り");
  }
  bindTentChange();
  renderTentAmountFromConstruction(sel.value || "有り");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupTentUiOnce, { once: true });
} else {
  setupTentUiOnce();
}

// =========================
// ⑤看板工事 - サイン下地
// =========================
const SIGN_BASE_OPTIONS = [
  "外壁取付け",
  "門型下地"
];

/** サイン下地select初期化 */
export function initSignBaseSelect(defaultValue = "外壁取付け") {
  const sel = document.getElementById("signBaseDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  SIGN_BASE_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にするなら true
}

/**
 * サイン下地 金額反映
 * - 外壁取付け: 一式金額のみ
 * - 門型下地: 一式金額のみ
 */
export async function renderSignBaseAmountFromConstruction(signBaseLabel) {
  const amountEl = document.getElementById("signBaseAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(signBaseLabel);

    // 1) construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 2) 項目に「サイン下地」or「下地」or「看板」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      const isTargetItem =
        item.includes("サイン下地") ||
        item.includes("下地") ||
        item.includes("看板");
      return isTargetItem && cond === labelNorm;
    });

    // 3) keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        const isTargetKey =
          key.includes("サイン下地") ||
          key.includes("下地") ||
          key.includes("看板");
        if (isTargetKey && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderSignBaseAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時に再計算 */
export function bindSignBaseChange() {
  const sel = document.getElementById("signBaseDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderSignBaseAmountFromConstruction(sel.value);
  });
}

/** 初期化（1回） */
function setupSignBaseUiOnce() {
  const sel = document.getElementById("signBaseDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initSignBaseSelect("外壁取付け");
  }
  bindSignBaseChange();
  renderSignBaseAmountFromConstruction(sel.value || "外壁取付け");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupSignBaseUiOnce, { once: true });
} else {
  setupSignBaseUiOnce();
}

// =========================
// ⑤看板工事 - イオンチャンネル
// =========================
const AEON_CHANNEL_OPTIONS = [
  "袖看板1か所",
  "袖看板2か所",
  "ポール看板（4m未満）",
  "ポール看板（4m超）",
  "スタンドサイン"
];

/** イオンチャンネルselect初期化 */
export function initAeonChannelSelect(defaultValue = "袖看板1か所") {
  const sel = document.getElementById("aeonChannelDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  AEON_CHANNEL_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にするなら true
}

/**
 * イオンチャンネル 金額反映
 * - 全パターン: 一式金額のみ取得
 */
export async function renderAeonChannelAmountFromConstruction(channelLabel) {
  const amountEl = document.getElementById("aeonChannelAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(channelLabel);

    // 1) construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 2) 項目に「イオンチャンネル」or「袖看板」or「ポール看板」or「スタンドサイン」or「看板」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      const isTargetItem =
        item.includes("イオンチャンネル") ||
        item.includes("袖看板") ||
        item.includes("ポール看板") ||
        item.includes("スタンドサイン") ||
        item.includes("看板");
      return isTargetItem && cond === labelNorm;
    });

    // 3) keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        const isTargetKey =
          key.includes("イオンチャンネル") ||
          key.includes("袖看板") ||
          key.includes("ポール看板") ||
          key.includes("スタンドサイン") ||
          key.includes("看板");
        if (isTargetKey && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderAeonChannelAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時に再計算 */
export function bindAeonChannelChange() {
  const sel = document.getElementById("aeonChannelDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderAeonChannelAmountFromConstruction(sel.value);
  });
}

/** 初期化（1回） */
function setupAeonChannelUiOnce() {
  const sel = document.getElementById("aeonChannelDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initAeonChannelSelect("袖看板1か所");
  }
  bindAeonChannelChange();
  renderAeonChannelAmountFromConstruction(sel.value || "袖看板1か所");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupAeonChannelUiOnce, { once: true });
} else {
  setupAeonChannelUiOnce();
}

// =========================
// ⑤看板工事 - グラフィック
// =========================
const GRAPHIC_OPTIONS = [
  "ガラス面4面まで",
  "ガラス面5面以上"
];

/** グラフィックselect初期化 */
export function initGraphicSelect(defaultValue = "ガラス面4面まで") {
  const sel = document.getElementById("graphicDisplay");
  if (!sel) return;

  sel.innerHTML = "";
  GRAPHIC_OPTIONS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label;
    opt.textContent = label;
    if (label === defaultValue) opt.selected = true;
    sel.appendChild(opt);
  });

  sel.disabled = false; // 固定表示にするなら true
}

/**
 * グラフィック 金額反映
 * - ガラス面4面まで: 一式金額のみ
 * - ガラス面5面以上: 一式金額のみ
 */
export async function renderGraphicAmountFromConstruction(graphicLabel) {
  const amountEl = document.getElementById("graphicAmountDisplay");
  if (!amountEl) return;

  lockAmountInput(amountEl);

  try {
    const labelNorm = normalizeText(graphicLabel);

    // 1) construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      amountEl.value = "0";
      return;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    // 2) 項目に「グラフィック」or「ガラス面」or「看板」を含み、条件一致
    let hit = rows.find((row) => {
      const item = normalizeText(row?.["項目"]);
      const cond = normalizeText(row?.["条件"]);
      const isTargetItem =
        item.includes("グラフィック") ||
        item.includes("ガラス面") ||
        item.includes("看板");
      return isTargetItem && cond === labelNorm;
    });

    // 3) keyフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"]);
        const isTargetKey =
          key.includes("グラフィック") ||
          key.includes("ガラス面") ||
          key.includes("看板");
        if (isTargetKey && cond === labelNorm) {
          hit = row;
          break;
        }
      }
    }

    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    amountEl.value = String(Math.round(total));
    amountEl.style.backgroundColor = "#f5f5f5";
    amountEl.dispatchEvent(new Event("input", { bubbles: true }));
    amountEl.dispatchEvent(new Event("change", { bubbles: true }));
  } catch (e) {
    console.error("[renderGraphicAmountFromConstruction] error:", e);
    amountEl.value = "0";
  }
}

/** 変更時に再計算 */
export function bindGraphicChange() {
  const sel = document.getElementById("graphicDisplay");
  if (!sel) return;

  sel.addEventListener("change", async () => {
    await renderGraphicAmountFromConstruction(sel.value);
  });
}

/** 初期化（1回） */
function setupGraphicUiOnce() {
  const sel = document.getElementById("graphicDisplay");
  if (!sel) return;

  if (!sel.options || sel.options.length === 0) {
    initGraphicSelect("ガラス面4面まで");
  }
  bindGraphicChange();
  renderGraphicAmountFromConstruction(sel.value || "ガラス面4面まで");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupGraphicUiOnce, { once: true });
} else {
  setupGraphicUiOnce();
}

// =========================
// ⑨シャッター / 項目=シャッター工事
// =========================

export async function logShutterAmountFromConstruction() {
  try {
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);

    if (!snap.exists()) {
      return 0;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const catNorm = normalizeText("⑨シャッター");
    const itemNorm = normalizeText("シャッター工事");
    const condNorm = normalizeText("-");

    const hit = rows.find((row) => {
      const cat = normalizeText(row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? "");
      const item = normalizeText(row?.["項目"] ?? "");
      const cond = normalizeText(row?.["条件"] ?? "");
      return cat === catNorm && item === itemNorm && cond === condNorm;
    });

    const total = Number.isFinite(toNumberSafe(hit?.["一式金額"]))
      ? toNumberSafe(hit?.["一式金額"])
      : 0;

    return total;
  } catch (e) {
    console.error("[⑨シャッター] logShutterAmountFromConstruction error:", e);
    return 0;
  }
}

// =========================
// ②内装 合計（Excel式準拠）
// 一般工事(電気・給排水含む) ②内装
// (SUM(D8:D9)+D17+SUM(D19:D29)+SUM(工事D53:D56)+IF(AR5<=165,D14,IF(AR5<=230,D15,D16)))*1.16
// =========================
export async function calcInteriorTotalByExcelFormula(explicitSpotId) {
  try {
    const spotId = resolveSpotDocId(explicitSpotId);
    if (!spotId) {
      console.warn("[interior] spotId が解決できません");
      return null;
    }

    // -------- 共通 --------
    const n = (v) => {
      const x = toNumberSafe(v);
      return Number.isFinite(x) ? x : 0;
    };

    const readAmountById = (id) => {
      const el = document.getElementById(id);
      return n(el?.value);
    };

    // -------- 入力!D8:D9, D17, D19:D29（画面表示済み金額）--------
    // D8
    const D8 = readAmountById("typeAmountDisplay");
    // D9
    const D9 = readAmountById("deliveryAmountDisplay");
    // D17
    const D17 = readAmountById("parkingAmountDisplay");

    // D19:D29（該当UIの金額ID）
    const D19 = readAmountById("siteConditionAmountDisplay");
    const D20 = readAmountById("entranceSashAmountDisplay");
    const D21 = readAmountById("sashDemolitionAmountDisplay");
    const D22 = readAmountById("floorDropAmountDisplay");
    const D23 = readAmountById("waterproofAmountDisplay");
    const D24 = readAmountById("ceilingAmountDisplay");
    const D25 = readAmountById("wallAmountDisplay");
    const D26 = readAmountById("partitionAmountDisplay");
    const D27 = readAmountById("inuHashiriAmountDisplay");
    const D28 = readAmountById("outdoorUnitPlacePlasterAmountDisplay");
    const D29 = readAmountById("breakRoomAmountDisplay");

    const sumD8D9 = D8 + D9;
    const sumD19D29 = D19 + D20 + D21 + D22 + D23 + D24 + D25 + D26 + D27 + D28 + D29;

    // -------- 工事!D53:D56（settings/construction.items から一式金額）--------
    const constructionRef = doc(db, "settings", "construction");
    const constructionSnap = await getDoc(constructionRef);
    if (!constructionSnap.exists()) {
      console.warn("[interior] settings/construction が存在しません");
      return null;
    }
    const itemsMap = (constructionSnap.data() || {}).items || {};

    const findLumpByCategoryItemCond = (category, item, cond = "-") => {
      const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");
      const hit = rows.find((row) => {
        const cat = normalizeText(row["工事分類"] ?? row["カテゴリ"] ?? row["分類"] ?? row["大項目"] ?? "");
        const it  = normalizeText(row["項目"]);
        const cd  = normalizeText(row["条件"]);
        return cat === normalizeText(category) && it === normalizeText(item) && cd === normalizeText(cond);
      });
      return n(hit?.["一式金額"]);
    };

    const D53 = findLumpByCategoryItemCond("②内装", "金属工事", "-");
    const D54 = findLumpByCategoryItemCond("②内装", "塗装工事", "-");
    const D55 = findLumpByCategoryItemCond("②内装", "内外装工事", "-");
    const D56 = findLumpByCategoryItemCond("②内装", "雑工事", "-");
    const sumD53D56 = D53 + D54 + D55 + D56;

    // -------- 入力!AR5（契約面積㎡）→ IFで D14/D15/D16 を選択 --------
    // 仕様: sqm = contractTsubo * 400 / 121
    const spotRef = doc(db, "spots", spotId);
    const spotSnap = await getDoc(spotRef);
    const sd = spotSnap.exists() ? (spotSnap.data() || {}) : {};
    const contractTsubo = n(
      sd.contractTsubo ??
      sd.contractAreaTsubo ??
      sd.tsubo ??
      sd["契約面積"] ??
      sd["契約面積（坪）"]
    );
    const AR5_sqm = contractTsubo > 0 ? (contractTsubo * 400) / 121 : 0;

    const D14 = findLumpByCategoryItemCond("②内装", "仮設工事", "～165㎡");
    const D15 = findLumpByCategoryItemCond("②内装", "仮設工事", "～230㎡");
    const D16 = findLumpByCategoryItemCond("②内装", "仮設工事", "230㎡超");

    const ifPart = (AR5_sqm <= 165) ? D14 : (AR5_sqm <= 230 ? D15 : D16);

    // -------- Excel式本体 --------
    const base =
      sumD8D9 +
      D17 +
      sumD19D29 +
      sumD53D56 +
      ifPart;

    const totalInteriorK = base * 1.16; // 千円　小数点丸めない
    const totalInteriorYen = totalInteriorK * 1000; // 参考

    // 他計算から使えるように公開（任意）
    window.__interiorCalc = {
      spotId,
      AR5_sqm,
      contractTsubo,
      D8, D9, D17,
      D19, D20, D21, D22, D23, D24, D25, D26, D27, D28, D29,
      D53, D54, D55, D56,
      D14, D15, D16,
      ifPart,
      base,
      totalInteriorK,
      totalInteriorYen
    };

    return totalInteriorK;
  } catch (e) {
    console.error("[calcInteriorTotalByExcelFormula] error:", e);
    return null;
  }
}

// =========================
// ③冷設 合計（Excel式準拠）
// 冷凍冷蔵・什器 = 入力!D18 + SUM(入力!D31:D36)
// =========================
export async function calcRefrigerationTotalByExcelFormula() {
  try {
    const n = (v) => {
      const x = toNumberSafe(v);
      return Number.isFinite(x) ? x : 0;
    };

    const readAmountById = (id) => {
      const el = document.getElementById(id);
      return n(el?.value);
    };

    // 念のため、現在選択値から各金額を最新化（非同期反映）
    const freezerLabel  = document.getElementById("freezerSheetsDisplay")?.value || "-";
    const nousanLabel   = document.getElementById("nousanDisplay")?.value || "6尺";
    const chikusanLabel = document.getElementById("chikusanDisplay")?.value || "6尺";
    const delicaLabel   = document.getElementById("delicaDisplay")?.value || "12尺";
    const walkinLabel   = document.getElementById("walkinDisplay")?.value || "17尺（3＋4）";
    const machineLabel  = document.getElementById("machineRoomDisplay")?.value || "機械室不要";
    const outdoorLabel  = document.getElementById("outdoorUnitPlaceDisplay")?.value || "1階";

    // 既存の金額反映関数を先に実行（表示値を最新化）
    await renderFreezerAmountFromConstruction(freezerLabel);                 // D18
    await renderNousanAmountFromConstruction(nousanLabel);                   // D31
    await renderChikusanAmountFromConstruction(chikusanLabel);               // D32
    await renderDelicaAmountFromConstruction(delicaLabel);                   // D33
    await renderWalkinAmountFromConstruction(walkinLabel);                   // D34
    await renderMachineRoomAmountFromConstruction(machineLabel);             // D35
    await renderOutdoorUnitPlaceAmountFromConstruction(outdoorLabel);        // D36

    // Excel対応セル読み取り（千円）
    const D18 = readAmountById("freezerAmountDisplay");
    const D31 = readAmountById("nousanAmountDisplay");
    const D32 = readAmountById("chikusanAmountDisplay");
    const D33 = readAmountById("delicaAmountDisplay");
    const D34 = readAmountById("walkinAmountDisplay");
    const D35 = readAmountById("machineRoomAmountDisplay");
    const D36 = readAmountById("outdoorUnitPlaceAmountDisplay");

    const sumD31D36 = D31 + D32 + D33 + D34 + D35 + D36;
    const totalK = D18 + sumD31D36; // 千円（丸めなし）
    const totalYen = totalK * 1000; // 円（参考）

    // 他処理から参照したい場合
    window.__refrigerationCalc = {
      D18, D31, D32, D33, D34, D35, D36,
      sumD31D36,
      totalK,
      totalYen
    };

    return totalK;
  } catch (e) {
    console.error("[calcRefrigerationTotalByExcelFormula] error:", e);
    return null;
  }
}


// =========================
// ⑧照明 - 照明器具納品
// 計算: 一式金額 + (㎡単価 × ㎡)
// ※小数点は丸めない
// =========================
export async function logLightingDeliveryTotalByArea(explicitSpotId) {
  try {
    const spotId = resolveSpotDocId(explicitSpotId);
    if (!spotId) return 0;

    const toNum = (v) => {
      // カンマ混在文字列にも対応して、そのまま小数を保持
      if (v === null || v === undefined || v === "") return NaN;
      const n = Number(String(v).replace(/,/g, "").trim());
      return Number.isFinite(n) ? n : NaN;
    };

    // ㎡取得（ここもそのまま小数保持）
    const sqmRaw = await getSpotSquareMeter(spotId);
    const sqm = Number.isFinite(toNum(sqmRaw)) ? toNum(sqmRaw) : 0;

    // construction 取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) return 0;

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const catNorm = normalizeText("⑧照明");
    const itemNorm = normalizeText("照明器具納品");
    const condNorm = normalizeText("-");

    // ① 通常検索
    let hit = rows.find((row) => {
      const cat = normalizeText(row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? "");
      const item = normalizeText(row?.["項目"] ?? "");
      const cond = normalizeText(row?.["条件"] ?? "");
      return cat === catNorm && item === itemNorm && cond === condNorm;
    });

    // ② キーフォールバック
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const keyNorm = normalizeText(k);
        const cond = normalizeText(row?.["条件"] ?? "");
        const keyOk =
          keyNorm.includes(normalizeText("⑧照明")) &&
          keyNorm.includes(normalizeText("照明器具納品"));

        if (keyOk && (cond === condNorm || keyNorm.includes(normalizeText("__-")))) {
          hit = row;
          break;
        }
      }
    }

    // 小数保持で数値化
    const lump = toNum(hit?.["一式金額"]); // 千円
    const unitSqm = toNum(hit?.["㎡単価"]); // 千円/㎡
    const safeLump = Number.isFinite(lump) ? lump : 0;
    const safeUnit = Number.isFinite(unitSqm) ? unitSqm : 0;

    // 丸めなし
    const total = safeLump + (safeUnit * sqm);

    // 念のため有限値チェック
    const totalSafe = Number.isFinite(total) ? total : 0;

    window.__lightingCalc = {
      spotId,
      lumpK: safeLump,
      unitSqmK: safeUnit,
      sqm,
      totalK: totalSafe
    };

    return totalSafe;
  } catch (e) {
    console.error("[⑧照明] logLightingDeliveryTotalByArea error:", e);
    return 0;
  }
}

// =========================
// ⑩床材 - 床材納品
// 計算: 一式金額 + (㎡単価 × ㎡)
// ※小数点は丸めない
// =========================
export async function logFloorMaterialDeliveryTotalByArea(explicitSpotId) {
  try {
    const spotId = resolveSpotDocId(explicitSpotId);
    if (!spotId) return 0;

    const toNum = (v) => {
      if (v === null || v === undefined || v === "") return NaN;
      const n = Number(String(v).replace(/,/g, "").trim());
      return Number.isFinite(n) ? n : NaN;
    };

    // ㎡取得（小数保持）
    const sqmRaw = await getSpotSquareMeter(spotId);
    const sqm = Number.isFinite(toNum(sqmRaw)) ? toNum(sqmRaw) : 0;

    // construction 取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return 0;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const catNorm = normalizeText("⑩床材");
    const itemNorm = normalizeText("床材納品");
    const condNorm = normalizeText("-");

    // ① 通常検索
    let hit = rows.find((row) => {
      const cat = normalizeText(row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? "");
      const item = normalizeText(row?.["項目"] ?? "");
      const cond = normalizeText(row?.["条件"] ?? "");
      return cat === catNorm && item === itemNorm && cond === condNorm;
    });

    // ② キーフォールバック（例: ⑩床材__床材納品__-）
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const keyNorm = normalizeText(k);
        const cond = normalizeText(row?.["条件"] ?? "");
        const keyOk =
          keyNorm.includes(normalizeText("⑩床材")) &&
          keyNorm.includes(normalizeText("床材納品"));

        if (keyOk && (cond === condNorm || keyNorm.includes(normalizeText("__-")))) {
          hit = row;
          break;
        }
      }
    }

    // 数値化（小数保持）
    const lump = toNum(hit?.["一式金額"]); // 千円
    const unitSqm = toNum(hit?.["㎡単価"]); // 千円/㎡
    const safeLump = Number.isFinite(lump) ? lump : 0;
    const safeUnit = Number.isFinite(unitSqm) ? unitSqm : 0;

    // Excel式: 一式 + ㎡単価×㎡（丸めなし）
    const total = safeLump + (safeUnit * sqm);
    const totalSafe = Number.isFinite(total) ? total : 0;

    // 参照用
    window.__floorMaterialCalc = {
      spotId,
      lumpK: safeLump,
      unitSqmK: safeUnit,
      sqm,
      totalK: totalSafe
    };

    return totalSafe;
  } catch (e) {
    console.error("[⑩床材] logFloorMaterialDeliveryTotalByArea error:", e);
    return 0;
  }
}

// =========================
// ⑭ロールスクリーン - ロールスクリーン
// 計算: 一式金額のみ
// ※小数点は丸めない
// =========================
export async function logRollScreenAmountFromConstruction() {
  try {
    const toNum = (v) => {
      if (v === null || v === undefined || v === "") return NaN;
      const n = Number(String(v).replace(/,/g, "").trim());
      return Number.isFinite(n) ? n : NaN;
    };

    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);

    if (!snap.exists()) {
      return 0;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const catNorm = normalizeText("⑭ロールスクリーン");
    const itemNorm = normalizeText("ロールスクリーン");
    const condNorm = normalizeText("-");

    // ① 通常検索
    let hit = rows.find((row) => {
      const cat  = normalizeText(row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? "");
      const item = normalizeText(row?.["項目"] ?? "");
      const cond = normalizeText(row?.["条件"] ?? "");
      return cat === catNorm && item === itemNorm && cond === condNorm;
    });

    // ② キーフォールバック（例: ⑭ロールスクリーン__ロールスクリーン__-）
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const keyNorm = normalizeText(k);
        const cond = normalizeText(row?.["条件"] ?? "");
        const keyOk =
          keyNorm.includes(normalizeText("⑭ロールスクリーン")) &&
          keyNorm.includes(normalizeText("ロールスクリーン"));

        if (keyOk && (cond === condNorm || keyNorm.includes(normalizeText("__-")))) {
          hit = row;
          break;
        }
      }
    }

    // 一式金額のみ
    const lump = toNum(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    // 他処理から参照したい場合
    window.__rollScreenCalc = {
      lumpK: total,
      totalK: total
    };

    return total;
  } catch (e) {
    console.error("[⑭ロールスクリーン] logRollScreenAmountFromConstruction error:", e);
    return 0;
  }
}

// =========================
// ⑥ゴンドラ 合計（Excel式準拠）
// 式: D30 + IF(AR5<=165, D86, IF(AR5<=230, D87, D88))
// ※小数点は丸めない
// =========================
export async function calcGondolaTotalByExcelFormula(explicitSpotId) {
  try {
    const spotId = resolveSpotDocId(explicitSpotId);
    if (!spotId) {
      return 0;
    }

    // 数値安全変換
    const n = (v) => {
      const x = toNumberSafe(v);
      return Number.isFinite(x) ? x : 0;
    };

    // D30（画面値）
    const D30 = n(document.getElementById("gondolaAmountDisplay")?.value);

    // AR5（㎡）: 照明と同じ取得ルート
    const sqmRaw = await getSpotSquareMeter(spotId);
    const AR5 = Number.isFinite(sqmRaw) ? sqmRaw : 0;

    // construction取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const totalNoMaster = D30; // IF側が取れないため D30のみ
      return totalNoMaster;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const catNorm = normalizeText("⑥ゴンドラ");
    const itemNorm = normalizeText("什器工事");

    // 条件文字のゆれ吸収
    const normCond = (s) =>
      normalizeText(s)
        .replace(/[~〜∼]/g, "～")
        .replace(/\s+/g, "");

    // 条件別一式金額を取得（通常検索 + キーフォールバック）
    const getLumpByCond = (condLabel) => {
      const condNorm = normCond(condLabel);

      // 1) row検索
      let hit = rows.find((row) => {
        const cat = normalizeText(row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? "");
        const item = normalizeText(row?.["項目"] ?? "");
        const cond = normCond(row?.["条件"] ?? "");
        return cat === catNorm && item === itemNorm && cond === condNorm;
      });

      // 2) keyフォールバック（例: ⑥ゴンドラ__什器工事__～165㎡）
      if (!hit) {
        for (const [k, row] of Object.entries(itemsMap)) {
          const keyNorm = normalizeText(k);
          const cond = normCond(row?.["条件"] ?? "");
          const keyOk =
            keyNorm.includes(normalizeText("⑥ゴンドラ")) &&
            keyNorm.includes(normalizeText("什器工事")) &&
            keyNorm.includes(normalizeText(condLabel));
          if (keyOk || cond === condNorm) {
            hit = row;
            break;
          }
        }
      }

      return n(hit?.["一式金額"]);
    };

    // 工事!D86:D88
    const D86 = getLumpByCond("～165㎡");
    const D87 = getLumpByCond("～230㎡");
    const D88 = getLumpByCond("230㎡超");

    // IF(AR5<=165, D86, IF(AR5<=230, D87, D88))
    const ifPart = (AR5 <= 165) ? D86 : (AR5 <= 230 ? D87 : D88);

    // Excel式本体
    const total = D30 + ifPart; // 丸めなし

    // 共有
    window.__gondolaCalc = {
      spotId,
      D30,
      AR5_sqm: AR5,
      D86,
      D87,
      D88,
      ifPart,
      totalK: total
    };

    return total;
  } catch (e) {
    console.error("[⑥ゴンドラ] calcGondolaTotalByExcelFormula error:", e);
    return 0;
  }
}

// =========================
// ⑪H&C什器 - 冷蔵内蔵ケース
// 計算: 一式金額（㎡単価/1台単価は未使用）
// =========================
export async function logHCRefrigeratedCaseTotal(explicitSpotId) {
  try {
    const spotId = resolveSpotDocId(explicitSpotId);
    if (!spotId) {
      return 0;
    }

    // construction 取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return 0;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const catNorm = normalizeText("⑪H&C什器");
    const itemNorm = normalizeText("冷蔵内蔵ケース");
    const condNorm = normalizeText("-");

    // ① 通常検索
    let hit = rows.find((row) => {
      const cat  = normalizeText(row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? "");
      const item = normalizeText(row?.["項目"] ?? "");
      const cond = normalizeText(row?.["条件"] ?? "");
      return cat === catNorm && item === itemNorm && cond === condNorm;
    });

    // ② キーフォールバック（例: ⑪H&C什器__冷蔵内蔵ケース__-）
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const keyNorm = normalizeText(k);
        const cond = normalizeText(row?.["条件"] ?? "");
        const keyOk =
          keyNorm.includes(normalizeText("⑪H&C什器")) &&
          keyNorm.includes(normalizeText("冷蔵内蔵ケース"));

        if (keyOk && (cond === condNorm || keyNorm.includes(normalizeText("__-")))) {
          hit = row;
          break;
        }
      }
    }

    // 数値化
    const lump = toNumberSafe(hit?.["一式金額"]); // 千円
    const total = Number.isFinite(lump) ? lump : 0;

    // 共有
    window.__hcFixtureCalc = {
      spotId,
      lumpK: total,
      totalK: total
    };

    return total;
  } catch (e) {
    console.error("[⑪H&C什器] logHCRefrigeratedCaseTotal error:", e);
    return 0;
  }
}

// =========================
// ⑯ドリンク什器 - 冷蔵内蔵ケース
// 計算: 一式金額（㎡単価/1台単価は未使用）
// =========================
export async function logDrinkFixtureTotal(explicitSpotId) {
  try {
    const spotId = resolveSpotDocId(explicitSpotId);
    if (!spotId) {
      
      return 0;
    }

    // construction 取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return 0;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const catNorm = normalizeText("⑯ドリンク什器");
    const itemNorm = normalizeText("冷蔵内蔵ケース");
    const condNorm = normalizeText("-");

    // ① 通常検索
    let hit = rows.find((row) => {
      const cat  = normalizeText(row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? "");
      const item = normalizeText(row?.["項目"] ?? "");
      const cond = normalizeText(row?.["条件"] ?? "");
      return cat === catNorm && item === itemNorm && cond === condNorm;
    });

    // ② キーフォールバック（例: ⑯ドリンク什器__冷蔵内蔵ケース__-）
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const keyNorm = normalizeText(k);
        const cond = normalizeText(row?.["条件"] ?? "");
        const keyOk =
          keyNorm.includes(normalizeText("⑯ドリンク什器")) &&
          keyNorm.includes(normalizeText("冷蔵内蔵ケース"));

        if (keyOk && (cond === condNorm || keyNorm.includes(normalizeText("__-")))) {
          hit = row;
          break;
        }
      }
    }

    // 数値化（千円）
    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    // 他処理で使えるように
    window.__drinkFixtureCalc = {
      spotId,
      lumpK: total,
      totalK: total
    };

    return total;
  } catch (e) {
    console.error("[⑯ドリンク什器] logDrinkFixtureTotal error:", e);
    return 0;
  }
}

// =========================
// ⑤看板・ニューデザイン 合計（Excel式準拠）
// SUM(入力!D38:D42) + IF(AR5<=165,D104,IF(AR5<=230,D105,D106))
// - D38:D42 は各表示金額を使用
// - AR5(㎡) は照明と同じく getSpotSquareMeter(spotId) を使用
// =========================
export async function calcSignNewDesignTotalByExcelFormula(explicitSpotId) {
  try {
    const spotId = resolveSpotDocId(explicitSpotId);
    if (!spotId) {
      return 0;
    }

    const n = (v) => {
      const x = toNumberSafe(v);
      return Number.isFinite(x) ? x : 0;
    };
    const readAmountById = (id) => {
      const el = document.getElementById(id);
      return n(el?.value);
    };

    // ===== 入力!D38:D42 =====
    const D38 = readAmountById("signEntranceCountAmountDisplay"); // サイン出入口の数
    const D39 = readAmountById("tentAmountDisplay");              // テント
    const D40 = readAmountById("signBaseAmountDisplay");          // サイン下地
    const D41 = readAmountById("aeonChannelAmountDisplay");       // イオンチャンネル
    const D42 = readAmountById("graphicAmountDisplay");           // グラフィック
    const sumD38D42 = D38 + D39 + D40 + D41 + D42;

    // ===== 入力!AR5（㎡）照明と同じ取得ルート =====
    const sqm = await getSpotSquareMeter(spotId); // <- 照明と同じ
    const safeSqm = Number.isFinite(sqm) ? sqm : 0;

    // ===== 工事!D104:D106（⑤看板__ニューデザイン）=====
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const totalNoMaster = sumD38D42; // マスタ無しなら加算分のみ
      return totalNoMaster;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const catNorm = normalizeText("⑤看板");
    const itemNorm = normalizeText("ニューデザイン");

    const findByCond = (condLabel) => {
      const condNorm = normalizeText(condLabel);

      // 1) 通常検索
      let hit = rows.find((row) => {
        const cat  = normalizeText(row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? "");
        const item = normalizeText(row?.["項目"] ?? "");
        const cond = normalizeText(row?.["条件"] ?? "");
        return cat === catNorm && item === itemNorm && cond === condNorm;
      });

      // 2) keyフォールバック（例: ⑤看板__ニューデザイン__～165㎡）
      if (!hit) {
        for (const [k, row] of Object.entries(itemsMap)) {
          const key = normalizeText(k);
          const cond = normalizeText(row?.["条件"] ?? "");
          const keyOk =
            key.includes(normalizeText("⑤看板")) &&
            key.includes(normalizeText("ニューデザイン"));

          if (keyOk && (cond === condNorm || key.includes(condNorm))) {
            hit = row;
            break;
          }
        }
      }

      const lump = toNumberSafe(hit?.["一式金額"]);
      return Number.isFinite(lump) ? lump : 0;
    };

    // D104, D105, D106
    const D104 = findByCond("～165㎡");
    const D105 = findByCond("～230㎡");
    const D106 = findByCond("230㎡超");

    // IF(AR5<=165,D104,IF(AR5<=230,D105,D106))
    const ifPart = safeSqm <= 165 ? D104 : (safeSqm <= 230 ? D105 : D106);

    // Excel式合計
    const total = sumD38D42 + ifPart;

    // 共有
    window.__signNewDesignCalc = {
      spotId,
      sqm: safeSqm,
      D38, D39, D40, D41, D42,
      sumD38D42,
      D104, D105, D106,
      ifPart,
      totalK: total
    };

    return total;
  } catch (e) {
    console.error("[⑤看板・ニューデザイン] calcSignNewDesignTotalByExcelFormula error:", e);
    return 0;
  }
}

// =========================
// ①設計 - 設計（照明と同じ作り）
// 計算: 一式金額 + (㎡単価 × ㎡)
// ※今回のマスタは ㎡単価="" なので実質は一式金額(593)になる想定
// =========================
export async function logDesignTotalByArea(explicitSpotId) {
  try {
    const spotId = resolveSpotDocId(explicitSpotId);
    if (!spotId) {
      
      return 0;
    }

    // ㎡取得（照明と同じ）
    const sqm = await getSpotSquareMeter(spotId);

    // construction 取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      
      return 0;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const catNorm = normalizeText("①設計");
    const itemNorm = normalizeText("設計");
    const condNorm = normalizeText("(業者名)");

    // ① 通常検索
    let hit = rows.find((row) => {
      const cat = normalizeText(row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? "");
      const item = normalizeText(row?.["項目"] ?? "");
      const cond = normalizeText(row?.["条件"] ?? "");
      return cat === catNorm && item === itemNorm && cond === condNorm;
    });

    // ② キーフォールバック（例: ①設計__設計__(業者名)）
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const keyNorm = normalizeText(k);
        const cond = normalizeText(row?.["条件"] ?? "");
        const keyOk =
          keyNorm.includes(normalizeText("①設計")) &&
          keyNorm.includes(normalizeText("設計")) &&
          keyNorm.includes(normalizeText("(業者名)"));

        if (keyOk || (cond === condNorm && keyNorm.includes(normalizeText("①設計")) && keyNorm.includes(normalizeText("設計")))) {
          hit = row;
          break;
        }
      }
    }

    // 数値化
    const lump = toNumberSafe(hit?.["一式金額"]); // 千円
    const unitSqm = toNumberSafe(hit?.["㎡単価"]); // 千円/㎡
    const safeLump = Number.isFinite(lump) ? lump : 0;
    const safeUnit = Number.isFinite(unitSqm) ? unitSqm : 0;
    const safeSqm = Number.isFinite(sqm) ? sqm : 0;

    // Excel式: 一式 + ㎡単価×㎡（丸めなし）
    let total = safeLump + (safeUnit * safeSqm);
    if (!Number.isFinite(total)) total = 0;

    // 共有（任意）
    window.__designCalc = {
      spotId,
      lumpK: safeLump,
      unitSqmK: safeUnit,
      sqm: safeSqm,
      totalK: total
    };

    return total;
  } catch (e) {
    console.error("[①設計] logDesignTotalByArea error:", e);
    
    return 0;
  }
}

// =========================
// ⑮光触媒 - 光触媒施工（照明と同じ作り）
// 計算: 一式金額 + (㎡単価 × ㎡)
// ※今回のマスタは ㎡単価="" なので実質は一式金額(86)になる想定
// =========================
export async function logPhotocatalystTotalByArea(explicitSpotId) {
  try {
    const spotId = resolveSpotDocId(explicitSpotId);
    if (!spotId) {
      
      return 0;
    }

    // ㎡取得（照明と同じ）
    const sqm = await getSpotSquareMeter(spotId);

    // construction 取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      
      return 0;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const catNorm = normalizeText("⑮光触媒");
    const itemNorm = normalizeText("光触媒施工");
    const condNorm = normalizeText("-");

    // ① 通常検索
    let hit = rows.find((row) => {
      const cat = normalizeText(row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? "");
      const item = normalizeText(row?.["項目"] ?? "");
      const cond = normalizeText(row?.["条件"] ?? "");
      return cat === catNorm && item === itemNorm && cond === condNorm;
    });

    // ② キーフォールバック（例: ⑮光触媒__光触媒施工__-）
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const keyNorm = normalizeText(k);
        const cond = normalizeText(row?.["条件"] ?? "");
        const keyOk =
          keyNorm.includes(normalizeText("⑮光触媒")) &&
          keyNorm.includes(normalizeText("光触媒施工"));

        if (keyOk && (cond === condNorm || keyNorm.includes(normalizeText("__-")))) {
          hit = row;
          break;
        }
      }
    }

    // 数値化
    const lump = toNumberSafe(hit?.["一式金額"]); // 千円
    const unitSqm = toNumberSafe(hit?.["㎡単価"]); // 千円/㎡
    const safeLump = Number.isFinite(lump) ? lump : 0;
    const safeUnit = Number.isFinite(unitSqm) ? unitSqm : 0;
    const safeSqm = Number.isFinite(sqm) ? sqm : 0;

    // Excel式: 一式 + ㎡単価×㎡（丸めなし）
    let total = safeLump + (safeUnit * safeSqm);
    if (!Number.isFinite(total)) total = 0;

    // 他処理で使えるように公開（任意）
    window.__photocatalystCalc = {
      spotId,
      lumpK: safeLump,
      unitSqmK: safeUnit,
      sqm: safeSqm,
      totalK: total
    };

    return total;
  } catch (e) {
    console.error("[⑮光触媒] logPhotocatalystTotalByArea error:", e);
    
    return 0;
  }
}

// =========================
// タバコ什器（Excel: VLOOKUP(入力!AN3, 工事!C:D, 2, FALSE) 相当）
// 入力!AN3 = spots/{spotId}.license
// 工事マスタ = settings/construction.items から
//   工事分類: 「ロッカー、電子レンジ、ポット、 酒ボード、黒イフコ、買い物かご」
//   項目: 「タバコ什器」
//   条件: license（免許可能 / 免許不可能 / わからない）
// を一致検索して 一式金額 を返す
// =========================
export async function logTobaccoFixtureByLicense(explicitSpotId) {
  try {
    const spotId = resolveSpotDocId(explicitSpotId);
    if (!spotId) {
      
      return 0;
    }

    // 1) 入力!AN3 相当（spots/{spotId}.license）
    const spotRef = doc(db, "spots", spotId);
    const spotSnap = await getDoc(spotRef);
    const spotData = spotSnap.exists() ? (spotSnap.data() || {}) : {};
    const licenseRaw = spotData.license ?? "わからない";

    // 表記ゆれ吸収
    const normalizeLicense = (v) => {
      const s = normalizeText(v).replace(/\s+/g, "");
      if (s.includes("免許可能")) return "免許可能";
      if (s.includes("免許不可能")) return "免許不可能";
      return "わからない";
    };
    const license = normalizeLicense(licenseRaw); // = 入力!AN3

    // 2) 工事マスタ取得
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      
      return 0;
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};
    const rows = Object.values(itemsMap).filter(v => v && typeof v === "object");

    const catNorm = normalizeText("ロッカー、電子レンジ、ポット、 酒ボード、黒イフコ、買い物かご");
    const itemNorm = normalizeText("タバコ什器");
    const condNorm = normalizeText(license);

    // 3) VLOOKUP相当（FALSE=完全一致）
    //    C列相当=条件(license), D列相当=一式金額
    let hit = rows.find((row) => {
      const cat = normalizeText(row?.["工事分類"] ?? row?.["カテゴリ"] ?? row?.["分類"] ?? "");
      const item = normalizeText(row?.["項目"] ?? "");
      const cond = normalizeText(row?.["条件"] ?? "");
      return cat === catNorm && item === itemNorm && cond === condNorm;
    });

    // 4) キー名フォールバック
    //    例: "ロッカー、電子レンジ、ポット、 酒ボード、黒イフコ、買い物かご__タバコ什器__免許可能"
    if (!hit) {
      for (const [k, row] of Object.entries(itemsMap)) {
        const key = normalizeText(k);
        const cond = normalizeText(row?.["条件"] ?? "");
        const keyOk =
          key.includes(normalizeText("ロッカー、電子レンジ、ポット、 酒ボード、黒イフコ、買い物かご")) &&
          key.includes(normalizeText("タバコ什器")) &&
          key.includes(condNorm);

        if (keyOk || cond === condNorm) {
          const rowItem = normalizeText(row?.["項目"] ?? "");
          if (rowItem === itemNorm) {
            hit = row;
            break;
          }
        }
      }
    }

    // 5) 金額（千円）
    const lump = toNumberSafe(hit?.["一式金額"]);
    const total = Number.isFinite(lump) ? lump : 0;

    // 任意公開
    window.__tobaccoFixtureCalc = {
      spotId,
      license,
      totalK: total
    };


    return total;
  } catch (e) {
    console.error("[タバコ什器] logTobaccoFixtureByLicense error:", e);
    
    return 0;
  }
}

// =========================
// システム費用（レジ）
// Excel式:
// D128*serviceCounter + D129*cashSelf + D130*cashless + D132*kioskSelf + D133*registerTotal
// ※台数はフォーム入力値のみを使用（Firebaseの客数レンジは不使用）
// =========================

/** 数値安全変換（カンマ・全角対応） */
function num(v, fallback = 0) {
  const s = String(v ?? "")
    .trim()
    .replace(/[０-９．－，]/g, (ch) => {
      const map = {
        "０":"0","１":"1","２":"2","３":"3","４":"4",
        "５":"5","６":"6","７":"7","８":"8","９":"9",
        "．":".","－":"-","，":","
      };
      return map[ch] ?? ch;
    })
    .replace(/,/g, "")
    .replace(/[^\d.\-]/g, "");

  const n = Number(s);
  return Number.isFinite(n) ? n : fallback;
}

/** 台数用: 整数 & 0以上に正規化 */
function numIntNonNegative(v, fallback = 0) {
  const n = Math.round(num(v, fallback));
  return n < 0 ? 0 : n;
}

/** 物件ID解決（ログ用途） */
function resolveSpotId(explicitSpotId = "") {
  const qs = new URLSearchParams(location.search);
  return (
    String(explicitSpotId || "").trim() ||
    qs.get("id") ||
    qs.get("spotId") ||
    qs.get("spot") ||
    qs.get("propertyId") ||
    sessionStorage.getItem("propertyId") ||
    sessionStorage.getItem("currentSpotId") ||
    sessionStorage.getItem("spotId") ||
    ""
  );
}

/** 入力フォームからレジ台数を取得 */
function readRegisterCountsFromUI() {
  const serviceCounter = numIntNonNegative(document.getElementById("serviceCounter")?.value, 0);
  const cashSelf      = numIntNonNegative(document.getElementById("cashSelf")?.value, 0);
  const cashless      = numIntNonNegative(document.getElementById("cashless")?.value, 0);
  const kioskSelf     = numIntNonNegative(document.getElementById("kioskSelf")?.value, 0);

  const registerTotal = serviceCounter + cashSelf + cashless + kioskSelf;

  return { serviceCounter, cashSelf, cashless, kioskSelf, registerTotal };
}

/** registerTotal入力欄へ反映（disabledでもvalueは書き込める） */
function renderRegisterTotalToUI(total) {
  const el = document.getElementById("registerTotal");
  if (!el) return;
  el.value = String(numIntNonNegative(total, 0));
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

/** serviceCounter + cashSelf + cashless + kioskSelf = registerTotal を常時同期 */
function bindRegisterTotalAutoCalcOnce() {
  const ids = ["serviceCounter", "cashSelf", "cashless", "kioskSelf"];
  const els = ids.map((id) => document.getElementById(id)).filter(Boolean);

  if (!els.length) return;

  // 多重バインド防止
  const guard = document.getElementById("registerTotal");
  if (guard?.dataset?.registerBound === "1") return;
  if (guard) guard.dataset.registerBound = "1";

  const recalc = () => {
    const { registerTotal } = readRegisterCountsFromUI();
    renderRegisterTotalToUI(registerTotal);
  };

  els.forEach((el) => {
    el.addEventListener("input", recalc);
    el.addEventListener("change", recalc);
    el.addEventListener("blur", recalc);
  });

  // 初期反映
  recalc();
}

// 初期化
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bindRegisterTotalAutoCalcOnce, { once: true });
} else {
  bindRegisterTotalAutoCalcOnce();
}

/** 固定単価のみを返す（Firestoreは参照しない） */
async function loadRegisterUnitPricesFromConstruction() {
  return {
    supportReg: 785,          // D128 サポートレジ(有人)
    cashSelfReg: 1144,        // D129 現金セルフレジ
    cashlessReg: 675,         // D130 キャッシュレスセルフレジ
    kioskReg: 550,            // D132 KIOSKセルフレジ
    relatedPerRegister: 112   // D133 レジ関連
  };
}

/**
 * システム費用（レジ）合計を計算
 * 台数はフォーム入力値のみ使用
 *
 * @param {string=} explicitSpotId
 * @returns {Promise<number>} 合計（千円）
 */
export async function logSystemRegisterTotalByCustomerForecast(explicitSpotId = "") {
  const spotId = resolveSpotId(explicitSpotId);

  // 1) 台数はUI入力から取得
  const { serviceCounter, cashSelf, cashless, kioskSelf, registerTotal } = readRegisterCountsFromUI();

  // 2) registerTotalをUIへ同期
  renderRegisterTotalToUI(registerTotal);

  // 3) 単価
  const unit = await loadRegisterUnitPricesFromConstruction();

  // 4) Excel式で計算
  const d128 = unit.supportReg * serviceCounter;
  const d129 = unit.cashSelfReg * cashSelf;
  const d130 = unit.cashlessReg * cashless;
  const d132 = unit.kioskReg * kioskSelf;
  const d133 = unit.relatedPerRegister * registerTotal;

  const totalK = d128 + d129 + d130 + d132 + d133;

  return totalK;
}

// =========================
// システム費用（その他システム）
// Excel式: SUM(工事!D134:D143)
// 係数:
// D136×2, D139×2, D140×3, D142×2
// =========================

/**
 * construction.settings から「その他システム」単価を取得（無ければ固定値）
 * 参照: settings/construction.items[キー]["1台単価"]
 */
async function loadOtherSystemUnitPricesFromConstruction() {
  // あなた指定の固定フォールバック（千円）
  const fallback = {
    d134_timeRecorder: 110,   // タイムレコーダー
    d135_keyCabinet: 170,     // 鍵管理庫
    d136_petitLapan: 65,      // プチラパン
    d137_bgm: 65,             // BGM機器
    d138_signage: 110,        // サイネージ
    d139_innerSignage: 54,    // インナーサイネージ
    d140_stb: 58,             // STB
    d141_network: 1000,       // ネットワーク
    d142_hht: 100,            // HHT
    d143_ups: 58              // 無停電装置
  };

  try {
    const snap = await getDoc(doc(db, "settings", "construction"));
    if (!snap.exists()) return fallback;

    const c = snap.data() || {};
    const p = (key) => c?.items?.[key]?.["1台単価"];

    return {
      d134_timeRecorder: num(p("システム__タイムレコーダー__-"), fallback.d134_timeRecorder),
      d135_keyCabinet: num(p("システム__鍵管理庫__-"), fallback.d135_keyCabinet),
      d136_petitLapan: num(p("システム__プチラパン__-"), fallback.d136_petitLapan),
      d137_bgm: num(p("システム__BGM機器__-"), fallback.d137_bgm),
      d138_signage: num(p("システム__サイネージ__-"), fallback.d138_signage),
      d139_innerSignage: num(p("システム__インナーサイネージ__-"), fallback.d139_innerSignage),
      d140_stb: num(p("システム__STB__-"), fallback.d140_stb),
      d141_network: num(p("システム__ネットワーク__-"), fallback.d141_network),
      d142_hht: num(p("システム__HHT__-"), fallback.d142_hht),
      d143_ups: num(p("システム__無停電装置__-"), fallback.d143_ups),
    };
  } catch (e) {
    console.warn("[その他システム] construction読込失敗。固定値で計算します。", e);
    return fallback;
  }
}

/**
 * システム費用_その他システム合計（千円）を計算してログ出力
 * Excel:
 * D134 + D135 + D136*2 + D137 + D138 + D139*2 + D140*3 + D141 + D142*2 + D143
 */
export async function logOtherSystemTotalByExcelFormula() {
  const unit = await loadOtherSystemUnitPricesFromConstruction();

  const d134 = unit.d134_timeRecorder * 1;
  const d135 = unit.d135_keyCabinet * 1;
  const d136 = unit.d136_petitLapan * 2;
  const d137 = unit.d137_bgm * 1;
  const d138 = unit.d138_signage * 1;
  const d139 = unit.d139_innerSignage * 2;
  const d140 = unit.d140_stb * 3;
  const d141 = unit.d141_network * 1;
  const d142 = unit.d142_hht * 2;
  const d143 = unit.d143_ups * 1;

  const totalK = d134 + d135 + d136 + d137 + d138 + d139 + d140 + d141 + d142 + d143;

  return totalK;
}

// =========================
// ⑫備品1(河淳) 改良版
// Excel式:
// IF(入力!AR5<=165, 工事!D108, IF(入力!AR5<=230, 工事!D109, 工事!D110))
// =========================

/** 数値安全変換（"123,456㎡" みたいな文字列にも強め） */
function numOr(v, fallback = NaN) {
  if (v == null) return fallback;
  const s = String(v).replace(/[,\s]/g, "").replace(/㎡|m2|M2|m²/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : fallback;
}

/** ラベル候補から最初に数値化できる値を返す */
function pickFirstFinite(obj, keys = []) {
  for (const k of keys) {
    const n = numOr(obj?.[k], NaN);
    if (Number.isFinite(n)) return n;
  }
  return NaN;
}

/**
 * ㎡（入力!AR5）をUIから取得
 * 優先:
 *  1) #areaDisplay
 *  2) #area
 *  3) #salesArea
 *  4) #sales-area
 *  5) [name="area"], [name="salesArea"]
 */
function getAreaM2FromUI() {
  const ids = ["areaDisplay", "area", "salesArea", "sales-area"];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) continue;
    const raw = "value" in el ? el.value : el.textContent;
    const n = numOr(raw, NaN);
    if (Number.isFinite(n)) return n;
  }

  const byNames = [
    document.querySelector('[name="area"]'),
    document.querySelector('[name="salesArea"]'),
    document.querySelector('[name="storeArea"]')
  ];
  for (const el of byNames) {
    if (!el) continue;
    const raw = "value" in el ? el.value : el.textContent;
    const n = numOr(raw, NaN);
    if (Number.isFinite(n)) return n;
  }

  return NaN;
}

/**
 * 物件ID解決（既存 resolveSpotDocId / getCurrentSpotId があれば活用）
 */
function resolveSpotIdForBihin(explicitSpotId = "") {
  try {
    // 既存ユーティリティがあれば優先
    if (typeof resolveSpotDocId === "function") {
      const x = resolveSpotDocId(explicitSpotId);
      if (x) return String(x);
    }
  } catch (_) {}

  try {
    if (typeof getCurrentSpotId === "function") {
      const x = getCurrentSpotId();
      if (x) return String(x);
    }
  } catch (_) {}

  const qs = new URLSearchParams(location.search);
  return (
    String(explicitSpotId || "").trim() ||
    qs.get("id") ||
    qs.get("spotId") ||
    qs.get("spot") ||
    qs.get("propertyId") ||
    sessionStorage.getItem("propertyId") ||
    sessionStorage.getItem("currentSpotId") ||
    sessionStorage.getItem("spotId") ||
    ""
  );
}

/**
 * 面積(㎡)を安定取得（土間工事の思想）
 * 優先順:
 *  1) UI
 *  2) 既存 getSpotSquareMeter(spotId)
 *  3) spots/{spotId} 本体フィールド
 *  4) spots/{spotId}/forms 最新ドキュメント直下
 *  5) spots/{spotId}/forms 最新ドキュメントの inputs map
 *  6) 坪換算
 */
async function getAreaM2Robust(spotId) {
  // 1) UI
  const uiArea = getAreaM2FromUI();
  if (Number.isFinite(uiArea)) {
    return { areaM2: uiArea, source: "UI" };
  }

  // 2) 既存関数（土間工事で使用）
  try {
    if (typeof getSpotSquareMeter === "function") {
      const n = await getSpotSquareMeter(spotId);
      if (Number.isFinite(n)) {
        return { areaM2: n, source: "getSpotSquareMeter(spots)" };
      }
    }
  } catch (e) {
    console.warn("[⑫備品1(河淳)] getSpotSquareMeter 失敗:", e);
  }

  // 3) spots/{spotId} 本体
  try {
    if (spotId) {
      const spotSnap = await getDoc(doc(db, "spots", spotId));
      if (spotSnap.exists()) {
        const s = spotSnap.data() || {};
        const direct = pickFirstFinite(s, [
          "area",
          "areaM2",
          "salesArea",
          "storeAreaM2",
          "squareMeter",
          "sqm",
          "面積",
          "売場面積"
        ]);
        if (Number.isFinite(direct)) {
          return { areaM2: direct, source: "spots/{spotId}" };
        }

        const tsubo = pickFirstFinite(s, ["tsuboArea", "areaTsubo", "坪数", "売場坪数"]);
        if (Number.isFinite(tsubo)) {
          return { areaM2: tsubo * 3.305785, source: "spots/{spotId} (坪換算)" };
        }
      }
    }
  } catch (e) {
    console.warn("[⑫備品1(河淳)] spots 本体から面積取得失敗:", e);
  }

  // 4,5) spots/{spotId}/forms 最新
  try {
    if (spotId) {
      const formsCol = collection(db, "spots", spotId, "forms");
      const q = query(formsCol, orderBy("savedAt", "desc"), limit(1));
      const qs = await getDocs(q);

      if (!qs.empty) {
        const d = qs.docs[0].data() || {};

        // 4) ドキュメント直下
        const direct = pickFirstFinite(d, [
          "area",
          "areaM2",
          "salesArea",
          "storeAreaM2",
          "squareMeter",
          "sqm",
          "面積",
          "売場面積"
        ]);
        if (Number.isFinite(direct)) {
          return { areaM2: direct, source: "spots/{spotId}/forms latest" };
        }

        // 5) inputs map（あなたの環境でよく使う）
        const inp = d.inputs || {};
        const inMap = pickFirstFinite(inp, [
          "area",
          "areaM2",
          "salesArea",
          "storeAreaM2",
          "squareMeter",
          "sqm",
          "面積",
          "売場面積",
          "ar5",
          "AR5"
        ]);
        if (Number.isFinite(inMap)) {
          return { areaM2: inMap, source: "spots/{spotId}/forms latest.inputs" };
        }

        // 6) 坪換算
        const tsubo1 = pickFirstFinite(d, ["tsuboArea", "areaTsubo", "坪数", "売場坪数"]);
        if (Number.isFinite(tsubo1)) {
          return { areaM2: tsubo1 * 3.305785, source: "spots/{spotId}/forms latest (坪換算)" };
        }
        const tsubo2 = pickFirstFinite(inp, ["tsuboArea", "areaTsubo", "坪数", "売場坪数"]);
        if (Number.isFinite(tsubo2)) {
          return { areaM2: tsubo2 * 3.305785, source: "spots/{spotId}/forms latest.inputs (坪換算)" };
        }
      }
    }
  } catch (e) {
    console.warn("[⑫備品1(河淳)] forms から面積取得失敗:", e);
  }

  return { areaM2: NaN, source: "not found" };
}

/**
 * construction.settings から D108/D109/D110 の一式金額を取得
 */
async function loadBihin1KawajunAmounts() {
  const fallback = { d108: 1260, d109: 1440, d110: 1710 };

  try {
    const snap = await getDoc(doc(db, "settings", "construction"));
    if (!snap.exists()) return fallback;

    const c = snap.data() || {};
    const p = (key) => c?.items?.[key]?.["一式金額"];

    return {
      d108: numOr(p("⑫備品1(河淳)__備品納品1__～165㎡"), fallback.d108),
      d109: numOr(p("⑫備品1(河淳)__備品納品1__～230㎡"), fallback.d109),
      d110: numOr(p("⑫備品1(河淳)__備品納品1__230㎡超"), fallback.d110) // ← ここも "230㎡超" に統一推奨
    };
  } catch (e) {
    console.warn("[⑫備品1(河淳)] construction 読込失敗。固定値で計算します。", e);
    return fallback;
  }
}

/**
 * ⑫備品1(河淳) をExcel式どおり計算
 */
export async function logBihin1KawajunByArea(explicitSpotId = "") {
  const spotId = resolveSpotIdForBihin(explicitSpotId);

  // 面積取得（改良版）
  const { areaM2, source } = await getAreaM2Robust(spotId);

  if (!Number.isFinite(areaM2)) {
    console.warn("[⑫備品1(河淳)] 面積(AR5)が取得できません。0を返します。", {
      spotId,
      source
    });
    return 0;
  }

  const { d108, d109, d110 } = await loadBihin1KawajunAmounts();

  let selected = 0;
  let selectedCell = "";
  let selectedCondition = "";

  if (areaM2 <= 165) {
    selected = d108;
    selectedCell = "D108";
    selectedCondition = "～165㎡";
  } else if (areaM2 <= 230) {
    selected = d109;
    selectedCell = "D109";
    selectedCondition = "～230㎡";
  } else {
    selected = d110;
    selectedCell = "D110";
    selectedCondition = "230㎡超";
  }

  return selected;
}

// =========================
// ⑬備品2(太幸) / ロッカー等
// Firebase: settings/construction.items から取得
// Excel対応:
//   - ⑬備品2(太幸) = 工事!D111
//   - ロッカー等     = 工事!D113
// =========================

/** 数値安全変換（空文字やカンマ付きにも対応） */
function toNumSafe(v, fallback = 0) {
  if (v == null) return fallback;
  const s = String(v).replace(/[,\s]/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * construction.items から「一式金額」を取得
 * @param {Object} itemsMap settings/construction の items
 * @param {string[]} keyCandidates 完全一致キー候補
 * @param {Object} fallbackFind フォールバック検索条件
 */
function getLumpFromConstruction(itemsMap, keyCandidates = [], fallbackFind = null) {
  // 1) キー完全一致優先
  for (const k of keyCandidates) {
    const row = itemsMap?.[k];
    const lump = row?.["一式金額"];
    const n = toNumSafe(lump, NaN);
    if (Number.isFinite(n)) {
      return { amount: n, hitKey: k, row };
    }
  }

  // 2) フォールバック（項目/分類/条件で走査）
  if (fallbackFind) {
    const entries = Object.entries(itemsMap || {});
    for (const [k, v] of entries) {
      const category = String(v?.["工事分類"] ?? "");
      const item = String(v?.["項目"] ?? "");
      const cond = String(v?.["条件"] ?? "");

      const catOk = !fallbackFind.category || category === fallbackFind.category;
      const itemOk = !fallbackFind.item || item === fallbackFind.item;
      const condOk = !fallbackFind.cond || cond === fallbackFind.cond;

      if (catOk && itemOk && condOk) {
        const n = toNumSafe(v?.["一式金額"], NaN);
        if (Number.isFinite(n)) {
          return { amount: n, hitKey: k, row: v };
        }
      }
    }
  }

  return { amount: 0, hitKey: "(not found)", row: null };
}

/**
 * 2項目を Firebase から取得して Excelセル対応でログ出力
 * - 工事!D111: ⑬備品2(太幸)
 * - 工事!D113: ロッカー
 *
 * @returns {Promise<{d111:number,d113:number,total:number}>}
 */
export async function logBihin2TaikoAndLockerFromConstruction() {
  try {
    const snap = await getDoc(doc(db, "settings", "construction"));
    if (!snap.exists()) {
      console.warn("[⑬備品2/ロッカー] settings/construction が存在しません。0で返します。");
      return { d111: 0, d113: 0, total: 0 };
    }

    const data = snap.data() || {};
    const itemsMap = data.items || {};

    // ---- D111: ⑬備品2(太幸)__備品納品2__- ----
    const d111Hit = getLumpFromConstruction(
      itemsMap,
      [
        "⑬備品2(太幸)__備品納品2__-"
      ],
      {
        category: "⑬備品2(太幸)",
        item: "備品納品2",
        cond: "-"
      }
    );

    // ---- D113: ロッカー、電子レンジ、ポット、酒ボード、黒イフコ、買い物かご__ロッカー__- ----
    // 分類名に半角/全角スペースゆれがあるので、候補を複数持つ
    const d113Hit = getLumpFromConstruction(
      itemsMap,
      [
        "ロッカー、電子レンジ、ポット、酒ボード、黒イフコ、買い物かご__ロッカー__-",
        "ロッカー、電子レンジ、ポット、 酒ボード、黒イフコ、買い物かご__ロッカー__-"
      ],
      null
    );

    // D113のキー完全一致で取れなかった場合、分類文字列を正規化して走査
    let d113Amount = d113Hit.amount;
    let d113Key = d113Hit.hitKey;
    let d113Row = d113Hit.row;

    if (!Number.isFinite(d113Amount) || d113Amount === 0 && d113Hit.hitKey === "(not found)") {
      const norm = (s) => String(s || "").replace(/\s+/g, "");
      const entries = Object.entries(itemsMap || {});
      for (const [k, v] of entries) {
        const cat = norm(v?.["工事分類"]);
        const item = String(v?.["項目"] ?? "");
        const cond = String(v?.["条件"] ?? "");

        if (
          cat === norm("ロッカー、電子レンジ、ポット、酒ボード、黒イフコ、買い物かご") &&
          item === "ロッカー" &&
          cond === "-"
        ) {
          d113Amount = toNumSafe(v?.["一式金額"], 0);
          d113Key = k;
          d113Row = v;
          break;
        }
      }
    }

    const d111 = toNumSafe(d111Hit.amount, 0);
    const d113 = toNumSafe(d113Amount, 0);

    return { d111, d113 };
  } catch (e) {
    console.error("[⑬備品2/ロッカー] 取得エラー:", e);
    return { d111: 0, d113: 0, total: 0 };
  }
}
