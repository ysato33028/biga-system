// ./js/daily10y-negative.js
(() => {
  "use strict";

  const TABLE_ID = "daily10yTable";
  const NEGATIVE_CLASS = "is-negative";
  let observer = null;
  let rafId = 0;

  function ensureStyle() {
    if (document.getElementById("daily10yNegativeStyle")) return;

    const style = document.createElement("style");
    style.id = "daily10yNegativeStyle";
    style.textContent = `
      #${TABLE_ID} td.${NEGATIVE_CLASS} {
        color: #d60000 !important;
        font-weight: 700;
      }
    `;
    document.head.appendChild(style);
  }

  function getTable() {
    return document.getElementById(TABLE_ID);
  }

  function normalizeNumberText(text) {
    return String(text ?? "")
      .replace(/,/g, "")
      .replace(/％/g, "%")
      .replace(/−/g, "-")
      .replace(/–/g, "-")
      .replace(/—/g, "-")
      .replace(/\s+/g, "")
      .trim();
  }

  function parseCellValue(text) {
    const s = normalizeNumberText(text);
    if (!s) return NaN;
    if (s === "-" || s === "—" || s === "–") return NaN;

    // (123), (12.3%) も負数として扱う
    if (/^\(.*\)$/.test(s)) {
      const inner = s.slice(1, -1).replace(/%/g, "");
      const n = Number(inner);
      return Number.isFinite(n) ? -n : NaN;
    }

    const cleaned = s.replace(/%/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : NaN;
  }

  function shouldBeNegative(td) {
    const value = parseCellValue(td.textContent);
    return Number.isFinite(value) && value < 0;
  }

  function updateCell(td) {
    if (!(td instanceof HTMLElement)) return;

    if (shouldBeNegative(td)) {
      td.classList.add(NEGATIVE_CLASS);
    } else {
      td.classList.remove(NEGATIVE_CLASS);
    }
  }

  function updateAll() {
    const table = getTable();
    if (!table) return;

    const cells = table.querySelectorAll("td");
    cells.forEach(updateCell);
  }

  function requestUpdate() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      updateAll();
    });
  }

  function startObserver() {
    const table = getTable();
    if (!table) return;

    if (observer) observer.disconnect();

    observer = new MutationObserver(() => {
      requestUpdate();
    });

    observer.observe(table, {
      subtree: true,
      childList: true,
      characterData: true
    });
  }

  function bindEvents() {
    document.addEventListener("salescalc:updated", requestUpdate);
    document.addEventListener("input", (e) => {
      if (e.target && getTable()) requestUpdate();
    });
    document.addEventListener("change", (e) => {
      if (e.target && getTable()) requestUpdate();
    });
  }

  function init() {
    ensureStyle();
    updateAll();
    startObserver();
    bindEvents();
  }

  window.daily10yNegative = {
    refresh: updateAll
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();