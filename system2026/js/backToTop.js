(() => {
  "use strict";

  const SHOW_SCROLL_Y = 220; // ここを調整すると表示タイミング変更可

  function initBackToTop() {
    let btn = document.getElementById("backToTopBtn");

    // ボタンがなければ動的生成（HTML修正が最小になる）
    if (!btn) {
      btn = document.createElement("button");
      btn.id = "backToTopBtn";
      btn.type = "button";
      btn.setAttribute("aria-label", "ページの先頭へ戻る");
      btn.setAttribute("title", "ページの先頭へ戻る");
      btn.textContent = "TOP";
      document.body.appendChild(btn);
    }

    // スクロール量で表示/非表示切替
    const toggleVisibility = () => {
      if (window.scrollY > SHOW_SCROLL_Y) {
        btn.classList.add("is-visible");
      } else {
        btn.classList.remove("is-visible");
      }
    };

    // クリックで最上部へ（スムース）
    btn.addEventListener("click", () => {
      window.scrollTo({
        top: 0,
        behavior: "smooth",
      });
    });

    // 初期判定 + スクロール監視
    toggleVisibility();
    window.addEventListener("scroll", toggleVisibility, { passive: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initBackToTop);
  } else {
    initBackToTop();
  }
})();
