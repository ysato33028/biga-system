// ./js/construction.js
"use strict";

import {
  initializeApp,
  getApps,
  getApp
} from "https://www.gstatic.com/firebasejs/9.6.1/firebase-app.js";

import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/9.6.1/firebase-firestore.js";

// Firebase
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

/**
 * 形式: [工事分類, 項目, 条件, 一式金額, ㎡単価, 1台単価]
 */
const DEFAULT_ROWS = [
  ["②内装","タイプ(排水・タイル)","新築フリスタ",600,3.9,""],
  ["②内装","タイプ(排水・タイル)","新築一棟所有",650,3.9,""],
  ["②内装","タイプ(排水・タイル)","新築区分所有",650,3.9,""],
  ["②内装","タイプ(排水・タイル)","居抜フリスタ",720,7.5,""],
  ["②内装","タイプ(排水・タイル)","居抜一棟所有",720,7.5,""],
  ["②内装","タイプ(排水・タイル)","居抜区分所有",300,11.4,""],
  ["②内装","タイプ(電気設備)","新築フリスタ",1900,"",""],
  ["②内装","タイプ(電気設備)","新築一棟所有",1900,"",""],
  ["②内装","タイプ(電気設備)","新築区分所有",1900,"",""],
  ["②内装","タイプ(電気設備)","居抜フリスタ",2200,"",""],
  ["②内装","タイプ(電気設備)","居抜一棟所有",2200,"",""],
  ["②内装","タイプ(電気設備)","居抜区分所有",2200,"",""],
  ["②内装","仮設工事","～165㎡",400,"",""],
  ["②内装","仮設工事","～230㎡",500,"",""],
  ["②内装","仮設工事","230㎡超",600,"",""],
  ["②内装","敷地状況","都心、国道沿い",350,"",""],
  ["②内装","敷地状況","国道沿い・バス通り",250,"",""],
  ["②内装","敷地状況","上記以外の道路",150,"",""],
  ["②内装","敷地状況","駐車場等、搬入場所あり",0,"",""],
  ["②内装","引き渡し状態","スケルトン（事前解体無し）",0,0,""],
  ["②内装","引き渡し状態","WC等、小規模解体",500,0,""],
  ["②内装","引き渡し状態","先行解体",0,"",""],
  ["②内装","引き渡し状態","現状 事務所仕様",0,40,""],
  ["②内装","引き渡し状態","現状 飲食等（間仕切多）",0,50,""],
  ["②内装","外構工事・駐車場","駐車場無し",0,"",""],
  ["②内装","外構工事・駐車場","駐車場有り",200,"",150],
  ["②内装","サッシ工事・出入口","新築既存利用",150,"",""],
  ["②内装","サッシ工事・出入口","既存利用",400,"",""],
  ["②内装","サッシ工事・出入口","新規自動ドア",1200,"",""],
  ["②内装","サッシ工事・出入口","シャッター等新規ワイド～6ｍ",1300,"",""],
  ["②内装","サッシ工事・出入口","シャッター等新規ワイド6～12ｍ",2000,"",""],
  ["②内装","サッシ解体","サッシ解体無し",0,"",""],
  ["②内装","サッシ解体","サッシ解体有り",600,"",""],
  ["②内装","サッシ解体","フロント外壁込み解体",1500,"",""],
  ["②内装","土間工事・飲食対応等","無し・不明",0,0,""],
  ["②内装","土間工事・飲食対応等","～150",180,9.5,""],
  ["②内装","土間工事・飲食対応等","～300",200,14.5,""],
  ["②内装","防水","地下有り",0,6,""],
  ["②内装","防水","地下無し",0,0,""],
  ["②内装","軽鉄ボード工事・天井","天井新規・不明",150,5,""],
  ["②内装","軽鉄ボード工事・天井","スケルトン天井、既存利用",300,0,""],
  ["②内装","軽鉄ボード工事・壁","壁新規・不明","",7.8,""],
  ["②内装","軽鉄ボード工事・壁","既存利用","",0,""],
  ["②内装","左官工事・犬走り","土間補修必要・不明",900,"",""],
  ["②内装","左官工事・犬走り","土間補修不要",100,"",""],
  ["②内装","室外機置場","1階",400,"",""],
  ["②内装","室外機置場","2～3階",600,"",""],
  ["②内装","室外機置場","4～5階",800,"",""],
  ["②内装","休憩室","無し",0,"",""],
  ["②内装","休憩室","休憩室4名まで",500,"",""],
  ["②内装","休憩室","会議室10名まで",850,"",""],
  ["②内装","金属工事","-",155,"",""],
  ["②内装","塗装工事","-",200,"",""],
  ["②内装","内外装工事","-",240,"",""],
  ["②内装","雑工事","-",580,"",""],
  ["④空調","空調工事","区画整形 □",2300,"",""],
  ["④空調","空調工事","区画不整形 凹",2800,"",""],
  ["⑦間仕切り","間仕切り工事","(間仕切り)壁新規・不明",800,"",""],
  ["⑦間仕切り","間仕切り工事","(間仕切り)既存利用",1200,"",""],
  ["③冷設","冷凍","9枚",15000,"",""],
  ["③冷設","冷凍","15枚",17000,"",""],
  ["③冷設","冷凍","18枚",18000,"",""],
  ["③冷設","冷凍","24枚+冷凍プレハブ",21000,"",""],
  ["③冷設","農産","6尺",0,"",""],
  ["③冷設","農産","9尺",165,"",""],
  ["③冷設","畜産","6尺",0,"",""],
  ["③冷設","畜産","9尺",165,"",""],
  ["③冷設","畜産","12尺",385,"",""],
  ["③冷設","デリカ","12尺",0,"",""],
  ["③冷設","デリカ","15尺",150,"",""],
  ["③冷設","デリカ","18尺",550,"",""],
  ["③冷設","ウォークイン","17尺（3＋4）",0,"",""],
  ["③冷設","ウォークイン","20尺（4＋4）",150,"",""],
  ["③冷設","機械室","機械室必要or不明",1300,"",""],
  ["③冷設","機械室","機械室不要",0,"",""],
  ["③冷設、④空調","室外機置場","1階",0,"",""],
  ["③冷設、④空調","室外機置場","2～3階",400,"",""],
  ["③冷設、④空調","室外機置場","4～5階",600,"",""],
  ["⑧照明","照明器具納品","-",0,3.3275,""],
  ["⑩床材","床材納品","-",0,1.755,""],
  ["⑨シャッター","シャッター工事","-",160,"",""],
  ["⑭ロールスクリーン","ロールスクリーン","-",40,"",""],
  ["⑥ゴンドラ","ゴンドラ","D495",0,"",""],
  ["⑥ゴンドラ","ゴンドラ","D545",300,"",""],
  ["⑥ゴンドラ","什器工事","～165㎡",1400,"",""],
  ["⑥ゴンドラ","什器工事","～230㎡",1700,"",""],
  ["⑥ゴンドラ","什器工事","230㎡超",1900,"",""],
  ["⑪H&C什器","冷蔵内蔵ケース","-",450,"",""],
  ["⑯ドリンク什器","冷蔵内蔵ケース","-",408,"",""],
  ["⑤看板","サイン出入口","出入口1か所",1000,"",""],
  ["⑤看板","サイン出入口","出入口2か所",1500,"",""],
  ["⑤看板","テント","有り",600,"",""],
  ["⑤看板","テント","無し",0,"",""],
  ["⑤看板","サイン下地","外壁取付け",100,"",""],
  ["⑤看板","サイン下地","門型下地",2000,"",""],
  ["⑤看板","イオンチャンネル","袖看板1か所",400,"",""],
  ["⑤看板","イオンチャンネル","袖看板2か所",800,"",""],
  ["⑤看板","イオンチャンネル","ポール看板（4m未満）",1500,"",""],
  ["⑤看板","イオンチャンネル","ポール看板（4m超）",5000,"",""],
  ["⑤看板","イオンチャンネル","スタンドサイン",170,"",""],
  ["⑤看板","グラフィック","ガラス面4面まで",750,"",""],
  ["⑤看板","グラフィック","ガラス面5面以上",1200,"",""],
  ["⑤看板","ニューデザイン","～165㎡",600,"",""],
  ["⑤看板","ニューデザイン","～230㎡",800,"",""],
  ["⑤看板","ニューデザイン","230㎡超",1000,"",""],
  ["①設計","設計","(業者名)",593,"",""],
  ["⑫備品1(河淳)","備品納品1","～165㎡",1260,"",""],
  ["⑫備品1(河淳)","備品納品1","～230㎡",1440,"",""],
  ["⑫備品1(河淳)","備品納品1","230㎡超",1710,"",""],
  ["⑬備品2(太幸)","備品納品2","-",500,"",""],
  ["⑮光触媒","光触媒施工","-",86,"",""],
  ["ロッカー、電子レンジ、ポット、\n酒ボード、黒イフコ、買い物かご","ロッカー","-",40,"",""],
  ["ロッカー、電子レンジ、ポット、\n酒ボード、黒イフコ、買い物かご","タバコ什器","免許可能",228,"",""],
  ["ロッカー、電子レンジ、ポット、\n酒ボード、黒イフコ、買い物かご","タバコ什器","免許不可能",0,"",""],
  ["ロッカー、電子レンジ、ポット、\n酒ボード、黒イフコ、買い物かご","タバコ什器","わからない",0,"",""],
  ["⑰用途変更","用途の問題","既存物販（問題なし）",0,"",""],
  ["⑰用途変更","用途の問題","用途変更必要",650,"",""],
  ["⑰用途変更","用途の問題","用途変更不可",0,"",""],
  ["標準外工事","B工事","","","",""],
  ["標準外工事","全館自火報","","","",""],
  ["標準外工事","アスベスト","対応不要",0,"",""],
  ["標準外工事","アスベスト","封じ込め",3500,"",""],
  ["標準外工事","アスベスト","解体撤去",5000,"",""],
  ["明渡し","明渡し状態","スケルトン",3500,"",""],
  ["明渡し","明渡し状態","動産撤去",3500,"",""],
  ["明渡し","明渡し状態","事務所・その他",9000,"",""],
  ["レジ","レジ本体","サポートレジ(有人)","","",785],
  ["レジ","レジ本体","現金セルフレジ","","",1144],
  ["レジ","レジ本体","キャッシュレスセルフレジ",0,"",675],
  ["レジ","レジ本体","キャッシュレスセルフレジ(シームレス)",400,"",330],
  ["レジ","レジ本体","KIOSKセルフレジ","","",550],
  ["レジ","レジ関連","水物袋台他、レジキッティング、\nリーダーライターキッティング、NEWデザインレジシート","","",112],
  ["システム","タイムレコーダー","-","","",110],
  ["システム","鍵管理庫","-","","",170],
  ["システム","プチラパン","-","","",65],
  ["システム","BGM機器","-","","",65],
  ["システム","サイネージ","-","","",110],
  ["システム","インナーサイネージ","-","","",54],
  ["システム","STB","-","","",58],
  ["システム","ネットワーク","-","","",1000],
  ["システム","HHT","-","","",100],
  ["システム","無停電装置","-","","",58]
];

