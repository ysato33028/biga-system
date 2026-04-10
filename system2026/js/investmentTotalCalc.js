// ./js/investmentTotalCalc.js
// 投資総額（初期投資） + 10年営業キャッシュフロー（120ヶ月累計）
(() => {
  "use strict";

  const BTN_ID = "btnCalc";

  // =========================
  // 投資総額：入力ID
  // =========================
  const IN = {
    construction10y: "construction-total-10y",
    deposit:         "init-deposit-k",
    keymoney:        "init-keymoney-k",
    brokerage:       "init-brokerage-k",
    consult:         "init-consult-k",
    assist:          "construction-assistance-k",
  };

  // =========================
  // 投資総額：出力ID
  // =========================
  const OUT = {
    y1:        "investmentTotalK",            // 1年目（初期投資）
    total:     "investmentTotalK_total",      // 10年間合計（値）
    breakdown: "investmentTotalK_breakdown",  // 10年間合計（内訳テキスト）
  };

  // =========================
  // 10年営業キャッシュフロー：出力ID（★今回追加）
  // =========================
  const OUT_OPCF = {
    total: "opCashFlow10y_total",
    note:  "opCashFlow10y_note",
  };

  // =========================
  // 引き継ぎキー
  // =========================
  const RAW_INVEST_KEY = "__investmentTotalK"; // 投資総額（千円）
  const RAW_OPCF_KEY   = "__opCfK";            // 営業CF（千円/月） opCashFlowCalc.js が作る

  const MONTHS_10Y = 120;

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function getInputNumber(id) {
    const el = document.getElementById(id);
    return toNumber(el?.value);
  }

  function fmtInt(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return "0";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(x);
  }

  // 0 のときは "-"、それ以外は "xx,xxx千円"
  function fmtIntYenOrDash(n) {
    const x = Number(n);
    if (!Number.isFinite(x) || x === 0) return "-";
    return `${fmtInt(x)} 千円`;
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
  }

  function calcInvestmentTotalK() {
    const construction10y = getInputNumber(IN.construction10y);

    const deposit   = getInputNumber(IN.deposit);
    const keymoney  = getInputNumber(IN.keymoney);
    const brokerage = getInputNumber(IN.brokerage);
    const consult   = getInputNumber(IN.consult);

    const assist    = getInputNumber(IN.assist);

    // 不動産費用＝敷金＋礼金＋仲介料＋コンサル
    const realEstateK = deposit + keymoney + brokerage + consult;

    // 投資総額（千円）
    const totalK = construction10y + realEstateK + assist;

    return {
      totalK,
      construction10y,
      realEstateK,
      assist,
      parts: { deposit, keymoney, brokerage, consult },
    };
  }

  function buildBreakdownText(construction10y, realEstateK, assist) {
    // 表示は Excel 例に合わせて「整数丸め」
    const c = Math.round(construction10y);
    const r = Math.round(realEstateK);
    const a = Math.round(assist);

    if ((c === 0) && (r === 0) && (a === 0)) return "-";

    let text = `工事発注金額${fmtInt(c)}千円 不動産費用${fmtInt(r)}千円`;
    if (a !== 0) text += ` 建設協力金(保証金)${fmtInt(a)}千円`;
    return text;
  }

  // =========================
  // ★追加：10年営業CF（120ヶ月累計）
  // =========================
  function calcOpCashFlow10yTotalK() {
    const arr = window[RAW_OPCF_KEY];

    // Excelの #DIV/0! 相当の扱い：データが無い/不足 → "-"
    if (!Array.isArray(arr) || arr.length === 0) {
      return { ok: false, totalK: 0, usedMonths: 0, reason: "no __opCfK" };
    }

    const m = Math.min(MONTHS_10Y, arr.length);
    let acc = 0;
    for (let i = 0; i < m; i++) acc += toNumber(arr[i]);

    // 10年分そろってない場合も一応表示するが、注記でわかるようにする
    return { ok: true, totalK: acc, usedMonths: m, reason: (m < MONTHS_10Y ? "short" : "full") };
  }

  function applyInvestmentTotal() {
    // ---- 投資総額（既存） ----
    const { totalK, construction10y, realEstateK, assist, parts } = calcInvestmentTotalK();

    setText(OUT.y1, fmtIntYenOrDash(totalK));
    setText(OUT.total, fmtIntYenOrDash(totalK));
    setText(OUT.breakdown, buildBreakdownText(construction10y, realEstateK, assist));

    window[RAW_INVEST_KEY] = totalK;

    // ---- 10年営業キャッシュフロー（追加） ----
    const ocf = calcOpCashFlow10yTotalK();

    if (!ocf.ok || ocf.totalK === 0) {
      // 0 or missing は "-" 表示（あなたのルールに合わせる）
      setText(OUT_OPCF.total, "-");
      setText(OUT_OPCF.note, "-");
    } else {
      setText(OUT_OPCF.total, `${fmtInt(Math.round(ocf.totalK))} 千円`);
      
    }

    // debug & event
    window.__investmentTotalDebug = {
      note: "investment total (unit=thousand-yen) + opCF 10y total (unit=thousand-yen)",
      investment: { totalK, construction10y, realEstateK, assist, parts },
      opCashFlow10y: ocf,
      keys: { investment: RAW_INVEST_KEY, opCf: RAW_OPCF_KEY },
    };

    document.dispatchEvent(
      new CustomEvent("investmenttotalcalc:updated", {
        detail: { totalK, construction10y, realEstateK, assist, opCashFlow10yTotalK: ocf.totalK }
      })
    );
  }

  function attach() {
    const btn = document.getElementById(BTN_ID);
    if (!btn) return;

    // ✅ 計算ボタン押下時のみ
    btn.addEventListener("click", () => {
      requestAnimationFrame(() => applyInvestmentTotal());
    });

    // ★ opCashFlowCalc が終わったら再反映（押下順のズレ対策）
    document.addEventListener("opcfcalc:updated", () => {
      // ただし勝手に計算したくないので、表示だけ更新したい＝投資総額も同時再計算でOK
      // （入力値に依存するので常に最新を出せる）
      applyInvestmentTotal();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", attach);
  } else {
    attach();
  }
})();
