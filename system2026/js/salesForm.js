// ./js/salesForm.js
(() => {
  "use strict";

  // =========================================
  // 対象ID
  // =========================================
  const SALES_INPUT_IDS = {
    1: "testSales_y1",
    2: "testSales_y2",
    3: "testSales",    // 既存の3年目
    4: "testSales_y4"
  };

  const ADDED_VALUE_ID = "addedValue";

  const TOTAL_IDS = {
    1: "salesPlusAdded_y1",
    2: "salesPlusAdded_y2",
    3: "salesPlusAdded_y3",
    4: "salesPlusAdded_y4"
  };

  // =========================================
  // 共通関数
  // =========================================
  function getEl(id) {
    return document.getElementById(id);
  }

  function isBlank(value) {
    return value == null || String(value).trim() === "";
  }

  function setValue(id, value) {
    const el = getEl(id);
    if (!el) return;
    el.value = value == null ? "" : String(value);
  }

  function clearYear(year) {
    setValue(TOTAL_IDS[year], "");
  }

  function getRawValue(id) {
    const el = getEl(id);
    return el ? String(el.value).trim() : "";
  }

  function isValidDecimalString(value) {
    return /^-?\d+(\.\d+)?$/.test(value);
  }

  function normalizeDecimalParts(value) {
    const negative = value.startsWith("-");
    const abs = negative ? value.slice(1) : value;

    const parts = abs.split(".");
    const intPart = parts[0] || "0";
    const fracPart = parts[1] || "";

    return {
      negative,
      intPart,
      fracPart
    };
  }

  function trimLeadingZeros(str) {
    const trimmed = str.replace(/^0+(?=\d)/, "");
    return trimmed === "" ? "0" : trimmed;
  }

  function trimTrailingZerosFromDecimalString(str) {
    if (!str.includes(".")) return str;
    str = str.replace(/(\.\d*?)0+$/, "$1");
    str = str.replace(/\.$/, "");
    return str;
  }

  function compareAbsDecimalStrings(a, b) {
    const pa = normalizeDecimalParts(a);
    const pb = normalizeDecimalParts(b);

    const fracLen = Math.max(pa.fracPart.length, pb.fracPart.length);
    const ai = trimLeadingZeros(pa.intPart + pa.fracPart.padEnd(fracLen, "0"));
    const bi = trimLeadingZeros(pb.intPart + pb.fracPart.padEnd(fracLen, "0"));

    if (ai.length !== bi.length) {
      return ai.length > bi.length ? 1 : -1;
    }
    if (ai === bi) return 0;
    return ai > bi ? 1 : -1;
  }

  function addPositiveIntegerStrings(a, b) {
    let carry = 0;
    let result = "";
    let i = a.length - 1;
    let j = b.length - 1;

    while (i >= 0 || j >= 0 || carry > 0) {
      const da = i >= 0 ? Number(a[i]) : 0;
      const db = j >= 0 ? Number(b[j]) : 0;
      const sum = da + db + carry;

      result = String(sum % 10) + result;
      carry = Math.floor(sum / 10);

      i--;
      j--;
    }

    return trimLeadingZeros(result);
  }

  function subtractPositiveIntegerStrings(a, b) {
    // a >= b 前提
    let borrow = 0;
    let result = "";
    let i = a.length - 1;
    let j = b.length - 1;

    while (i >= 0) {
      let da = Number(a[i]) - borrow;
      const db = j >= 0 ? Number(b[j]) : 0;

      if (da < db) {
        da += 10;
        borrow = 1;
      } else {
        borrow = 0;
      }

      result = String(da - db) + result;
      i--;
      j--;
    }

    return trimLeadingZeros(result);
  }

  function formatScaledIntegerToDecimalString(intStr, fracLen) {
    intStr = trimLeadingZeros(intStr);

    if (fracLen === 0) return intStr;

    if (intStr.length <= fracLen) {
      intStr = intStr.padStart(fracLen + 1, "0");
    }

    const intPart = intStr.slice(0, intStr.length - fracLen) || "0";
    const fracPart = intStr.slice(intStr.length - fracLen);

    return trimTrailingZerosFromDecimalString(`${intPart}.${fracPart}`);
  }

  function addDecimalStrings(a, b) {
    if (!isValidDecimalString(a) || !isValidDecimalString(b)) return "";

    const pa = normalizeDecimalParts(a);
    const pb = normalizeDecimalParts(b);

    const fracLen = Math.max(pa.fracPart.length, pb.fracPart.length);

    const ai = trimLeadingZeros(pa.intPart + pa.fracPart.padEnd(fracLen, "0"));
    const bi = trimLeadingZeros(pb.intPart + pb.fracPart.padEnd(fracLen, "0"));

    // 符号が同じ → 加算
    if (pa.negative === pb.negative) {
      const summed = addPositiveIntegerStrings(ai, bi);
      const result = formatScaledIntegerToDecimalString(summed, fracLen);
      return pa.negative && result !== "0" ? `-${result}` : result;
    }

    // 符号が異なる → 絶対値比較して減算
    const cmp = compareAbsDecimalStrings(a, b);
    if (cmp === 0) return "0";

    if (cmp > 0) {
      const diff = subtractPositiveIntegerStrings(ai, bi);
      const result = formatScaledIntegerToDecimalString(diff, fracLen);
      return pa.negative ? `-${result}` : result;
    } else {
      const diff = subtractPositiveIntegerStrings(bi, ai);
      const result = formatScaledIntegerToDecimalString(diff, fracLen);
      return pb.negative ? `-${result}` : result;
    }
  }

  // =========================================
  // 計算
  // =========================================
  function recalcYear(year) {
    const salesRaw = getRawValue(SALES_INPUT_IDS[year]);
    const addedRaw = getRawValue(ADDED_VALUE_ID);

    if (isBlank(salesRaw) || isBlank(addedRaw)) {
      clearYear(year);
      return;
    }

    if (!isValidDecimalString(salesRaw) || !isValidDecimalString(addedRaw)) {
      clearYear(year);
      return;
    }

    const total = addDecimalStrings(salesRaw, addedRaw);
    setValue(TOTAL_IDS[year], total);
  }

  function recalcAllSalesForm() {
    recalcYear(1);
    recalcYear(2);
    recalcYear(3);
    recalcYear(4);
  }

  // =========================================
  // イベント
  // =========================================
  function bindSalesInputs() {
    [1, 2, 3, 4].forEach((year) => {
      const el = getEl(SALES_INPUT_IDS[year]);
      if (!el) return;

      el.addEventListener("input", recalcAllSalesForm);
      el.addEventListener("change", recalcAllSalesForm);
    });
  }

  function bindAddedValueInput() {
    const el = getEl(ADDED_VALUE_ID);
    if (!el) return;

    el.addEventListener("input", recalcAllSalesForm);
    el.addEventListener("change", recalcAllSalesForm);
  }

  function setReadonlyOutputs() {
    [1, 2, 3, 4].forEach((year) => {
      const el = getEl(TOTAL_IDS[year]);
      if (el) el.readOnly = true;
    });
  }

  function initSalesForm() {
    setReadonlyOutputs();
    bindSalesInputs();
    bindAddedValueInput();
    recalcAllSalesForm();
  }

  // =========================================
  // 外部公開
  // =========================================
  window.recalcSalesFormYear = recalcYear;
  window.recalcAllSalesForm = recalcAllSalesForm;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSalesForm);
  } else {
    initSalesForm();
  }
})();