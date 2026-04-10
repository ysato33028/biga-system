// ./js/cannibalOtherSgaCalc.js
// カニバリ新店「その他販管費」計算
// 定義：otherSga = sgaTotal - (labor + rent + utility + depr)

(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PREFIXES = ["cb1", "cb3", "cb5", "cb10"];

  // 依存セル（new列）
  const NEED_KEYS = ["sgaTotal", "labor", "rent", "utility", "depr"];

  function toNumber(v) {
    if (v == null) return 0;
    const s = String(v).replace(/,/g, "").trim();
    if (!s) return 0;
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  function getEl(id) {
    return document.getElementById(id);
  }

  function getCellNumber(id) {
    const el = getEl(id);
    if (!el) return 0;
    return toNumber(el.textContent);
  }

  function fmtInt(x) {
    const fn = window.salesCalc?.fmtInt;
    if (typeof fn === "function") return fn(x);
    return Math.round(Number(x || 0)).toLocaleString("ja-JP");
  }

  function setCell(id, value) {
    const el = getEl(id);
    if (!el) return;
    el.textContent = fmtInt(value);
    el.dataset.raw = String(Number(value || 0)); // 他処理がraw参照する場合の保険
  }

  /** 依存セルが存在し、かつ1つでも値が入っているか（全0判定回避） */
  function isReadyForCalc() {
    let allExist = true;
    let hasAnyText = false;

    for (const p of PREFIXES) {
      for (const k of NEED_KEYS) {
        const id = `${p}_${k}_new`;
        const el = getEl(id);
        if (!el) {
          allExist = false;
          continue;
        }
        const t = String(el.textContent ?? "").trim();
        if (t !== "") hasAnyText = true;
      }
    }
    return allExist && hasAnyText;
  }

  function calcNewOtherSgaByPrefix(prefix) {
    const sgaTotal = getCellNumber(`${prefix}_sgaTotal_new`);
    const labor    = getCellNumber(`${prefix}_labor_new`);
    const rent     = getCellNumber(`${prefix}_rent_new`);
    const utility  = getCellNumber(`${prefix}_utility_new`);
    const depr     = getCellNumber(`${prefix}_depr_new`);

    let otherSga = sgaTotal - (labor + rent + utility + depr);
    if (Math.abs(otherSga) < 0.5) otherSga = 0;

    setCell(`${prefix}_otherSga_new`, otherSga);

    return { prefix, sgaTotal, labor, rent, utility, depr, otherSga };
  }

  function applyCannibalOtherSga() {
    const debugRows = PREFIXES.map(calcNewOtherSgaByPrefix);

    window.__cannibalOtherSgaNewDebug = {
      at: new Date().toISOString(),
      rows: debugRows
    };

    document.dispatchEvent(new CustomEvent("cannibal:othersga:updated", {
      detail: window.__cannibalOtherSgaNewDebug
    }));
  }

  /**
   * 依存処理の直後はDOM反映順が前後しやすいので、
   * 3xRAF + リトライで「依存セル準備完了」を待ってから計算
   */
  function runAfterDeps(maxRetry = 20) {
    let retry = 0;

    const tick = () => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (isReadyForCalc()) {
              applyCannibalOtherSga();
              return;
            }
            retry += 1;
            if (retry <= maxRetry) {
              setTimeout(tick, 20);
            } else {
              // 最終的に未準備でも一旦計算（空なら0になる）
              applyCannibalOtherSga();
            }
          });
        });
      });
    };

    tick();
  }

  function bootstrap() {
    // ---- 重要：依存完了イベントにぶら下げる ----
    // 販売一般管理費合計（new）確定後
    document.addEventListener("sgatotalcalc:updated", () => runAfterDeps());

    // 減価償却費（new）確定後
    document.addEventListener("deprtotalcalc:updated", () => runAfterDeps());

    // 主要コスト更新時も保険で追従
    document.addEventListener("labor10y:updated", () => runAfterDeps());
    document.addEventListener("rent10y:updated", () => runAfterDeps());
    document.addEventListener("utilitycalc:updated", () => runAfterDeps());

    // PL再構築後（初期トリガ）
    document.addEventListener("salescalc:updated", () => runAfterDeps());

    // ボタン押下でも最終段で再計算
    const btn = getEl(BTN_ID);
    if (btn) {
      btn.addEventListener("click", () => runAfterDeps());
    }

    // 初期保険
    runAfterDeps();
    setTimeout(() => runAfterDeps(), 0);
    setTimeout(() => runAfterDeps(), 120);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();
