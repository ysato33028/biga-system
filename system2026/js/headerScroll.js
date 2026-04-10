// ./js/headerScroll.js
(() => {
  "use strict";

  function scrollToSpotSearch(event) {
    // URLを変えない・リロードもしない
    if (event) event.preventDefault();

    const el = document.getElementById("spotSearchFieldset");
    if (!el) return false;

    // 固定ヘッダー対策（必要なら調整）
    const header = document.querySelector(".header-3");
    const offset = header ? header.getBoundingClientRect().height + 12 : 12;

    const y = window.scrollY + el.getBoundingClientRect().top - offset;

    window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    return false;
  }

  window.scrollToSpotSearch = scrollToSpotSearch;
})();