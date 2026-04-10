// ./js/constructionAssistRefundCalc.js
(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";

  // =========================
  // ① 建設協力金償還金額（PL列）
  // =========================
  const COL_MONTH_NO = "〇か月目";
  const COL_REFUND   = "建設協力金償還金額";

  const INPUT_AF5_ID = "construction-assistance-k";        // 建設協力金（千円）
  const INPUT_AG5_ID = "construction-assistance-months";   // 回収期間（支払回数）
  const INPUT_AH5_ID = "construction-assistance-amort-k";  // 償却金額（千円）※存在しないなら0扱い

  const RAW_MONTH_NO_KEY = "__monthNoK";
  const RAW_REFUND_KEY   = "__refundK";

  // =========================
  // ② 建設協力金（10年区分）：貸出金 / 返済金 / 貸出残高
  // =========================
  const OUT10Y = {
    loan:   { y1:"caLoan10y_y1",   y2:"caLoan10y_y2",   y3:"caLoan10y_y3",   y4:"caLoan10y_y4",   y5plus:"caLoan10y_y5plus",   total:"caLoan10y_total" },
    repay:  { y1:"caRepay10y_y1",  y2:"caRepay10y_y2",  y3:"caRepay10y_y3",  y4:"caRepay10y_y4",  y5plus:"caRepay10y_y5plus",  total:"caRepay10y_total" },
    bal:    { y1:"caBal10y_y1",    y2:"caBal10y_y2",    y3:"caBal10y_y3",    y4:"caBal10y_y4",    y5plus:"caBal10y_y5plus",    total:"caBal10y_total" },
  };

  // salesCalc が作る（AT1相当=mNo と ranges を持つ）
  function getSales10yKey() {
    return window.__sales10yKey || null;
  }

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function parseCellNumber(text) {
    const s = String(text ?? "").trim().replace(/,/g, "");
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  function formatNum1(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return "0.0";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(x);
  }

  function formatNum0(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return "0";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(x);
  }

  function setText(id, v) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = v;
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

  function pickMonthNoArray(rows, idxMonthNoCol) {
    const n = rows.length;

    // 1) raw配列（任意）
    const raw = window[RAW_MONTH_NO_KEY];
    if (Array.isArray(raw) && raw.length >= n) {
      return { source: RAW_MONTH_NO_KEY, arr: raw.slice(0, n).map(x => toNumber(x)) };
    }

    // 2) 〇か月目列
    if (idxMonthNoCol >= 0) {
      const arr = rows.map((tr, i) => {
        ensureCellCount(tr, idxMonthNoCol + 1);
        const v = parseCellNumber(tr.children[idxMonthNoCol]?.textContent);
        return v > 0 ? v : (i + 1);
      });
      return { source: "table-month-no", arr };
    }

    // 3) fallback: 1..N
    return { source: "row-index", arr: Array.from({ length: n }, (_, i) => i + 1) };
  }

  function applyRefund() {
    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const tableEl = plBody.closest("table");
    const idxMonthNo = findColumnIndexByHeaderText(tableEl, COL_MONTH_NO);
    const idxRefund  = findColumnIndexByHeaderText(tableEl, COL_REFUND);

    if (idxRefund < 0) {
      console.warn("[constructionAssistRefundCalc] 必要な列が見つかりません", { idxRefund });
      return;
    }

    const rows = Array.from(plBody.querySelectorAll("tr"));
    const n = rows.length;
    if (!n) return;

    const AF5 = toNumber(document.getElementById(INPUT_AF5_ID)?.value);
    const AG5 = Math.floor(toNumber(document.getElementById(INPUT_AG5_ID)?.value));
    const AH5 = toNumber(document.getElementById(INPUT_AH5_ID)?.value); // 無ければ0

    // Excelの除算ガード（AG5=0 のとき 0 扱い）
    const monthlyPay = (AG5 > 0) ? ((AF5 - AH5) / AG5) : 0;

    const monthNoPick = pickMonthNoArray(rows, idxMonthNo);
    const monthNos = monthNoPick.arr;

    const refundK = new Array(n).fill(0);

    rows.forEach((tr, i) => {
      ensureCellCount(tr, idxRefund + 1);

      const W2 = toNumber(monthNos[i]);
      const v = (AG5 > 0 && W2 > 0 && W2 <= AG5) ? monthlyPay : 0;

      refundK[i] = v;
      tr.children[idxRefund].textContent = formatNum0(v);
    });

    window[RAW_REFUND_KEY] = refundK;

    window.__refundDebug = {
      note: "refund = IF(monthNo<=payMonths, (assistK-amortK)/payMonths, 0) (unit=thousand-yen)",
      inputs: { AF5, AG5, AH5 },
      monthlyPay,
      usedMonthNoSource: monthNoPick.source,
      results: refundK,
    };

    document.dispatchEvent(new CustomEvent("refundcalc:updated", { detail: { refundK } }));
  }

  // =========================
  // ✅ 建設協力金（10年区分）を Excel 式で計算
  //
  // 1年目
  // 貸出金 = AF5
  // 返済金 = -(AF5/AG5)*(15-AT1)
  // 残高   = 上2つ合計
  //
  // 2年目〜4年目
  // 貸出金 = 前年残高
  // 返済金 = -(AF5/AG5)*12
  // 残高   = 上2つ合計
  //
  // 5年目以降
  // 貸出金 = 4年目残高
  // 返済金 = -(AF5/AG5)*(12*6-3+AT1)
  // 残高   = 上2つ合計
  //
  // 10年間
  // 貸出金 = 1年目貸出金
  // 返済金 = SUM(年区分の返済金)
  // 残高   = 上2つ合計
  // =========================
  function fmtDashOrNum1(v, isDash) {
    if (isDash) return "-";
    const x = Number(v);
    if (!Number.isFinite(x)) return "-";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(x);
  }

  function put(outId, v, isDash) {
    setText(outId, fmtDashOrNum1(v, isDash));
  }

  function applyConstructionAssist10y() {
    const key = getSales10yKey();
    const mNo = Number(key?.mNo);
    if (!Number.isFinite(mNo)) return;

    const AF5 = toNumber(document.getElementById(INPUT_AF5_ID)?.value); // 建設協力金
    const AG5 = Math.floor(toNumber(document.getElementById(INPUT_AG5_ID)?.value)); // 回収期間

    // --------
    // 表示ルール判定
    // --------
    const isAssistZero = (AF5 === 0);         // 0なら全部「-」
    const isDiv0 = (!isAssistZero && AG5 <= 0); // #DIV/0! 相当

    // AG5>0 のときだけ計算可能
    const per = (AG5 > 0) ? (AF5 / AG5) : NaN;

    const monthsY1 = (15 - mNo);
    const monthsY5 = (12 * 6 - 3 + mNo);

    // 計算（AG5<=0 のときは NaN を含みうるが、表示で "-" に落とす）
    const loan  = { y1: AF5, y2: NaN, y3: NaN, y4: NaN, y5plus: NaN, total: NaN };
    const repay = { y1: NaN, y2: NaN, y3: NaN, y4: NaN, y5plus: NaN, total: NaN };
    const bal   = { y1: NaN, y2: NaN, y3: NaN, y4: NaN, y5plus: NaN, total: NaN };

    if (!isAssistZero && AG5 > 0) {
      // 通常計算（Excel式）
      repay.y1     = -(per * monthsY1);
      repay.y2     = -(per * 12);
      repay.y3     = -(per * 12);
      repay.y4     = -(per * 12);
      repay.y5plus = -(per * monthsY5);

      bal.y1 = loan.y1 + repay.y1;
      loan.y2 = bal.y1;  bal.y2 = loan.y2 + repay.y2;
      loan.y3 = bal.y2;  bal.y3 = loan.y3 + repay.y3;
      loan.y4 = bal.y3;  bal.y4 = loan.y4 + repay.y4;
      loan.y5plus = bal.y4; bal.y5plus = loan.y5plus + repay.y5plus;

      loan.total  = loan.y1;
      repay.total = repay.y1 + repay.y2 + repay.y3 + repay.y4 + repay.y5plus;
      bal.total   = loan.total + repay.total;
    } else if (isDiv0) {
      // #DIV/0! 相当のとき
      // Excel的に E23(年1貸出金)=AF5 は成立するが、以降は前年残高が #DIV/0! なので崩れる
      loan.y1 = AF5;
      loan.total = AF5;
      // それ以外は表示で "-"
    } else if (isAssistZero) {
      // 0なら全部 "-"
      // loan.y1 も含めて "-" 表示にする（値はどうでもOK）
    }

    // --------
    // 表示（ここが要件の本体）
    // --------
    const dashAll = isAssistZero;        // AF5=0 → 全部 "-"
    const dashAllRepayBal = isAssistZero || isDiv0; // AG5<=0 → 返済/残高 は全部 "-"

    // 貸出金：AF5=0なら全部"-" / #DIV0なら y1,total だけ数値、他は "-"
    put(OUT10Y.loan.y1,     loan.y1,     dashAll ? true : false);
    put(OUT10Y.loan.y2,     loan.y2,     dashAll || isDiv0);
    put(OUT10Y.loan.y3,     loan.y3,     dashAll || isDiv0);
    put(OUT10Y.loan.y4,     loan.y4,     dashAll || isDiv0);
    put(OUT10Y.loan.y5plus, loan.y5plus, dashAll || isDiv0);
    put(OUT10Y.loan.total,  loan.total,  dashAll ? true : false);

    // 返済金：AF5=0 or #DIV0 なら全部 "-"
    put(OUT10Y.repay.y1,     repay.y1,     dashAllRepayBal);
    put(OUT10Y.repay.y2,     repay.y2,     dashAllRepayBal);
    put(OUT10Y.repay.y3,     repay.y3,     dashAllRepayBal);
    put(OUT10Y.repay.y4,     repay.y4,     dashAllRepayBal);
    put(OUT10Y.repay.y5plus, repay.y5plus, dashAllRepayBal);
    put(OUT10Y.repay.total,  repay.total,  dashAllRepayBal);

    // 貸出残高：AF5=0 or #DIV0 なら全部 "-"
    put(OUT10Y.bal.y1,     bal.y1,     dashAllRepayBal);
    put(OUT10Y.bal.y2,     bal.y2,     dashAllRepayBal);
    put(OUT10Y.bal.y3,     bal.y3,     dashAllRepayBal);
    put(OUT10Y.bal.y4,     bal.y4,     dashAllRepayBal);
    put(OUT10Y.bal.y5plus, bal.y5plus, dashAllRepayBal);
    put(OUT10Y.bal.total,  bal.total,  dashAllRepayBal);

    // 生値（必要なら次工程へ）
    window.__constructionAssist10y = {
      loan, repay, bal,
      inputs: { AF5, AG5, mNo },
      perMonth: per,
      months: { monthsY1, monthsY5 },
      note: "Excel buckets: loan/repay/balance (unit=thousand-yen)"
    };
    document.dispatchEvent(new CustomEvent("constructionassist10y:updated", { detail: window.__constructionAssist10y }));
  }


  // =========================
  // ✅ ボタン押下のみで実行（読み込み時は実行しない）
  // =========================
  function attach() {
    document.getElementById(BTN_ID)?.addEventListener("click", () => {
      // salesCalc → PL描画 → 依存計算 が走る想定なので最後に寄せる
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            applyRefund();
            applyConstructionAssist10y();
          });
        });
      });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", attach);
  } else {
    attach();
  }
})();
