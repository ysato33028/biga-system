// ./js/parkingSignageRenewalCalc.js

(() => {
  "use strict";

  const BTN_ID = "btnCalc";
  const PL_BODY_ID = "plBody";
  const TARGET_HEADER_TEXT = "うち駐車場・看板料等、更新料";

  // inputs
  const OPENING_INPUT_ID = "plannedOpeningDate"; // 既存（開店日）
  const DEV_MEETING_ID = "dev-meeting-date";     // 店舗開発会議日
  const HANDOVER_ID = "handover-date";           // 引渡日
  const PARKING_MONTHLY_ID = "parking-signage-monthly-yen"; // 駐車場・看板料等（月額円）
  const RENEWAL_FEE_ID = "renewal-fee-yen";       // 更新料（千円入力）
  const RENEWAL_COUNT_ID = "renewal-fee-count";   // 更新回数
  const TAX_TYPE_ID = "landlord-tax-type";        // 既存（貸主税区分）

  const TAX_COEF = {
    "課税": 1.0,
    "免税": 1.1,
    "非課税(地代)": 1.0,
  };

  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  function toNumber(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function formatNumberWithCommas(n, digits = 3) {
    if (!Number.isFinite(n)) return "";
    return new Intl.NumberFormat("ja-JP", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(n);
  }

  function parseYmd(str) {
    const s = String(str || "").trim();
    // yyyy/mm/dd or yyyy-mm-dd
    let m = s.match(/^(\d{4})[\/\-](\d{1,2})(?:[\/\-](\d{1,2}))?$/);
    if (!m) return null;

    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3] ?? 1); // ★日が無いなら1日扱い

    if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return new Date(y, mo - 1, d);
  }


  function lastDayOfMonth(year, month1to12) {
    return new Date(year, month1to12, 0);
  }

  function monthStart(dateObj) {
    return new Date(dateObj.getFullYear(), dateObj.getMonth(), 1);
  }

  function addMonths(dateObj, n) {
    return new Date(dateObj.getFullYear(), dateObj.getMonth() + n, 1);
  }

  function daysInclusive(fromDate, toDate) {
    const f = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate(), 12);
    const t = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate(), 12);
    return Math.floor((t - f) / MS_PER_DAY) + 1;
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

  function parseOpeningDateFallbackFromPL(plBody) {
    // 1行目の「年月」から yyyy年m月 を取って その月の1日にする
    const firstRow = plBody.querySelector("tr");
    if (!firstRow) return null;
    const yyyymm = (firstRow.children[0]?.textContent || "").trim();
    const m = yyyymm.match(/^(\d{4})年(\d{1,2})月/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    if (!y || mo < 1 || mo > 12) return null;
    return new Date(y, mo - 1, 1);
  }

  function getOpeningDate(plBody) {
    // ① plannedOpeningDate を読む（Excel反映 or UI入力）
    const openingInput = document.getElementById(OPENING_INPUT_ID);
    const raw = openingInput ? String(openingInput.value || "").trim() : "";

    // ② salesCalc があればそれを最優先（"12"や"yyyy/MM"も解釈できる）
    const parseOpenInput = window.salesCalc?.parseOpenInput;
    if (typeof parseOpenInput === "function" && raw) {
      try {
        const o = parseOpenInput(raw); // {year,month,day}
        return new Date(o.year, o.month - 1, o.day || 1);
      } catch (_) {
        // salesCalcで失敗したら次へ
      }
    }

    // ③ 自前パーサ（yyyy/MM[/dd]）
    const direct = parseYmd(raw);
    if (direct) return direct;

    // ④ 最後の砦：PL先頭行から推定（PLができている時だけ）
    return parseOpeningDateFallbackFromPL(plBody);
  }

  // 引渡日〜開店月の前月末までの「駐車場・看板料等」を初月にまとめる
  // さらに「店舗開発会議日が月初でない」場合、会議月の残日数分を日割で足す（Excel式相当）
  function calcParkingAccumulatedToOpeningMonthYen(parkingMonthlyYen, handoverDate, openingDate, devMeetingDate) {
    if (!parkingMonthlyYen) return 0;
    if (!handoverDate || !openingDate) return 0;

    const openingMonthStart = new Date(openingDate.getFullYear(), openingDate.getMonth(), 1);
    if (handoverDate >= openingMonthStart) {
      // 引渡が開店月以降なら、まとめ払いは発生しない（当月から通常計上の想定）
      return 0;
    }

    // 1) (MONTH(open)-MONTH(handover) + (YEAR差*12)) * U5
    // → handover月の月初から開店月の前月までの「満月」分
    const hm = monthStart(handoverDate);
    const om = openingMonthStart;

    const monthsDiff =
      (om.getFullYear() - hm.getFullYear()) * 12 + (om.getMonth() - hm.getMonth()); // 開店月start までの月差
    const fullMonthsPart = parkingMonthlyYen * monthsDiff;

    // 2) IF(DAY(devMeeting)=1, U5, (U5/30)*(EOMONTH(devMeeting,0)-devMeeting+1))
    // → 会議日が月初なら満額、そうでなければ会議月の残日数で日割
    let meetingPart = 0;
    if (devMeetingDate) {
      if (devMeetingDate.getDate() === 1) {
        meetingPart = parkingMonthlyYen;
      } else {
        const y = devMeetingDate.getFullYear();
        const mo = devMeetingDate.getMonth() + 1;
        const eom = lastDayOfMonth(y, mo);
        const days = daysInclusive(devMeetingDate, eom);
        meetingPart = (parkingMonthlyYen / 30) * days;
      }
    }

    return fullMonthsPart + meetingPart;
  }

  function applyParkingSignageRenewal() {
    const plBody = document.getElementById(PL_BODY_ID);
    if (!plBody) return;

    const tableEl = plBody.closest("table");
    const colIdx = findColumnIndexByHeaderText(tableEl, TARGET_HEADER_TEXT);
    if (colIdx < 0) {
      console.warn(`[parkingSignageRenewalCalc] ヘッダ「${TARGET_HEADER_TEXT}」列が見つかりません`);
      return;
    }

    const rows = Array.from(plBody.querySelectorAll("tr"));

    // PLがまだ無いなら「待つ」だけ（警告しない）
    if (rows.length === 0) return;

    const openingDate = getOpeningDate(plBody);
    if (!openingDate) {
      // PLはあるのに取れない → ここは本当におかしいので警告
      console.warn("[parkingSignageRenewalCalc] 開店日が取得できません（plannedOpeningDate が空/形式不正の可能性）");
      return;
    }

    const devMeetingDate = parseYmd(document.getElementById(DEV_MEETING_ID)?.value);
    const handoverDate = parseYmd(document.getElementById(HANDOVER_ID)?.value);

    const parkingMonthlyYen = toNumber(document.getElementById(PARKING_MONTHLY_ID)?.value) * 1000;

    // renewal-fee-yen は「千円」入力なので、内部は「円」に直す
    const renewalFeeKInput = toNumber(document.getElementById(RENEWAL_FEE_ID)?.value); // 千円入力
    const renewalFeeYen = renewalFeeKInput * 1000; // 円
    const renewalCount = toNumber(document.getElementById(RENEWAL_COUNT_ID)?.value);

    const taxType = (document.getElementById(TAX_TYPE_ID)?.value || "課税").trim();
    const coef = TAX_COEF[taxType] ?? 1.0;

    // 更新料均し（月額）
    const renewalMonthlyYen = (renewalFeeYen * renewalCount) / 120;

    // 初月まとめ（駐車場・看板料等の累計）
    const parkingAccumYen = calcParkingAccumulatedToOpeningMonthYen(
      parkingMonthlyYen,
      handoverDate,
      openingDate,
      devMeetingDate
    );

    // ★追加：月別の生値（千円）を保存
    const parkingKArr = new Array(rows.length).fill(0);

    rows.forEach((tr, idx) => {
      ensureCellCount(tr, colIdx + 1);

      // 今回の列は「毎月：更新料均し」をベースに、初月に「駐車場・看板料等累計」を乗せる
      let yen = renewalMonthlyYen;
      if (idx === 0 && parkingAccumYen > 0) yen += parkingAccumYen;

      // 税区分係数
      yen *= coef;

      // 円 → 千円
      const thousand = yen / 1000;

      // ★追加：表示丸め前の生値（千円）を保存
      parkingKArr[idx] = thousand;

      tr.children[colIdx].textContent = formatNumberWithCommas(thousand, 4); // 整数変更
    });

    // ★追加：他JS（設備費合計など）が参照できるよう公開
    window.__parkingK = parkingKArr;
    window.__parkingDebugK = {
      taxType, coef,
      parkingMonthlyYen,
      renewalFeeKInput,      // ★追加：千円入力
      renewalFeeYen, renewalCount, renewalMonthlyYen,
      parkingAccumYen,
      note: "unit=thousand-yen per month (raw)",
    };
  }

  function attach() {
    const btn = document.getElementById(BTN_ID);
    if (!btn) return;

    btn.addEventListener("click", () => {
      // plBody生成後に実行
      requestAnimationFrame(() => applyParkingSignageRenewal());
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", attach);
  } else {
    attach();
  }
})();
