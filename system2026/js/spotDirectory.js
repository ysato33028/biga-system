// ./js/spotDirectory.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-app.js";
import {
  getFirestore,
  collection,
  query,
  orderBy,
  limit,
  startAfter,
  getDocs,
  where,
} from "https://www.gstatic.com/firebasejs/9.6.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyB6W5BFWF2F4N9PAMAPFQCZgeHzs0mQZgs",
  authDomain: "biga-1151f.firebaseapp.com",
  projectId: "biga-1151f",
  storageBucket: "biga-1151f.firebasestorage.app",
  messagingSenderId: "143231196199",
  appId: "1:143231196199:web:e77ea690698a5e2c1f4202"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

const LIST_ID = "spotList";
const STATUS_ID = "spotListStatus";
const SEARCH_ID = "spotSearch";
const BTN_SEARCH = "btnSpotSearch";
const BTN_CLEAR = "btnSpotClear";
const BTN_PREV = "btnSpotPrev";
const BTN_NEXT = "btnSpotNext";

const PAGE_SIZE = 15;

// ページング用
let lastDoc = null;
let prevStack = []; // 前へ戻る用（lastDocを積む）
let currentMode = { type: "recent", token: "" }; // recent | token
let currentDocs = []; // 現在表示中の docs（Data）

function byId(id) { return document.getElementById(id); }

function setStatus(msg) {
  const el = byId(STATUS_ID);
  if (el) el.textContent = msg || "";
}

function normalizeText(s) {
  let t = String(s ?? "").trim();
  if (t.normalize) t = t.normalize("NFKC");
  t = t.replace(/\s+/g, " ").trim();
  return t;
}

/**
 * 検索トークンを1つ作る（array-contains用）
 * 例：「国分寺 富士本」→ "国分寺"（まずは1語目）
 * ※複数語AND検索はFirestoreだと面倒なので、まずは1語目で十分運用。
 */
function pickToken(q) {
  const t = normalizeText(q);
  if (!t) return "";
  const parts = t.split(/[ \u3000,]+/g).filter(Boolean);
  return parts[0] || "";
}

function renderList(items) {
  const root = byId(LIST_ID);
  if (!root) return;

  root.innerHTML = "";

  if (!items.length) {
    root.innerHTML = `<div style="color:#666;">該当する物件がありません</div>`;
    return;
  }

  const wrap = document.createElement("div");
  wrap.style.display = "grid";
  wrap.style.gridTemplateColumns = "1fr";
  wrap.style.gap = "6px";

  for (const it of items) {
    const card = document.createElement("button");
    card.type = "button";
    card.style.textAlign = "left";
    card.style.padding = "10px";
    card.style.border = "1px solid #ddd";
    card.style.borderRadius = "8px";
    card.style.background = "#fff";
    card.style.cursor = "pointer";

    const name = it.spotName || it.spotNameNorm || "(物件名なし)";
    const handover = it.handoverDateStr || it.handoverDate || "";
    const rentK = (it.rentK != null && it.rentK !== "") ? `${it.rentK}千円/月` : "";
    const years = (it.contractYears != null && it.contractYears !== "") ? `${it.contractYears}年` : "";

    card.innerHTML = `
      <div style="font-weight:700;">${escapeHtml(name)}</div>
      <div style="color:#666; font-size:12px; margin-top:4px;">
        spotId: ${escapeHtml(it.spotId || it.id || "")}
      </div>
      <div style="margin-top:6px; font-size:13px;">
        引渡: ${escapeHtml(handover || "-")} / 賃料: ${escapeHtml(rentK || "-")} / 契約年数: ${escapeHtml(years || "-")}
      </div>
    `;

    // クリックしたら「フォームへ反映」を投げる
    card.addEventListener("click", () => {
      const spotId = it.spotId || it.id;
      if (!spotId) return;

      // カスタムイベントで別JSへ渡す（依存を薄くする）
      window.dispatchEvent(new CustomEvent("spot:selected", { detail: { spotId } }));
    });

    wrap.appendChild(card);
  }

  root.appendChild(wrap);
}

