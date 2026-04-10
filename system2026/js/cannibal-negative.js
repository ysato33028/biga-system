// ./js/cannibal-negative.js
(() => {
  "use strict";

  const TABLE_IDS = [
    "cannibalPlTable",
    "cannibalPlTable1",
    "cannibalPlTable3",
    "cannibalPlTable5",
    "cannibalPlTable10"
  ];

  const NEGATIVE_CLASS = "is-negative";
  const STYLE_ID = "cannibalNegativeStyle";
  const observers = new Map();
  let rafId = 0;

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #cannibalPlTable td.${NEGATIVE_CLASS},
      #cannibalPlTable1 td.${NEGATIVE_CLASS},
      #cannibalPlTable3 td.${NEGATIVE_CLASS},
      #cannibalPlTable5 td.${NEGATIVE_CLASS},
      #cannibalPlTable10 td.${NEGATIVE_CLASS} {
        color: #d60000 !important;
        font-weight: 700;
      }
    `;
    document.head.appendChild(style);
  }

  function normalizeText(text) {
    return String(text ?? "")
      .replace(/,/g, "")
      .replace(/％/g, "%")
      .replace(/−/g, "-")
      .replace(/–/g, "-")
      .replace(/—/g, "-")
      .replace(/\s+/g, "")
      .trim();
  }

  function parseNumericText(text) {
    const s = normalizeText(text);
    if (!s) return NaN;
    if (s === "-" || s === "–" || s === "—") return NaN;

    // (123) / (12.3%)
    if (/^\(.*\)$/.test(s)) {
      const inner = s.slice(1, -1).replace(/%/g, "");
      const n = Number(inner);
      return Number.isFinite(n) ? -n : NaN;
    }

    const cleaned = s.replace(/%/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : NaN;
  }

  function isNegativeCell(td) {
    const value = parseNumericText(td.textContent);
    return Number.isFinite(value) && value < 0;
  }

  function updateCell(td) {
    if (!(td instanceof HTMLElement)) return;

    if (isNegativeCell(td)) {
      td.classList.add(NEGATIVE_CLASS);
    } else {
      td.classList.remove(NEGATIVE_CLASS);
    }
  }

  function updateTable(table) {
    if (!table) return;
    const cells = table.querySelectorAll("tbody td.mono, tbody td");
    cells.forEach(updateCell);
  }

  function updateAllTables() {
    TABLE_IDS.forEach((id) => {
      updateTable(document.getElementById(id));
    });
  }

  function requestRefresh() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      updateAllTables();
    });
  }

  function observeTable(table) {
    if (!table || observers.has(table.id)) return;

    const observer = new MutationObserver(() => {
      requestRefresh();
    });

    observer.observe(table, {
      subtree: true,
      childList: true,
      characterData: true
    });

    observers.set(table.id, observer);
  }

  function startObservers() {
    TABLE_IDS.forEach((id) => {
      const table = document.getElementById(id);
      if (table) observeTable(table);
    });
  }

  function bindGlobalEvents() {
    document.addEventListener("input", requestRefresh, true);
    document.addEventListener("change", requestRefresh, true);

    // 他JSが独自イベントを投げても追随できるよう保険で拾う
    document.addEventListener("salescalc:updated", requestRefresh);
    document.addEventListener("cannibal:updated", requestRefresh);
  }

  function init() {
    ensureStyle();
    updateAllTables();
    startObservers();
    bindGlobalEvents();
  }

  window.cannibalNegative = {
    refresh: updateAllTables
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();