const EDIT_COLS = [3, 4, 5]; // 一式金額, ㎡単価, 1台単価

let rows = getDefaultRows();

let tbody = null;
let statusEl = null;
let btnSave = null;

function deepCloneRows(src) {
  if (typeof structuredClone === "function") {
    return structuredClone(src);
  }
  return src.map(r => Array.isArray(r) ? [...r] : r);
}

function getDefaultRows() {
  return normalizeShape(deepCloneRows(DEFAULT_ROWS));
}

function setStatus(msg) {
  if (statusEl) statusEl.textContent = msg;
}

function asNumberOrBlank(v) {
  if (v === "" || v == null) return "";
  if (typeof v === "string" && v.trim() === "直接入力") return "直接入力";
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : "";
}

function fmt(v) {
  if (v === "" || v == null) return "";
  if (typeof v === "string") return v; // 直接入力
  const n = Number(v);
  if (!Number.isFinite(n)) return "";
  return Number.isInteger(n) ? String(n) : String(n);
}

function normalizeShape(arr) {
  return arr.map(r => {
    const row = Array.isArray(r) ? [...r] : ["","","","","",""];
    while (row.length < 6) row.push("");
    return row.slice(0, 6);
  });
}

function normalizeValue(v) {
  if (v === "" || v == null) return "";
  if (typeof v === "string" && v.trim() === "直接入力") return "直接入力";

  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : v;
}

