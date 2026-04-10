// ./js/spotSave.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  collection,
  addDoc,
  serverTimestamp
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

/** 文字列のゆれを潰す（検索/ID安定化用） */
function normalizeText(s) {
  let t = String(s ?? "").trim();
  if (t.normalize) t = t.normalize("NFKC");
  t = t.replace(/\s+/g, " ");
  t = t.replace(/[‐-‒–—―ー−]/g, "-");
  t = t.replace(/[，、]/g, ",");
  t = t.replace(/[（(]/g, "(").replace(/[）)]/g, ")");
  return t.trim();
}

/** Firestore docId に向けて安全化（/ などを除去） */
function safeDocId(s) {
  const t = normalizeText(s);
  const safe = t.replace(/[\/#?[\]]/g, "_");
  return safe.replace(/_+/g, "_").slice(0, 180) || "unknown";
}

/** spotId：同一物件は同一spotに集約するため「物件名ベース」にする（推奨） */
function buildSpotIdFromName(spotName) {
  return safeDocId(spotName || "unknown");
}

/** YYYY-MM だけ抜き出す（なければ ""） */
function toYearMonth(dateStr) {
  const s = normalizeText(dateStr);
  const m = s.match(/^(\d{4})\/(\d{2})\/\d{2}$/);
  if (!m) return "";
  return `${m[1]}-${m[2]}`;
}

/** 検索補助トークン（簡易） */
function buildTokens(spotName) {
  const t = normalizeText(spotName);
  if (!t) return [];
  return Array.from(
    new Set(
      t.split(/[ \u3000,]+/g)
        .flatMap(x => x.split(/(?<=[市区町村]|丁目|番|号)/g))
        .map(x => x.trim())
        .filter(Boolean)
    )
  );
}

/** normalized を軽くクレンジング（undefinedを落とす・文字列正規化） */
function sanitizeNormalized(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined) continue;
    if (typeof v === "string") out[k] = normalizeText(v);
    else out[k] = v;
  }
  return out;
}

/**
 * ✅ spots/{spotId} を upsert し、spots/{spotId}/imports に履歴を残す
 * 戻り値： { ok:true, spotId, existed, importId }
 */
export async function saveSpotFromNormalized(normalized, meta = {}, options = {}) {
  const confirmEnabled = options.confirm !== false;
  const alertEnabled = options.alert !== false;

  const normalizedSafe = sanitizeNormalized(normalized);

  const spotNameNorm = normalizeText(normalizedSafe?.spotName ?? "");
  const handoverDateStr = normalizeText(normalizedSafe?.handoverDate ?? "");
  const handoverMonth = toYearMonth(handoverDateStr);

  const spotId = meta.spotId ? safeDocId(meta.spotId) : buildSpotIdFromName(spotNameNorm || "unknown");

  if (!spotNameNorm) {
    if (confirmEnabled) {
      const ok = window.confirm("物件名（spotName）が空です。\nunknown物件として新規保存しますか？");
      if (!ok) return { ok: false, reason: "cancelled" };
    }
  }

  const spotRef = doc(db, "spots", spotId);
  const snap = await getDoc(spotRef);
  const existed = snap.exists();

  if (confirmEnabled) {
    const msg = existed
      ? `同じ物件が既に保存されています。\n上書き保存しますか？\n\nspotId: ${spotId}\n物件名: ${spotNameNorm || "(空)"}`
      : `新規保存しますか？\n\nspotId: ${spotId}\n物件名: ${spotNameNorm || "(空)"}`;
    const ok = window.confirm(msg);
    if (!ok) return { ok: false, reason: "cancelled" };
  }

  const spotPayload = {
    ...normalizedSafe,

    spotId,
    spotName: spotNameNorm,
    spotNameNorm,
    spotNameTokens: buildTokens(spotNameNorm),

    handoverDateStr: handoverDateStr || "",
    handoverMonth: handoverMonth || "",

    updatedAt: serverTimestamp(),
    ...(existed ? {} : { createdAt: serverTimestamp() }),

    source: {
      type: "excel",
      fileName: meta.fileName || "",
      importedAt: serverTimestamp()
    }
  };

  await setDoc(spotRef, spotPayload, { merge: true });

  const importsRef = collection(db, "spots", spotId, "imports");
  const importDoc = await addDoc(importsRef, {
    type: "excel",
    fileName: meta.fileName || "",
    importedAt: serverTimestamp(),
    spotId,
    spotNameNorm,
    handoverMonth: handoverMonth || "",
    normalized: normalizedSafe
  });

  if (alertEnabled) {
    window.alert(existed ? "データが上書きされました" : "新規データとして保存されました");
  }

  return { ok: true, spotId, existed, importId: importDoc.id };
}
