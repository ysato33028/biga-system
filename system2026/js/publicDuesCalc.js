// ./js/publicDuesCalc.js（PL反映 + Excel10年区分（平均月次）+ 構成比）
// ★税率・経年減点補正率は other-coef-settings.html で編集 → Firestore(settings/otherCoefSettings)から読む
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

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

(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";

  const INPUT_BUILDING_K = "building-cost-k"; // AI5（千円）
  // ↓ sales.html 側の入力は廃止（DOMからは読まない）
  // const INPUT_RATE_PROP = "property-tax-rate";
  // const INPUT_RATE_CITY = "city-planning-tax-rate";

  const COL_PUBLIC_DUES = "うち公租公課";
  const COL_MONTH_NO = "〇か月目";

  // ★ 生値（月別・千円）を公開
  const RAW_KEY = "__publicDuesK";

  // Firestore doc
  const OTHER_DOC_PATH = { col: "settings", doc: "otherCoefSettings" };

  // ★フォールバック（Firestoreが読めない/欠けている時）
  const DEFAULTS = {
    publicDuesRateProp: 0.0,
    publicDuesRateCity: 0.0,
    depreciationCorrByYear: [
      0.9579, 0.9309, 0.9038, 0.8803, 0.8569,
      0.8335, 0.81,   0.7866, 0.7632, 0.7397,
      0.7163, 0.6929, 0.6695, 0.646,  0.6225,
      0.5992, 0.5757, 0.5523, 0.5288, 0.5054,
      0.482,  0.4585, 0.4388, 0.4189, 0.3992,
      0.3794, 0.3596, 0.3398, 0.3228, 0.3059,
      0.2916, 0.2774, 0.2631, 0.2488, 0.2345,
      0.2294, 0.2243, 0.2191, 0.214,  0.2089,
      0.2071, 0.2053, 0.2036, 0.2018, 0.2,
      0.2,    0.2,    0.2,    0.2,    0.2,
    ],
  };

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function parseCellNumber(text) {
    const s = String(text ?? "").trim().replace(/,/g, "");
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  function fmtInt(x) {
    const fn = window.salesCalc?.fmtInt;
    if (typeof fn === "function") return fn(x);
    return Math.round(Number(x || 0)).toLocaleString();
  }

  function fmtPct1(p) {
    const fn = window.salesCalc?.fmtPct1;
    if (typeof fn === "function") return fn(p);
    return `${Number(p || 0).toFixed(1)}%`;
  }

  function ratioPct(num, den) {
    const fn = window.salesCalc?.ratioPct;
    if (typeof fn === "function") return fn(num, den);
    const a = Number(num), b = Number(den);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return 0;
    return (a / b) * 100;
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

  // ==========================
  // Firestore: otherCoefSettings 読み込み（once）
  // ==========================
  let __otherLoaded = false;
  let __other = structuredClone(DEFAULTS);

  async function loadOtherCoefOnce() {
    if (__otherLoaded) return __other;
    __otherLoaded = true;

    try {
      // 既にページ側で window.__db / window.__fs(doc/getDoc) を用意している場合はそれを優先
      if (window.__db && window.__fs?.doc && window.__fs?.getDoc) {
        const ref = window.__fs.doc(window.__db, OTHER_DOC_PATH.col, OTHER_DOC_PATH.doc);
        const snap = await window.__fs.getDoc(ref);
        if (snap.exists()) {
          const data = snap.data() || {};
          __other = mergeOther(__other, data);
          window.__otherCoefSettings = { source: "firestore(window.__db)", ...data };
        } else {
          window.__otherCoefSettings = { source: "default", reason: "doc not exists" };
        }
        return __other;
      }

      // fallback: dynamic import（sales.html が非moduleでもOK）
      const { initializeApp, getApps } = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js");
      const { getFirestore, doc, getDoc } = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js");

      const apps = getApps();
      const app = apps && apps.length ? apps[0] : initializeApp(firebaseConfig);
      const db = getFirestore(app);

      const ref = doc(db, OTHER_DOC_PATH.col, OTHER_DOC_PATH.doc);
      const snap = await getDoc(ref);

      if (snap.exists()) {
        const data = snap.data() || {};
        __other = mergeOther(__other, data);
        window.__otherCoefSettings = { source: "firestore(dynamic)", ...data };
      } else {
        window.__otherCoefSettings = { source: "default", reason: "doc not exists" };
      }
    } catch (e) {
      window.__otherCoefSettings = { source: "default", reason: e?.message || String(e) };
      __other = structuredClone(DEFAULTS);
    }

    return __other;
  }

  function mergeOther(base, data) {
    const out = structuredClone(base);

    const rp = Number(data.publicDuesRateProp);
    const rc = Number(data.publicDuesRateCity);
    if (Number.isFinite(rp)) out.publicDuesRateProp = rp;
    if (Number.isFinite(rc)) out.publicDuesRateCity = rc;

    // depreciationCorrByYear は配列（50要素）想定。要素数が違えば base を採用
    const arr = data.depreciationCorrByYear;
    if (Array.isArray(arr) && arr.length === out.depreciationCorrByYear.length) {
      out.depreciationCorrByYear = arr.map(v => {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
      });
    }

    return out;
  }

  function getCorrRateByMonthNo(monthNo, corrArr) {
    // Excel: ROUNDUP(W/12,0)
    const yearNo = Math.max(1, Math.ceil(monthNo / 12));
    const idx = Math.min(corrArr.length - 1, yearNo - 1);
    return Number(corrArr[idx]);
  }

  // ===== Excel 10年区分（平均月次）=====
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

  /**
   * 公租公課（PL!P列）Excel式に一致
   * 年1: SUM(P...)/(15-AT1)
   * 年2-4: /12
   * 年5+: /(12*6-3+AT1)
   * 10年: /120
   */
  function computePublicDues10yExcel(monthlyK, sales10yKey) {
    const key = sales10yKey;
    if (!key?.ranges) return null;

    const { ranges } = key;
    const mNo = Number(key.mNo); // AT1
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
    const denomY5 = (12 * 6 - 3 + mNo); // 69 + AT1
    const denom10 = 120;

    return {
      y1: safeDiv(sumY1, denomY1),
      y2: safeDiv(sumY2, denomY2),
      y3: safeDiv(sumY3, denomY3),
      y4: safeDiv(sumY4, denomY4),
      y5plus: safeDiv(sumY5, denomY5),
      y10total: safeDiv(sum10, denom10),
      debug: { mNo, ranges, sums: { sumY1, sumY2, sumY3, sumY4, sumY5, sum10 } }
    };
  }

  function renderPublicDues10yExcel(summary) {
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

    setVal("publicdues10y_y1", summary.y1);
    setVal("publicdues10y_y2", summary.y2);
    setVal("publicdues10y_y3", summary.y3);
    setVal("publicdues10y_y4", summary.y4);
    setVal("publicdues10y_y5plus", summary.y5plus);
    setVal("publicdues10y_total", summary.y10total);

    if (base) {
      setRatio("publicdues10y_y1_ratio", ratioPct(summary.y1, base.y1));
      setRatio("publicdues10y_y2_ratio", ratioPct(summary.y2, base.y2));
      setRatio("publicdues10y_y3_ratio", ratioPct(summary.y3, base.y3));
      setRatio("publicdues10y_y4_ratio", ratioPct(summary.y4, base.y4));
      setRatio("publicdues10y_y5plus_ratio", ratioPct(summary.y5plus, base.y5plus));
      setRatio("publicdues10y_total_ratio", ratioPct(summary.y10total, base.y10total));
    }
  }

  async function applyPublicDues() {
    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const tableEl = plBody.closest("table");

    const idxPublic = findColumnIndexByHeaderText(tableEl, COL_PUBLIC_DUES);
    if (idxPublic < 0) {
      console.warn(`[publicDuesCalc] ヘッダ「${COL_PUBLIC_DUES}」列が見つかりません`);
      return;
    }

    const idxMonthNo = findColumnIndexByHeaderText(tableEl, COL_MONTH_NO);

    // ✅ buildingK は sales.html 入力（AI5）
    const buildingK = toNumber(document.getElementById(INPUT_BUILDING_K)?.value);

    // ✅ Firestoreから税率・補正率を取得
    const other = await loadOtherCoefOnce();
    const rateProp = toNumber(other.publicDuesRateProp);
    const rateCity = toNumber(other.publicDuesRateCity);
    const taxRateSum = rateProp + rateCity;

    const corrArr = Array.isArray(other.depreciationCorrByYear)
      ? other.depreciationCorrByYear
      : DEFAULTS.depreciationCorrByYear;

    const rows = Array.from(plBody.querySelectorAll("tr"));
    const n = rows.length;
    if (n === 0) return;

    const rawArr = new Array(n).fill(0);

    rows.forEach((tr, rowIdx) => {
      ensureCellCount(tr, Math.max(idxPublic, idxMonthNo) + 1);

      // W（〇か月目）取得：無ければ rowIdx+1
      let monthNo = rowIdx + 1;
      if (idxMonthNo >= 0) {
        const w = parseCellNumber(tr.children[idxMonthNo]?.textContent);
        if (w > 0) monthNo = w;
      }

      const corr = getCorrRateByMonthNo(monthNo, corrArr);

      // Excel式：AI5*(B6+B7)*corr/12（千円/月）
      const duesK = buildingK * taxRateSum * corr / 12;

      rawArr[rowIdx] = duesK;

      tr.children[idxPublic].textContent = fmtInt(duesK);
      tr.children[idxPublic].dataset.raw = String(duesK);
    });

    // 公開（生値）
    window[RAW_KEY] = rawArr;

    // ★Excel区分10年サマリー＋構成比
    const key = window.__sales10yKey;
    const summary = computePublicDues10yExcel(window[RAW_KEY], key);
    window.__publicDues10yExcel = summary;
    renderPublicDues10yExcel(summary);

    window.__publicDuesDebug = {
      buildingK,
      firestoreKey: "settings/otherCoefSettings",
      rateProp,
      rateCity,
      taxRateSum,
      usedCorrLen: corrArr.length,
      rawArr,
      summary,
      note: "unit=thousand-yen/month. rates & corr loaded from Firestore."
    };
    document.dispatchEvent(new CustomEvent("publicduescalc:updated", { detail: window.__publicDuesDebug }));
  }

  function rafApply() {
    requestAnimationFrame(() => requestAnimationFrame(() => applyPublicDues()));
  }

  function bootstrap() {
    const btn = document.getElementById(BTN_ID);
    if (btn) btn.addEventListener("click", rafApply);

    document.addEventListener("salescalc:updated", rafApply);

    // building-cost-k を変えたら追従（税率は編集ページで変えるので、ここでは不要）
    const b = document.getElementById(INPUT_BUILDING_K);
    if (b) {
      b.addEventListener("input", () => applyPublicDues());
      b.addEventListener("change", () => applyPublicDues());
    }

    applyPublicDues();
    setTimeout(applyPublicDues, 0);
  }

  window.publicDuesCalc = { recalc: applyPublicDues };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();