function escapeHtml(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// ---- Firestore取得（最近順 / token検索） ----
async function fetchRecent({ afterDoc = null } = {}) {
  const ref = collection(db, "spots");
  const base = query(ref, orderBy("updatedAt", "desc"), limit(PAGE_SIZE));
  const q = afterDoc ? query(ref, orderBy("updatedAt", "desc"), startAfter(afterDoc), limit(PAGE_SIZE)) : base;
  const snap = await getDocs(q);

  const items = [];
  snap.forEach(d => items.push({ id: d.id, ...d.data() }));

  return { items, last: snap.docs[snap.docs.length - 1] || null };
}

async function fetchByToken(token, { afterDoc = null } = {}) {
  // ✅ インデックス不要にするため、orderByを外す
  // array-contains のみで取得し、クライアント側で updatedAt を使って並べ替える

  const ref = collection(db, "spots");

  // ページングを厳密にやるのが難しいため、
  // まずは最大件数を少し多めに引いてフィルタ＆ソートしてから表示する
  const TAKE = 60;

  const q = query(
    ref,
    where("spotNameTokens", "array-contains", token),
    limit(TAKE)
  );

  const snap = await getDocs(q);

  const items = [];
  snap.forEach(d => items.push({ id: d.id, ...d.data() }));

  // updatedAt が Timestamp の場合もあるので注意してソート
  const toMs = (v) => {
    if (!v) return 0;
    if (typeof v.toMillis === "function") return v.toMillis();
    if (v.seconds) return v.seconds * 1000;
    return 0;
  };

  items.sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt));

  // ページング（簡易）：先頭PAGE_SIZE件だけ返す
  const pageItems = items.slice(0, PAGE_SIZE);

  // lastDoc を返しても startAfter に使えないので null
  // （「次へ」は最近順モードでは効く、検索モードは簡易でOK）
  return { items: pageItems, last: null };
}

// ---- 操作 ----
async function loadFirstPage(mode) {
  setStatus("読み込み中...");
  lastDoc = null;
  prevStack = [];
  currentMode = mode;
  const { items, last } = await load(mode, null);
  currentDocs = items;
  lastDoc = last;
  renderList(items);
  setStatus(`${items.length}件`);
}

async function loadNextPage() {
  // ✅ token検索は簡易版（ページングなし）
  if (currentMode.type === "token") {
    alert("検索結果はページング未対応です（必要なら対応します）");
    return;
  }
  if (!lastDoc) return;
  setStatus("読み込み中...");
  prevStack.push(lastDoc);

  const { items, last } = await load(currentMode, lastDoc);
  currentDocs = items;
  lastDoc = last;

  renderList(items);
  setStatus(`${items.length}件`);
}

async function loadPrevPage() {
  // Firestoreは「前ページ」を直接取得しづらいので
  // ここでは簡易に「最初から再実行」＋スタック数に応じた再フェッチ…は重い。
  // → 運用上は「前へ」はいったん “最初に戻す” にする（軽くて壊れない）。
  // 必要なら本格ページングに拡張します。
  await loadFirstPage(currentMode);
}

async function load(mode, afterDoc) {
  if (mode.type === "token") {
    return await fetchByToken(mode.token, { afterDoc });
  }
  return await fetchRecent({ afterDoc });
}

// ---- bind ----
function bind() {
  const btnSearch = byId(BTN_SEARCH);
  const btnClear = byId(BTN_CLEAR);
  const btnPrev = byId(BTN_PREV);
  const btnNext = byId(BTN_NEXT);
  const input = byId(SEARCH_ID);

  btnSearch?.addEventListener("click", async () => {
    const token = pickToken(input?.value || "");
    if (!token) {
      await loadFirstPage({ type: "recent", token: "" });
      return;
    }
    await loadFirstPage({ type: "token", token });
  });

  btnClear?.addEventListener("click", async () => {
    if (input) input.value = "";
    await loadFirstPage({ type: "recent", token: "" });
  });

  btnNext?.addEventListener("click", loadNextPage);
  btnPrev?.addEventListener("click", loadPrevPage);

  // Enterで検索
  input?.addEventListener("keydown", async (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      btnSearch?.click();
    }
  });

  // 初期は最近順
  loadFirstPage({ type: "recent", token: "" }).catch(err => {
    console.error(err);
    setStatus("読み込み失敗");
    alert(`物件一覧の読み込みに失敗: ${String(err?.message || err)}`);
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bind);
} else {
  bind();
}
