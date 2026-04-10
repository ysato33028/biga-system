// ./js/spotApplyToForm.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc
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

function byId(id) { return document.getElementById(id); }

function setInputValue(id, value) {
  const el = byId(id);
  if (!el) return;

  const tag = el.tagName?.toLowerCase();
  const v = (value == null) ? "" : String(value);

  if (tag === "input" || tag === "textarea") {
    el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }

  if (tag === "select") {
    // value が存在しない場合は空にして「選んでください」に戻す運用
    const has = Array.from(el.options || []).some(op => op.value === v);
    el.value = has ? v : "";
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

/**
 * Firestoreの spots ドキュメント → 入力フォームへ反映
 * ※あなたのフォームIDに合わせて増やす
 */
function applySpotToForm(spot) {
  // 例：物件名（フォーム側にあるなら）
  // setInputValue("spotName", spot.spotName);

  // すでにあなたのフォームにあるもの（例）
  setInputValue("rent-start-date", spot.handoverDateStr || spot.handoverDate || ""); // 賃料発生日に引渡を入れてるなら
  setInputValue("yearsToCalc", spot.contractYears ?? ""); // hiddenがあるなら
  setInputValue("wage-pattern", spot.wagePattern ?? "");

  // もしフォームに下記があるなら（あなたのHTML次第でON）
  // setInputValue("contract-type", spot.contractType ?? "");
  // setInputValue("contract-area", spot.contractTsubo ?? "");
  // setInputValue("salesfloor-area", spot.salesfloorTsubo ?? "");
  // setInputValue("layout", spot.layout ?? "");
  // setInputValue("license", spot.license ?? "");
  // setInputValue("bl", spot.bl ?? "");
  // setInputValue("parking", spot.parking ?? "");
  // setInputValue("dev-meeting-date", spot.devMeetingDate ?? "");
  // setInputValue("hq-meeting-date", spot.hqMeetingDate ?? "");

  // select初期状態の仕様（Excel前は空白スタート）に合わせる：
  // spot側に値が無ければ "" にして「選んでください」に戻す
  setInputValue("area-type", spot.areaType ?? "");
  setInputValue("operation-mode", spot.operationMode ?? "");
}

async function loadSpotAndApply(spotId) {
  const ref = doc(db, "spots", spotId);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    alert("物件データが見つかりませんでした");
    return;
  }
  const spot = snap.data();
  applySpotToForm(spot);
  alert(`物件をフォームに反映しました：${spot.spotName || spotId}`);
}

// 一覧側（spotDirectory.js）からイベントで受け取る
function bind() {
  window.addEventListener("spot:selected", async (e) => {
    try {
      const spotId = e?.detail?.spotId;
      if (!spotId) return;
      await loadSpotAndApply(spotId);
    } catch (err) {
      console.error(err);
      alert(`反映エラー: ${String(err?.message || err)}`);
    }
  });
}

bind();
