// ./js/opCashFlowCalc.js
// 営業CF = 店舗営業利益 + 減価償却費計（unit=thousand-yen）
(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";
  const COL_OP_CF = "営業CF";

  const RAW_OPCF_KEY = "__opCfK";
  const RAW_DEPR_TOTAL_KEY = "__deprTotalK";
  const RAW_STORE_OP_KEY   = "__storeOpProfitK";

  // ★PL data-col（あなたのHTMLに合わせて調整）
  const PL_COL = {
    deprTotal: "depr_total",       // 減価償却費計
    storeOp:   "store_op_profit",  // 店舗営業利益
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

  function formatNumberWithCommas(n, digits = 0) {
    if (!Number.isFinite(n)) return "";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(n);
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

  function getArrayOrNull(name, len) {
    const a = window[name];
    if (Array.isArray(a) && a.length >= len) return a;
    return null;
  }

  function readMonthlyArrayFromPL(plBody, dataCol, len) {
    const trs = Array.from(plBody.querySelectorAll("tr"));
    if (trs.length < len) return null;

    const arr = new Array(len).fill(0);
    for (let i = 0; i < len; i++) {
      const td = trs[i]?.querySelector(`td[data-col="${dataCol}"]`);
      arr[i] = td ? parseCellNumber(td.textContent) : 0;
    }
    return arr;
  }

  function pickDeprTotalArray(plBody, n) {
    const raw = getArrayOrNull(RAW_DEPR_TOTAL_KEY, n);
    if (raw) return { arr: raw.map(toNumber), source: RAW_DEPR_TOTAL_KEY };

    const dbg = window.__deprTotalDebug;
    const totals = dbg?.totals ?? dbg?.deprTotalK ?? dbg?.deprK;
    if (Array.isArray(totals) && totals.length >= n) return { arr: totals.map(toNumber), source: "__deprTotalDebug.*" };

    const fromPL = readMonthlyArrayFromPL(plBody, PL_COL.deprTotal, n);
    if (fromPL) return { arr: fromPL.map(toNumber), source: `pl(data-col="${PL_COL.deprTotal}")` };

    return { arr: Array.from({ length: n }, () => 0), source: "zeros" };
  }

  function pickStoreOpArray(plBody, n) {
    const raw = getArrayOrNull(RAW_STORE_OP_KEY, n);
    if (raw) return { arr: raw.map(toNumber), source: RAW_STORE_OP_KEY };

    const dbg = window.__storeOpProfitDebug;
    const storeOpK = dbg?.storeOpK ?? dbg?.storeOpProfitK ?? dbg?.storeOpArr;
    if (Array.isArray(storeOpK) && storeOpK.length >= n) return { arr: storeOpK.map(toNumber), source: "__storeOpProfitDebug.*" };

    const fromPL = readMonthlyArrayFromPL(plBody, PL_COL.storeOp, n);
    if (fromPL) return { arr: fromPL.map(toNumber), source: `pl(data-col="${PL_COL.storeOp}")` };

    return { arr: Array.from({ length: n }, () => 0), source: "zeros" };
  }

  function applyOperatingCF() {
    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const tableEl = plBody.closest("table");
    const idxOpCf = findColumnIndexByHeaderText(tableEl, COL_OP_CF);
    if (idxOpCf < 0) {
      console.warn("[opCashFlowCalc] 必要な列が見つかりません", { idxOpCf, COL_OP_CF });
      return;
    }

    const rows = Array.from(plBody.querySelectorAll("tr"));
    const n = rows.length;
    if (!n) return;

    const deprPick  = pickDeprTotalArray(plBody, n);
    const storePick = pickStoreOpArray(plBody, n);

    const opCfK = Array.from({ length: n }, (_, i) => {
      return toNumber(deprPick.arr[i]) + toNumber(storePick.arr[i]);
    });

    window[RAW_OPCF_KEY] = opCfK;

    rows.forEach((tr, i) => {
      ensureCellCount(tr, idxOpCf + 1);
      tr.children[idxOpCf].textContent = formatNumberWithCommas(opCfK[i], 0);
      tr.children[idxOpCf].dataset.raw = String(opCfK[i]);
    });

    // ✅ 先頭3ヶ月を式の材料で照合
    const sample = [];
    for (let i = 0; i < Math.min(3, n); i++) {
      sample.push({
        monthIndex: i + 1,
        storeOp: storePick.arr[i],
        deprTotal: deprPick.arr[i],
        opCF: opCfK[i],
        check: (storePick.arr[i] + deprPick.arr[i]) - opCfK[i], // 0なら一致
      });
    }
    

    window.__opCfDebug = {
      note: "op cf = storeOpProfitK + deprTotalK (unit=thousand-yen)",
      usedDeprSource: deprPick.source,
      usedStoreOpSource: storePick.source,
      sample,
      opCfK,
    };

    document.dispatchEvent(new CustomEvent("opcfcalc:updated", { detail: window.__opCfDebug }));
  }

  function attach() {
    const btn = document.getElementById(BTN_ID);
    if (!btn) return;

    btn.addEventListener("click", () => {
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(applyOperatingCF)));
    });

    // ✅イベント名の揺れに対応（両方聞く）
    document.addEventListener("deprtotal:updated", () => applyOperatingCF());
    document.addEventListener("deprtotalcalc:updated", () => applyOperatingCF());
    document.addEventListener("storeopprofit:updated", () => applyOperatingCF());
    document.addEventListener("storeopprofitcalc:updated", () => applyOperatingCF());
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", attach);
  } else {
    attach();
  }
})();
