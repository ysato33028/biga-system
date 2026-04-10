// ./js/monthNoCalc.js
(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";
  const COL_MONTH_NO = "〇か月目"; // ヘッダ名と完全一致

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

  function applyMonthNo() {
    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const tableEl = plBody.closest("table");
    const idx = findColumnIndexByHeaderText(tableEl, COL_MONTH_NO);
    if (idx < 0) {
      console.warn("[monthNoCalc] ヘッダ列が見つかりません", { COL_MONTH_NO });
      return;
    }

    const rows = Array.from(plBody.querySelectorAll("tr"));
    rows.forEach((tr, i) => {
      ensureCellCount(tr, idx + 1);
      tr.children[idx].textContent = String(i + 1); // 1..N
    });

    window.__monthNoDebug = { note: "month no = 1..N", n: rows.length };
    document.dispatchEvent(new CustomEvent("monthnoclc:updated", { detail: { n: rows.length } }));
  }

  function attach() {
    // ボタン押下で更新（行が再描画される可能性があるため）
    document.getElementById(BTN_ID)?.addEventListener("click", () => {
      requestAnimationFrame(() => applyMonthNo());
    });

    // 売上再計算 → PL行が作り直された後にも追従
    document.addEventListener("salescalc:updated", () => {
      requestAnimationFrame(() => applyMonthNo());
    });

    // 初期適用
    if (document.readyState !== "loading") applyMonthNo();
    else document.addEventListener("DOMContentLoaded", applyMonthNo);
  }

  attach();
})();
