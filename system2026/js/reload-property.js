(() => {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const btnReloadProperty = document.getElementById("btnReloadProperty");
    if (!btnReloadProperty) return;

    btnReloadProperty.addEventListener("click", () => {
      const ok = window.confirm(
        "現在の入力内容や計算結果を破棄して、画面を再読み込みします。\n別物件の処理を開始してよろしいですか？"
      );
      if (!ok) return;

      btnReloadProperty.disabled = true;
      btnReloadProperty.textContent = "再読み込み中...";

      window.location.reload();
    });
  });
})();