function buildRowKey(group, item, cond) {
  return `${group ?? ""}__${item ?? ""}__${cond ?? ""}`.replaceAll(".", "・");
}

function render() {
  if (!tbody) return;

  tbody.innerHTML = "";
  const frag = document.createDocumentFragment();

  rows.forEach((r, i) => {
    const tr = document.createElement("tr");

    [0, 1, 2].forEach(ci => {
      const td = document.createElement("td");
      td.className = "readonly";
      td.textContent = r[ci] ?? "";
      tr.appendChild(td);
    });

    for (const ci of EDIT_COLS) {
      const td = document.createElement("td");
      td.className = "num";

      const inp = document.createElement("input");
      inp.className = "num";
      inp.type = "text";
      inp.inputMode = "decimal";
      inp.value = fmt(r[ci]);
      inp.dataset.row = String(i);
      inp.dataset.col = String(ci);
      inp.addEventListener("change", onEdit);

      td.appendChild(inp);
      tr.appendChild(td);
    }

    frag.appendChild(tr);
  });

  tbody.appendChild(frag);
}

function onEdit(e) {
  const inp = e.target;
  const i = Number(inp.dataset.row);
  const ci = Number(inp.dataset.col);
  const v = inp.value.trim();

  if (!Number.isInteger(i) || !Number.isInteger(ci) || !rows[i]) return;

  if (v === "") {
    rows[i][ci] = "";
    inp.value = "";
    return;
  }

  if (v === "直接入力") {
    rows[i][ci] = "直接入力";
    inp.value = "直接入力";
    return;
  }

  const n = asNumberOrBlank(v);
  if (n === "") {
    inp.value = fmt(rows[i][ci]);
    setStatus(`数値として解釈できません: 行${i + 1}`);
    return;
  }

  rows[i][ci] = n;
  inp.value = fmt(n);
}

