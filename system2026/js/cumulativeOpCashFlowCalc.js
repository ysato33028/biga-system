// ./js/cumulativeOpCashFlowCalc.js
(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";
  const COL_CUM_OP_CF = "累計営業CF";

  // 依存：営業CF（千円・月別生値配列）
  // 最優先：window.__opCfDebug.opCfK
  const RAW_OPCF_DEBUG_KEY = "__opCfDebug";

  // 出力：累計営業CF（千円・生値配列）
  const RAW_CUMCF_KEY = "__cumOpCfK";

  // 工事合計(10年償却)（千円）
  const INPUT_CONSTRUCTION_10Y_ID = "construction-total-10y";

  // ✅ 投資回収期間（表示先ID：HTMLで用意したセル）
  const PAYBACK_CELL_ID = "paybackPeriod10y_total";

  // ㉑〜㉔：HTMLで追加したID
  const INIT_ITEMS = [
    { name: "deposit",   amountId: "init-deposit-k",   monthsId: "init-deposit-months"   }, // ㉑敷金
    { name: "keymoney",  amountId: "init-keymoney-k",  monthsId: "init-keymoney-months"  }, // ㉒礼金
    { name: "brokerage", amountId: "init-brokerage-k", monthsId: "init-brokerage-months" }, // ㉓仲介手数料
    { name: "consult",   amountId: "init-consult-k",   monthsId: "init-consult-months"   }, // ㉔コンサル費用
  ];

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function toIntMonths(v) {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n >= 1 ? n : 1;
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

  function formatNumberWithCommas(n, digits = 3) {
    if (!Number.isFinite(n)) return "";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(n);
  }

  function getOpCfArray(n) {
    // ★最優先：window.__opCfDebug.opCfK
    const dbg = window[RAW_OPCF_DEBUG_KEY];
    const arr1 = dbg?.opCfK;
    if (Array.isArray(arr1) && arr1.length >= n) return { arr: arr1, source: "__opCfDebug.opCfK" };

    // fallback: window.__opCfK（もし今後作るなら）
    const arr2 = window.__opCfK;
    if (Array.isArray(arr2) && arr2.length >= n) return { arr: arr2, source: "__opCfK" };

    return { arr: Array.from({ length: n }, () => 0), source: "zeros" };
  }

  // 月次の初期支出（千円）を作る：初月マイナス開始のための配列
  function buildOutflowArray(n) {
    const out = Array.from({ length: n }, () => 0);

    // 工事合計(10年償却) は “初月一括支出” として控除（Excel式どおり）
    const construction10yK = toNumber(document.getElementById(INPUT_CONSTRUCTION_10Y_ID)?.value);
    out[0] += construction10yK;

    // ㉑〜㉔は「支払月数」で按分し、先頭から控除
    const breakdown = {
      construction10yK,
      items: []
    };

    for (const it of INIT_ITEMS) {
      const amountK = toNumber(document.getElementById(it.amountId)?.value);
      const months = toIntMonths(document.getElementById(it.monthsId)?.value);

      const perMonth = amountK / months;

      for (let i = 0; i < Math.min(months, n); i++) {
        out[i] += perMonth;
      }

      breakdown.items.push({ name: it.name, amountK, months, perMonth });
    }

    return { outflowK: out, breakdown };
  }

  // ✅ 投資回収期間：累計営業CFが初めてプラス(>0)になる月（1始まり）
  function findPaybackMonth(cumArr) {
    if (!Array.isArray(cumArr)) return null;
    for (let i = 0; i < cumArr.length; i++) {
      if (toNumber(cumArr[i]) > 0) return i + 1; // 1ヶ月目=1
    }
    return null; // 10年以内にプラスにならない
  }

  // ✅ HTMLのセル(opCashFlow10y_total)へ反映
  function renderPaybackMonth(months) {
    const el = document.getElementById(PAYBACK_CELL_ID);
    if (!el) return;

    if (months == null) {
      el.textContent = "未回収";
      el.dataset.raw = "";
    } else {
      // 月数は整数で表示
      el.textContent = `${formatNumberWithCommas(months, 0)} か月`;
      el.dataset.raw = String(months);
    }
  }

  function applyCumOperatingCF() {
    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const tableEl = plBody.closest("table");
    const idxCum = findColumnIndexByHeaderText(tableEl, COL_CUM_OP_CF);
    if (idxCum < 0) {
      console.warn("[cumulativeOpCashFlowCalc] ヘッダ列が見つかりません", { COL_CUM_OP_CF });
      return;
    }

    const rows = Array.from(plBody.querySelectorAll("tr"));
    const n = rows.length;

    const opPick = getOpCfArray(n);
    const outPick = buildOutflowArray(n);

    const cum = [];
    for (let i = 0; i < n; i++) {
      const op = toNumber(opPick.arr[i]);
      const outflow = toNumber(outPick.outflowK[i]); // 支出（千円）

      if (i === 0) {
        // ★初月： -初期支出 + 営業CF（初月）
        cum[i] = -outflow + op;
      } else {
        // ★2ヶ月目以降： 前月累計 - 当月支出 + 当月営業CF
        cum[i] = toNumber(cum[i - 1]) - outflow + op;
      }
    }

    // 引き継ぎキー
    window[RAW_CUMCF_KEY] = cum;

    // 表示（累計営業CF列）
    rows.forEach((tr, i) => {
      ensureCellCount(tr, idxCum + 1);
      tr.children[idxCum].textContent = formatNumberWithCommas(cum[i], 0);
    });

    // ✅ 投資回収期間（初めてプラスになる月）をHTMLへ表示
    const paybackMonths = findPaybackMonth(cum);
    renderPaybackMonth(paybackMonths);

    window.__cumOpCfDebug = {
      note: "cum op cf = (i==0 ? -outflow[0] + opCf[0] : prev - outflow[i] + opCf[i]) (unit=thousand-yen)",
      usedOpCfSource: opPick.source,
      outflowK: outPick.outflowK,
      outflowBreakdown: outPick.breakdown,
      cumOpCfK: cum,
      paybackMonths,
    };

    document.dispatchEvent(new CustomEvent("cumopcfcalc:updated", { detail: { cumOpCfK: cum, paybackMonths } }));
  }

  function attach() {
    const btn = document.getElementById(BTN_ID);
    if (!btn) return;

    // 営業CFが埋まった後に回す（最後寄り）
    btn.addEventListener("click", () => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => applyCumOperatingCF());
        });
      });
    });

    // 営業CF更新で追従（opCashFlowCalc側が emit している想定）
    document.addEventListener("opcfcalc:updated", () => applyCumOperatingCF());

    // 入力変更で再計算
    const watchIds = [
      INPUT_CONSTRUCTION_10Y_ID,
      PAYBACK_CELL_ID, // ←（存在しても何もしないが、読み込み順の保険）
      ...INIT_ITEMS.flatMap(x => [x.amountId, x.monthsId]),
    ];
    watchIds.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("change", () => applyCumOperatingCF());
      if (el.tagName === "INPUT") el.addEventListener("input", () => applyCumOperatingCF());
    });

    // 初期
    applyCumOperatingCF();
    setTimeout(applyCumOperatingCF, 0);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", attach);
  } else {
    attach();
  }
})();
