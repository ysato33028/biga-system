// ./js/noCancelCalc.js
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-app.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-firestore.js";

(() => {
  "use strict";

  const BTN_ID = "btnCalc";

  // 入力ID（既存）
  const ID_RENT_YEN = "rent-yen"; // 千円/月（入力）
  const ID_BUILDING_K = "building-cost-k"; // 千円
  const ID_CONST_10Y_K = "construction-total-10y"; // 千円（内装等工事金額）
  const ID_CA_K = "construction-assistance-k"; // 千円
  const ID_CA_MONTHS = "construction-assistance-months"; // 回収期間（支払回数）
  const ID_HANDOVER_K = "handover-condition"; // select（明渡し状態）

  // 追加した入力ID
  const ID_NO_CANCEL_YEARS = "no-cancel-years"; // 不解約期間（年）
  const ID_WITHDRAW_YEARS = "withdraw-risk-years"; // 撤退リスク（年）

  // 出力ID
  const OUT = {
    riskNote: "noCancelRiskNote",
    termNote: "noCancelTermNote",

    rentResidual: "nc_rentResidual_k",
    rentK: "nc_rent_k",
    elapsedM: "nc_elapsed_m",
    remainingM: "nc_remaining_m",

    investUnrec: "nc_investUnrecovered_k",
    buildingK: "nc_building_k",
    constructionK: "nc_construction_k",
    recoveredInvestK: "nc_recoveredInvest_k",

    caUnrec: "nc_caUnrecovered_k",
    caK: "nc_ca_k",
    recoveredCaK: "nc_recoveredCa_k",

    restoreK: "nc_restore_k",
    totalK: "nc_total_k",

    // 追加
    restoreNote: "nc_restore_note",
  };

  // ===== Firebase =====
  const firebaseConfig = {
    apiKey: "AIzaSyDqef5qbsnybAyB4LxbrBgvNi8aMECbObA",
    authDomain: "mybas2026.firebaseapp.com",
    projectId: "mybas2026",
    storageBucket: "mybas2026.firebasestorage.app",
    messagingSenderId: "1086446936746",
    appId: "1:1086446936746:web:068b7f08ee915e418166d3",
    measurementId: "G-F11QWBHFEH"
  };

  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  const db = getFirestore(app);

  // construction.items cache
  let __constructionItemsCache = null;

  const byId = (id) => document.getElementById(id);

  // 数値取得（空なら fallback）
  const num = (id, fallback = 0) => {
    const el = byId(id);
    if (!el) return fallback;
    const raw = String(el.value ?? "").trim();
    if (raw === "") return fallback;
    const v = parseFloat(raw);
    return Number.isFinite(v) ? v : fallback;
  };

  const toNumber = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  const clamp0 = (v) => (v < 0 ? 0 : v);

  // 千円表示：0は「-」、それ以外は「#,###千円」
  const fmtK = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n) || Math.abs(n) < 0.0005) return "-";
    const r = Math.round(n); // Excelに寄せて整数表示
    return r.toLocaleString("ja-JP") + "千円";
  };

  const fmtMonth = (m) => {
    const n = Math.round(Number(m) || 0);
    return `${n}か月`;
  };

  const setText = (id, text) => {
    const el = byId(id);
    if (el) el.textContent = text;
  };

  async function getConstructionItems() {
    if (__constructionItemsCache) return __constructionItemsCache;
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : {};
    __constructionItemsCache = data?.items || {};
    return __constructionItemsCache;
  }

  // 明渡し状態（select値）→ 一式金額（千円）
  async function getRestoreCostByHandoverCondition(condition) {
    if (!condition) return 0;
    const items = await getConstructionItems();
    const key = `明渡し__明渡し状態__${condition}`;
    const row = items?.[key];
    if (!row) return 0;
    return toNumber(row["一式金額"]);
  }

  // handover-condition 要素から復旧費を得る
  // select想定。もし number input が残っていても値が数値ならそのまま使えるよう後方互換
  async function resolveRestoreK() {
    const el = byId(ID_HANDOVER_K);
    if (!el) return 0;

    const tag = (el.tagName || "").toLowerCase();
    const raw = String(el.value ?? "").trim();

    // 後方互換: number input で直接千円入力の場合
    if (tag === "input" && raw !== "" && !Number.isNaN(Number(raw))) {
      return toNumber(raw);
    }

    // select（スケルトン / 動産撤去 / 事務所・その他）
    const condition = raw;
    const restoreK = await getRestoreCostByHandoverCondition(condition);

    // デバッグ・他処理用にdataset保持
    el.dataset.amount = String(restoreK);

    return restoreK;
  }

  async function recalcNoCancel() {
    // 入力（撤退リスクは空なら 2 を採用＝初期値意図）
    const noCancelYears = Math.max(0, Math.round(num(ID_NO_CANCEL_YEARS, 0)));
    const withdrawYears = Math.max(0, Math.round(num(ID_WITHDRAW_YEARS, 2)));

    // rent-yen は「千円/月」入力（例：800）として扱う
    const rentK = num(ID_RENT_YEN, 0); // 千円/月（入力値そのまま）
    const rentYen = rentK * 1000;      // 円/月（必要なら内部用に保持）
    void rentYen;

    const buildingK = num(ID_BUILDING_K, 0); // F6
    const constructionK = num(ID_CONST_10Y_K, 0); // F7
    const caK = num(ID_CA_K, 0); // F9
    const caMonths = Math.round(num(ID_CA_MONTHS, 0)); // 回収期間

    // ★ 原状回復費用（千円）: Firestoreから取得
    const restoreK = await resolveRestoreK();

    // 追加：明渡し状態の表示文言
    const handoverEl = byId(ID_HANDOVER_K);
    const handoverCondition = String(handoverEl?.value ?? "").trim();
    const handoverLabel = handoverCondition || "-";
    setText(OUT.restoreNote, `撤退時は${handoverLabel}で明け渡し`);

    // 経過月数 F4 = 撤退リスク（年）×12
    const elapsedMonths = withdrawYears * 12;

    // 不解約期間残月数 = 不解約期間×12 - 経過月数
    const remainingMonths = clamp0(noCancelYears * 12 - elapsedMonths);

    // 残賃料 = 賃料(千円) × 不解約期間残月数
    const rentResidualK = rentK * remainingMonths;

    // 撤退時点累計回収額（投資）F8 = ((F6/240)+(F7/120))*F4
    const recoveredInvestK = ((buildingK / 240) + (constructionK / 120)) * elapsedMonths;

    // 投資未回収 = F7 - F8（マイナスは0扱い）
    const investUnrecoveredK = clamp0(constructionK - recoveredInvestK);

    // 建設協力金：撤退まで回収額 = (F9/回収期間)*F4、未償還 = IFERROR(F9 - 回収額, 0)
    let recoveredCaK = NaN;
    let caUnrecoveredK = 0;
    if (caMonths > 0) {
      recoveredCaK = (caK / caMonths) * elapsedMonths;
      caUnrecoveredK = clamp0(caK - recoveredCaK);
    } else {
      recoveredCaK = NaN;
      caUnrecoveredK = 0; // IFERROR → 0
    }

    // 合計
    const totalK = rentResidualK + investUnrecoveredK + caUnrecoveredK + restoreK;

    // ★連動表示（withdraw-risk-years と同期）
    setText(OUT.riskNote, `※開店${withdrawYears}年後撤退リスク`);
    setText(OUT.termNote, `※不解約期間${noCancelYears}年`);

    // 表示（残賃料）
    setText(OUT.rentResidual, fmtK(rentResidualK));
    setText(OUT.rentK, fmtK(rentK));
    setText(OUT.elapsedM, fmtMonth(elapsedMonths));
    setText(OUT.remainingM, fmtMonth(remainingMonths));

    // 表示（投資未回収）
    setText(OUT.investUnrec, fmtK(investUnrecoveredK));
    setText(OUT.buildingK, fmtK(buildingK));
    setText(OUT.constructionK, fmtK(constructionK));
    setText(OUT.recoveredInvestK, fmtK(recoveredInvestK));

    // 表示（建設協力金）
    setText(OUT.caUnrec, fmtK(caUnrecoveredK));
    setText(OUT.caK, fmtK(caK));
    setText(OUT.recoveredCaK, Number.isFinite(recoveredCaK) ? fmtK(recoveredCaK) : "-");

    // 表示（原状回復費用）
    setText(OUT.restoreK, fmtK(restoreK));

    // 表示（合計）
    setText(OUT.totalK, fmtK(totalK));

    // デバッグ
    window.__noCancelDebug = {
      noCancelYears,
      withdrawYears,
      rentK,
      buildingK,
      constructionK,
      caK,
      caMonths,
      restoreK,
      elapsedMonths,
      remainingMonths,
      totalK
    };
  }

  function bind() {
    // 初回
    recalcNoCancel().catch(console.error);

    // 計算ボタン
    const btn = byId(BTN_ID);
    if (btn) {
      btn.addEventListener("click", () => {
        recalcNoCancel().catch(console.error);
      });
    }

    // 入力の変更で即時更新
    const watchIds = [
      ID_NO_CANCEL_YEARS,
      ID_WITHDRAW_YEARS,
      ID_RENT_YEN,
      ID_BUILDING_K,
      ID_CONST_10Y_K,
      ID_CA_K,
      ID_CA_MONTHS,
      ID_HANDOVER_K,
    ];

    watchIds.forEach((id) => {
      const el = byId(id);
      if (!el) return;

      el.addEventListener("input", () => {
        recalcNoCancel().catch(console.error);
      });
      el.addEventListener("change", () => {
        recalcNoCancel().catch(console.error);
      });
    });

    // 他スクリプト再計算後にも追従したい場合（任意）
    document.addEventListener("salescalc:updated", () => {
      recalcNoCancel().catch(console.error);
    });
  }

  document.addEventListener("DOMContentLoaded", bind);
})();
