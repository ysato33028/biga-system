// ./js/depreciation20Calc.js
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-app.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/9.6.1/firebase-firestore.js";

(() => {
  "use strict";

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

  // ===== 入力（千円）=====
  const INPUT_BUILDING_ID = "building-cost-k";
  const INPUT_HANDOVER_ID = "handover-condition"; // select想定

  // ===== PL表 =====
  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";

  // ★ PL表の該当列ヘッダ
  const TARGET_HEADER_TEXT = "うち20年償却";

  // ★ 生値（月別配列）引き継ぎキー
  const RAW_20Y_KEY = "__depr20K"; // 千円 / 月別

  // ★ 20年償却：240ヶ月
  const TERM_MONTHS = 240;

  // Firestore items cache
  let __constructionItemsCache = null;

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function fmtInt(n) {
    return Math.round(Number(n || 0)).toLocaleString();
  }

  function fmtNum3(n) {
    const fn = window.salesCalc?.fmtNum3; // あればそれ優先
    if (typeof fn === "function") return fn(n);
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: 3,
      maximumFractionDigits: 3,
    }).format(Number(n || 0));
  }

  function findColumnIndexByHeaderText(tableEl, headerText) {
    if (!tableEl) return -1;
    const ths = tableEl.querySelectorAll("thead th");
    for (let i = 0; i < ths.length; i++) {
      const t = (ths[i].textContent || "").trim();
      if (t === headerText) return i;
    }
    return -1;
  }

  function ensureCellCount(tr, count) {
    while (tr.children.length < count) {
      const td = document.createElement("td");
      td.textContent = "";
      tr.appendChild(td);
    }
  }

  function sumArr(arr, s, e) {
    const a = Array.isArray(arr) ? arr : [];
    const start = Math.max(0, s ?? 0);
    const end = Math.min(a.length - 1, e ?? (a.length - 1));
    if (end < start) return 0;
    let acc = 0;
    for (let i = start; i <= end; i++) acc += Number(a[i] ?? 0);
    return acc;
  }

  function safeDiv(a, b) {
    return (Number.isFinite(a) && Number.isFinite(b) && b !== 0) ? (a / b) : 0;
  }

  function ratioPct(num, den) {
    const fn = window.salesCalc?.ratioPct;
    if (typeof fn === "function") return fn(num, den);
    const a = Number(num), b = Number(den);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return 0;
    return (a / b) * 100;
  }

  function fmtPct1(p) {
    const fn = window.salesCalc?.fmtPct1;
    if (typeof fn === "function") return fn(p);
    return `${Number(p || 0).toFixed(1)}%`;
  }

  /**
   * Firestore: settings/construction の items を取得
   */
  async function getConstructionItems() {
    if (__constructionItemsCache) return __constructionItemsCache;
    const ref = doc(db, "settings", "construction");
    const snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : {};
    __constructionItemsCache = data?.items || {};
    return __constructionItemsCache;
  }

  /**
   * 明渡し条件から一式金額(千円)を取得
   * key: 明渡し__明渡し状態__スケルトン など
   */
  async function getHandoverAmountByCondition(condition) {
    if (!condition) return 0;
    const items = await getConstructionItems();
    const key = `明渡し__明渡し状態__${condition}`;
    const row = items?.[key];
    if (!row) return 0;
    return toNumber(row["一式金額"]);
  }

  /**
   * handover-condition(select) の選択値に応じて dataset.amount に千円を格納
   */
  async function syncHandoverAmountFromSelect() {
    const handoverEl = document.getElementById(INPUT_HANDOVER_ID);
    if (!handoverEl) return 0;

    const condition = String(handoverEl.value || "").trim();
    const amount = await getHandoverAmountByCondition(condition);
    handoverEl.dataset.amount = String(amount);

    return amount;
  }

  /**
   * ★Excel式に合わせた「10年区分（平均月次）」の集計
   * 元データ（月別）は20年償却(240ヶ月)でも、区分集計の分母はExcel通り：
   * 年1: SUM(L2:...)/(15-AT1)
   * 年2-4: /12
   * 年5+: /(12*6-3+AT1)
   * 10年: /120
   *
   * ※ranges は salesCalc の __sales10yKey.ranges を流用
   */
  function computeBldDepr20yExcel(monthlyK, sales10yKey) {
    const key = sales10yKey;
    if (!key?.ranges) return null;

    const { ranges } = key;
    const mNo = Number(key.mNo); // AT1相当（3..14）
    if (!Number.isFinite(mNo)) return null;

    const sumY1 = sumArr(monthlyK, 0, ranges.y1_end);
    const sumY2 = sumArr(monthlyK, ranges.y2_start, ranges.y2_end);
    const sumY3 = sumArr(monthlyK, ranges.y3_start, ranges.y3_end);
    const sumY4 = sumArr(monthlyK, ranges.y4_start, ranges.y4_end);
    const sumY5 = sumArr(monthlyK, ranges.y5_start, ranges.y10_end);
    const sum10 = sumArr(monthlyK, 0, ranges.y10_end);

    const denomY1 = (15 - mNo);
    const denomY2 = 12;
    const denomY3 = 12;
    const denomY4 = 12;
    const denomY5 = (12 * 6 - 3 + mNo); // = 69 + AT1
    const denom10 = 120;

    return {
      y1: safeDiv(sumY1, denomY1),
      y2: safeDiv(sumY2, denomY2),
      y3: safeDiv(sumY3, denomY3),
      y4: safeDiv(sumY4, denomY4),
      y5plus: safeDiv(sumY5, denomY5),
      y10total: safeDiv(sum10, denom10),
      debug: {
        mNo,
        sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 },
        denoms: { denomY1, denomY2, denomY3, denomY4, denomY5, denom10 },
        ranges
      }
    };
  }

  function renderBldDepr20yExcel(summary) {
    if (!summary) return;

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = fmtInt(v);
    };

    const setRatio = (id, pct) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = fmtPct1(pct);
    };

    const base = window.__sales10yBase; // 売上（分母）

    setVal("blddepr20y_y1", summary.y1);
    setVal("blddepr20y_y2", summary.y2);
    setVal("blddepr20y_y3", summary.y3);
    setVal("blddepr20y_y4", summary.y4);
    setVal("blddepr20y_y5plus", summary.y5plus);
    setVal("blddepr20y_total", summary.y10total);

    if (base) {
      setRatio("blddepr20y_y1_ratio", ratioPct(summary.y1, base.y1));
      setRatio("blddepr20y_y2_ratio", ratioPct(summary.y2, base.y2));
      setRatio("blddepr20y_y3_ratio", ratioPct(summary.y3, base.y3));
      setRatio("blddepr20y_y4_ratio", ratioPct(summary.y4, base.y4));
      setRatio("blddepr20y_y5plus_ratio", ratioPct(summary.y5plus, base.y5plus));
      setRatio("blddepr20y_total_ratio", ratioPct(summary.y10total, base.y10total));
    }
  }

  async function apply20yDepreciationToPL() {
    const buildingEl = document.getElementById(INPUT_BUILDING_ID);
    const handoverEl = document.getElementById(INPUT_HANDOVER_ID);
    const plBody = document.getElementById(PL_BODY_ID);
    if (!buildingEl || !handoverEl || !plBody) return;

    const tableEl = plBody.closest("table");
    const colIdx = findColumnIndexByHeaderText(tableEl, TARGET_HEADER_TEXT);
    if (colIdx < 0) {
      console.warn(`[depreciation20Calc] ヘッダ「${TARGET_HEADER_TEXT}」列が見つかりません`);
      return;
    }

    // 建設費（通常input）
    const building = toNumber(buildingEl.value); // 千円

    // 明渡し（select値 -> Firestoreの一式金額）
    const handover = await syncHandoverAmountFromSelect(); // 千円

    // ★20年償却：最初の240ヶ月だけ定額、それ以降0
    const monthly = (building + handover) / TERM_MONTHS; // 千円/月

    const rows = Array.from(plBody.querySelectorAll("tr"));
    const n = rows.length;

    const raw = Array.from({ length: n }, (_, i) => (i < TERM_MONTHS ? monthly : 0));
    window[RAW_20Y_KEY] = raw.map(toNumber);

    // PL表へ反映（各月）
    rows.forEach((tr, i) => {
      ensureCellCount(tr, colIdx + 1);
      tr.children[colIdx].textContent = fmtNum3(raw[i]);
    });

    // ★10年区分（Excel式）＋構成比（売上分母）
    const key = window.__sales10yKey;
    const bld20y = computeBldDepr20yExcel(window[RAW_20Y_KEY], key);
    window.__bldDepr20yExcel = bld20y;
    renderBldDepr20yExcel(bld20y);

    // Debug & event
    window.__depr20Debug = {
      building,
      handover,
      handoverCondition: String(handoverEl.value || ""),
      monthly,
      termMonths: TERM_MONTHS,
      n
    };

    document.dispatchEvent(
      new CustomEvent("depr20calc:updated", {
        detail: { building, handover, monthly, raw: window[RAW_20Y_KEY], bld20y }
      })
    );
  }

  function attach() {
    // ① 計算ボタンに追従
    const btn = document.getElementById(BTN_ID);
    if (btn) {
      btn.addEventListener("click", () => {
        requestAnimationFrame(() => {
          apply20yDepreciationToPL().catch(err => {
            console.error("[depreciation20Calc] btn click error:", err);
          });
        });
      });
    }

    // ② salesCalcが再描画したら追従（行が作り直されるため）
    document.addEventListener("salescalc:updated", () => {
      requestAnimationFrame(() => {
        apply20yDepreciationToPL().catch(err => {
          console.error("[depreciation20Calc] salescalc:updated error:", err);
        });
      });
    });

    // ③ 入力が変わったら即反映
    [INPUT_BUILDING_ID, INPUT_HANDOVER_ID].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;

      el.addEventListener("input", () => {
        apply20yDepreciationToPL().catch(err => {
          console.error(`[depreciation20Calc] input(${id}) error:`, err);
        });
      });

      el.addEventListener("change", () => {
        apply20yDepreciationToPL().catch(err => {
          console.error(`[depreciation20Calc] change(${id}) error:`, err);
        });
      });
    });

    // ④ 初期表示（読み込み順の保険付き）
    apply20yDepreciationToPL().catch(err => {
      console.error("[depreciation20Calc] init error:", err);
    });

    setTimeout(() => {
      apply20yDepreciationToPL().catch(err => {
        console.error("[depreciation20Calc] init timeout error:", err);
      });
    }, 0);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", attach);
  } else {
    attach();
  }
})();
