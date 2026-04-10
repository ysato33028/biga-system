// ./js/construction-collapse.js
(() => {
  "use strict";

  // 折りたたみ対象の legend 文言（必要なら追加）
  const TARGET_LEGENDS = new Set([
    "工事項目",
    "結果（PL月次）",
    "経営計画書（PDF）",
  ]);

  // 初期状態：折りたたむ（必要なら false）
  const defaultCollapsed = true;

  function initFieldset(fs) {
    const legend = fs.querySelector(":scope > legend");
    if (!legend) return;

    const label = legend.textContent.trim();
    if (!TARGET_LEGENDS.has(label)) return;

    // 既に初期化済みならスキップ
    if (fs.dataset.collapseReady === "1") return;
    fs.dataset.collapseReady = "1";

    // UI用の矢印
    const arrow = document.createElement("span");
    arrow.className = "fs-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = defaultCollapsed ? "▶" : "▼";
    legend.appendChild(arrow);

    // legend をボタン化
    legend.classList.add("fs-legend-toggle");
    legend.setAttribute("role", "button");
    legend.setAttribute("tabindex", "0");
    legend.setAttribute("aria-expanded", defaultCollapsed ? "false" : "true");

    // 折りたたみ対象を「その都度」取り直す（後からDOMが追加されてもOK）
    function getChildren() {
      return Array.from(fs.children).filter((el) => el !== legend);
    }

    function setCollapsed(collapsed) {
      fs.classList.toggle("is-collapsed", collapsed);

      // 今ある子要素を全部隠す（後から追加された要素も次回呼び出しで対象になる）
      getChildren().forEach((el) => (el.hidden = collapsed));

      legend.setAttribute("aria-expanded", collapsed ? "false" : "true");
      arrow.textContent = collapsed ? "▶" : "▼";
    }

    // 初期状態を適用（この時点で子が無くてもOK）
    setCollapsed(defaultCollapsed);

    function toggle() {
      const collapsed = !fs.classList.contains("is-collapsed");
      setCollapsed(collapsed);
    }

    legend.addEventListener("click", toggle);
    legend.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
    });

    // ✅ fs にDOMが後から追加されたら、折りたたみ状態なら即hiddenにする
    const mo = new MutationObserver(() => {
      if (fs.classList.contains("is-collapsed")) {
        // 追加分を即反映
        getChildren().forEach((el) => (el.hidden = true));
      }
    });
    mo.observe(fs, { childList: true });

    // 参照保持（必要なら後で止められる）
    fs._collapseObserver = mo;
  }

  function initAll() {
    Array.from(document.querySelectorAll("fieldset")).forEach(initFieldset);
  }

  // 初期化
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }

  // ✅ fieldset自体が後から追加される可能性もあるので監視（保険）
  const docObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.tagName === "FIELDSET") initFieldset(node);
        // 追加ノード配下に fieldset がある場合も拾う
        node.querySelectorAll?.("fieldset")?.forEach(initFieldset);
      }
    }
  });
  docObserver.observe(document.body, { childList: true, subtree: true });
})();