function buildConstructionItems(rowData) {
  const items = {};

  for (const r of rowData) {
    const group = r[0] ?? "";
    const item = r[1] ?? "";
    const cond = r[2] ?? "";
    const key = buildRowKey(group, item, cond);

    items[key] = {
      "工事分類": group,
      "項目": item,
      "条件": cond,
      "一式金額": normalizeValue(r[3]),
      "㎡単価": normalizeValue(r[4]),
      "1台単価": normalizeValue(r[5])
    };
  }

  return items;
}

function mergeStoredItemsToRows(storedItems, baseRows) {
  const merged = normalizeShape(baseRows.map(r => [...r]));
  const matchedKeys = new Set();

  // 既存定義(DEFAULT_ROWS)にあるものは順番そのままで上書き
  for (let i = 0; i < merged.length; i++) {
    const r = merged[i];
    const key = buildRowKey(r[0], r[1], r[2]);
    const item = storedItems[key];
    if (!item) continue;

    merged[i][3] = normalizeValue(item["一式金額"]);
    merged[i][4] = normalizeValue(item["㎡単価"]);
    merged[i][5] = normalizeValue(item["1台単価"]);
    matchedKeys.add(key);
  }

  // Firestore側にだけ存在する追加行があれば末尾に付与
  for (const [key, item] of Object.entries(storedItems)) {
    if (matchedKeys.has(key)) continue;

    const group = item?.["工事分類"] ?? "";
    const rowItem = item?.["項目"] ?? "";
    const cond = item?.["条件"] ?? "";

    if (group === "" && rowItem === "" && cond === "") continue;

    merged.push([
      group,
      rowItem,
      cond,
      normalizeValue(item?.["一式金額"]),
      normalizeValue(item?.["㎡単価"]),
      normalizeValue(item?.["1台単価"])
    ]);
  }

  return normalizeShape(merged);
}

async function loadConstructionFromFirestore() {
  const ref = doc(db, "settings", "construction");
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    rows = getDefaultRows();
    setStatus("Firestore未登録のため初期値を表示しています。");
    return;
  }

  const data = snap.data() || {};

  // 旧形式 rows 配列がある場合にも対応
  if (Array.isArray(data.rows)) {
    rows = normalizeShape(data.rows);
    setStatus("Firestoreから読込しました。");
    return;
  }

  if (data.items && typeof data.items === "object") {
    rows = mergeStoredItemsToRows(data.items, getDefaultRows());
    setStatus("Firestoreから読込しました。");
    return;
  }

  rows = getDefaultRows();
  setStatus("Firestoreデータ形式を確認できないため初期値を表示しています。");
}

async function saveConstructionToFirestore(rowData) {
  const ref = doc(db, "settings", "construction");
  const items = buildConstructionItems(rowData);

  await setDoc(ref, {
    items,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

async function onSaveClick() {
  const ok = window.confirm("上書き保存しますか？");
  if (!ok) {
    setStatus("保存をキャンセルしました。");
    return;
  }

  if (btnSave) btnSave.disabled = true;
  setStatus("保存中...");

  try {
    await saveConstructionToFirestore(rows);
    setStatus("Firestoreに保存しました（settings/construction）");
    alert("保存が完了しました。");
  } catch (e) {
    console.error(e);
    const msg = `保存に失敗しました: ${e?.message || e}`;
    setStatus(msg);
    alert(msg);
  } finally {
    if (btnSave) btnSave.disabled = false;
  }
}

async function init() {
  tbody = document.getElementById("tbody");
  statusEl = document.getElementById("status");
  btnSave = document.getElementById("btnSave");

  if (!tbody) {
    console.error("tbody が見つかりません。");
    return;
  }

  if (btnSave) {
    btnSave.addEventListener("click", onSaveClick);
  }

  setStatus("Firestoreから読込中...");

  try {
    await loadConstructionFromFirestore();
  } catch (e) {
    console.error(e);
    rows = getDefaultRows();
    setStatus(`読込に失敗したため初期値を表示しています: ${e?.message || e}`);
  }

  render();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}