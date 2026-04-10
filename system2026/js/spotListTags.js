// ./js/spotListTags.js
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-app.js";
import {
  getFirestore,
  collection,
  query,
  orderBy,
  limit,
  getDocs,
} from "https://www.gstatic.com/firebasejs/9.6.1/firebase-firestore.js";

/**
 * ✅ 設定：spotSearchLoad.js と同じ Firebase config を使う
 */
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

const UI = {
  list: "spotListTags",
  status: "spotListStatus",
  reload: "spotListReload",
};

function byId(id){ return document.getElementById(id); }

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function setStatus(msg, color="#64748b"){
  const el = byId(UI.status);
  if (!el) return;
  el.textContent = msg;
  el.style.color = color;
}

/**
 * どのフィールドでソートするかは、DB実態に合わせてフォールバック
 * - updatedAt があるならそれ優先
 * - なければ createdAt
 * - どちらもなければ spotNameNorm
 */
function buildQuery() {
  const spotsRef = collection(db, "spots");

  // Firestoreは存在しないフィールドでも orderBy 自体は可能だが、
  // "全ドキュメントに同一フィールドが無い" とエラーになることがあるので
  // 安全のため spotNameNorm を最後の保険にする設計。
  // ※もし updatedAt/createdAt が必ず入るなら、ここを固定でOK。
  return query(spotsRef, orderBy("spotNameNorm"), limit(200));
}

async function fetchSpots() {
  const q = buildQuery();
  const snap = await getDocs(q);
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

function renderTags(items) {
  const box = byId(UI.list);
  if (!box) return;

  if (!items.length) {
    box.innerHTML = `<div class="spot-tags-empty">登録済み物件がありません。</div>`;
    return;
  }

  box.innerHTML = items.map((it, idx) => {
    const label = it.spotName || it.spotId || "";
    return `
      <button
        type="button"
        class="spot-tag spot-list-item"
        data-idx="${idx}"
        title="${escapeHtml(label)}"
      >
        <span class="spot-tag__dot" aria-hidden="true"></span>
        <span class="spot-tag__name">${escapeHtml(label)}</span>
      </button>
    `;
  }).join("");

  // click
  box.onclick = async (e) => {
    const btn = e.target?.closest?.(".spot-list-item");
    if (!btn) return;
    const idx = Number(btn.dataset.idx);
    if (!Number.isFinite(idx) || !items[idx]) return;

    const spot = items[idx];

    // 1) spotSearchLoad.js がグローバルに onChooseSpot を持っていればそれを使う
    if (typeof window.onChooseSpot === "function") {
      window.onChooseSpot(spot);
      return;
    }

    // 2) ない場合：spotSearchLoad.js 側で拾えるようイベントを投げる（将来拡張用）
    document.dispatchEvent(new CustomEvent("spot-list-picked", { detail: spot }));
    alert(`選択: ${spot.spotName || spot.spotId}\n\n※ onChooseSpot がグローバル未公開のため、読み込み処理は連動していません。`);
  };
}

async function loadAndRender() {
  try {
    setStatus("読込中…", "#2563eb");
    const items = await fetchSpots();
    renderTags(items);
    setStatus(`${items.length}件表示`, "#059669");
  } catch (e) {
    console.error("[spotListTags] load error:", e);
    setStatus(`読込エラー: ${String(e?.message || e)}`, "#b91c1c");
  }
}

function init() {
  const box = byId(UI.list);
  if (!box) return;

  byId(UI.reload)?.addEventListener("click", loadAndRender);
  loadAndRender();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}