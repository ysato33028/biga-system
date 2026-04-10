// ./js/cannibalTable.js
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.4/firebase-app.js";
import {
  getFirestore,
  collection,
  query,
  where,
  limit,
  getDocs,
} from "https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js";

(() => {
  "use strict";

  const MAX_STORES = 5;
  const DEFAULT_GROWTH_RATE = 102.0; // %
  const SUGGEST_LIMIT = 20;
  const MIN_KEYWORD_LEN = 1;

  // ===== Firebase =====
  const firebaseConfig = {
    apiKey: "AIzaSyB6W5BFWF2F4N9PAMAPFQCZgeHzs0mQZgs",
    authDomain: "biga-1151f.firebaseapp.com",
    projectId: "biga-1151f",
    storageBucket: "biga-1151f.firebasestorage.app",
    messagingSenderId: "143231196199",
    appId: "1:143231196199:web:e77ea690698a5e2c1f4202"
  };

  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  const db = getFirestore(app);

  const SELECTOR_IDS = {
    storeCount: "cbTargetStoreCount",
    storeInputContainer: "cbStoreInputContainer",
    waonTable: "waonDistTable",
    plTable: "cannibalPlTable",
    applyButton: "btnApplyCannibal",
  };

  // 合計対象メトリクス
  const CB_METRICS = [
    "avgDaily",
    "sales",
    "gp",
    "labor",
    "rent",
    "utility",
    "depr",
    "otherSga",
    "sgaTotal",
    "op",
  ];

  const $ = (id) => document.getElementById(id);

  // 店舗名 -> shopドキュメント（簡易キャッシュ）
  const shopCacheByName = new Map();

  // 候補キャッシュ: keyword -> [{storeName, ...}]
  const suggestCache = new Map();

  // 入力デバウンス用タイマID: index -> timeoutId
  const suggestTimerByIndex = new Map();

  let refreshToken = 0;
  let isApplying = false;

  function toNumber(value) {
    if (value == null) return 0;
    const s = String(value).trim();
    if (!s) return 0;
    const normalized = s.replace(/[,%％\s,]/g, "");
    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
  }

  function formatNumber(n, digits = 0) {
    if (!Number.isFinite(n)) return "0";
    return n.toLocaleString("ja-JP", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  function formatPercent(n, digits = 1) {
    if (!Number.isFinite(n)) return "";
    return `${(n * 100).toFixed(digits)}%`;
  }

  // 102.0 のような%値
  function formatPercentValue(n, digits = 1) {
    const v = Number(n);
    if (!Number.isFinite(v)) return Number(DEFAULT_GROWTH_RATE).toFixed(digits);
    return v.toFixed(digits);
  }

  function setText(id, text) {
    const el = $(id);
    if (el) el.textContent = text;
  }

  function getText(id) {
    const el = $(id);
    return el ? el.textContent : "";
  }

  function getCellByRowCol(table, rowIndex, colIndex) {
    if (!table || !table.rows || !table.rows[rowIndex]) return null;
    return table.rows[rowIndex].cells[colIndex] || null;
  }

  function showCell(cell, show) {
    if (!cell) return;
    cell.style.display = show ? "table-cell" : "none";
  }

  // cannibalPlTable:
  // 0:項目, 1:合計, 2:新店, 3:store1 ... 7:store5
  const PL_COL = { storeStart: 2 };

  // waonDistTable:
  // 0:項目, 1:store1 ... 5:store5
  const WAON_COL = { storeStart: 1 };

  function getSelectedStoreCount() {
    const sel = $(SELECTOR_IDS.storeCount);
    const n = Number(sel?.value || 1);
    if (!Number.isFinite(n)) return 1;
    return Math.min(MAX_STORES, Math.max(1, n));
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  // ---------- 店舗入力フォーム ----------
  function renderStoreInputForms(storeCount) {
    const wrap = $(SELECTOR_IDS.storeInputContainer);
    if (!wrap) return;

    const oldValues = collectStoreInputValues();

    let html = "";
    for (let i = 1; i <= storeCount; i++) {
      const v = oldValues[i] || {};
      const defaultName = v.name ?? "";
      const defaultTotal = v.total ?? "";
      const defaultImpact = v.impact ?? "";
      const defaultGrowthRate = v.growthRate ?? DEFAULT_GROWTH_RATE;

      html += `
        <div class="cb-store-card" data-store-index="${i}">
          <div class="cb-store-card-title">店舗入力</div>
          <div class="cb-store-grid">
            <label for="cb_store_name_${i}">店舗名　※前方一致検索</label>
            <div class="cb-autocomplete-wrap" style="position:relative;">
              <input
                id="cb_store_name_${i}"
                type="text"
                autocomplete="off"
                value="${escapeHtml(defaultName)}"
                placeholder="例: 渋谷"
              />
              <div
                id="cb_store_suggest_${i}"
                class="cb-suggest-list"
                style="
                  position:absolute;
                  left:0; right:0; top:100%;
                  z-index:9999;
                  background:#fff;
                  border:1px solid #d9d9d9;
                  border-top:none;
                  max-height:220px;
                  overflow:auto;
                  display:none;
                  box-shadow:0 8px 18px rgba(0,0,0,0.12);
                "
              ></div>
            </div>

            <label for="cb_store_users_total_${i}">店舗利用会員数【全数】</label>
            <input id="cb_store_users_total_${i}" type="number" min="0" step="1" value="${escapeHtml(defaultTotal)}" />

            <label for="cb_store_users_impact_${i}">店舗利用会員数【影響数】</label>
            <input id="cb_store_users_impact_${i}" type="number" min="0" step="1" value="${escapeHtml(defaultImpact)}" />

            <label for="cb_store_growth_rate_${i}">既存店伸長率（%）</label>
            <input
              id="cb_store_growth_rate_${i}"
              type="number"
              min="0"
              step="0.1"
              value="${escapeHtml(formatPercentValue(defaultGrowthRate, 1))}"
            />
          </div>
        </div>
      `;
    }

    wrap.innerHTML = html;

    // 店舗名オートコンプリートを有効化
    for (let i = 1; i <= storeCount; i++) {
      bindStoreNameAutocomplete(i);
    }

    // フォーム外クリックで候補を閉じる
    document.addEventListener("click", onDocumentClickCloseSuggest, true);
  }

  function onDocumentClickCloseSuggest(e) {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;
    if (t.closest(".cb-autocomplete-wrap")) return;
    for (let i = 1; i <= MAX_STORES; i++) hideSuggest(i);
  }

  function collectStoreInputValues() {
    const out = {};
    for (let i = 1; i <= MAX_STORES; i++) {
      const nameEl = $(`cb_store_name_${i}`);
      const totalEl = $(`cb_store_users_total_${i}`);
      const impactEl = $(`cb_store_users_impact_${i}`);
      const growthEl = $(`cb_store_growth_rate_${i}`);
      if (!nameEl && !totalEl && !impactEl && !growthEl) continue;

      const rawGrowth = growthEl?.value;
      const growthRate =
        rawGrowth == null || String(rawGrowth).trim() === ""
          ? DEFAULT_GROWTH_RATE
          : toNumber(rawGrowth);

      out[i] = {
        name: nameEl?.value ?? "",
        total: totalEl?.value ?? "",
        impact: impactEl?.value ?? "",
        growthRate,
      };
    }
    return out;
  }

  // ---------- Firebase ----------
  function normalizeShopDoc(data, fallbackKey = "") {
    return {
      storeId: String(data.storeId ?? data.id ?? ""),
      storeName: String(data.storeName ?? fallbackKey),
      dailyAverage: toNumber(data.dailyAverage),
      totalSales: toNumber(data.totalSales),
      grossProfit: toNumber(data.grossProfit),
      laborTotal: toNumber(data.laborTotal),
      rentCost: toNumber(data.rentCost),
      utilityCost: toNumber(data.utilityCost),
      depreciationCost: toNumber(data.depreciationCost),
      sgnaTotal: toNumber(data.sgnaTotal),
      operatingProfit: toNumber(data.operatingProfit),
      operatingDays: toNumber(data.operatingDays),
      registerPattern: String(data.registerPattern ?? ""),
    };
  }

  async function fetchShopByStoreName(storeName) {
    const key = String(storeName ?? "").trim();
    if (!key) return null;
    if (shopCacheByName.has(key)) return shopCacheByName.get(key);

    const q = query(collection(db, "shop"), where("storeName", "==", key), limit(1));
    const snap = await getDocs(q);

    if (snap.empty) {
      shopCacheByName.set(key, null);
      return null;
    }

    const d = snap.docs[0];
    const data = d.data() || {};
    const normalized = normalizeShopDoc(data, key);

    shopCacheByName.set(key, normalized);
    return normalized;
  }

  // storeName prefix検索（渋谷 -> 渋谷◯◯店）
  async function searchShopByStoreNamePrefix(keyword) {
    const key = String(keyword ?? "").trim();
    if (key.length < MIN_KEYWORD_LEN) return [];

    if (suggestCache.has(key)) return suggestCache.get(key);

    const q = query(
      collection(db, "shop"),
      where("storeName", ">=", key),
      where("storeName", "<=", key + "\uf8ff"),
      limit(SUGGEST_LIMIT)
    );

    const snap = await getDocs(q);
    const list = [];
    snap.forEach((d) => {
      const data = d.data() || {};
      const n = normalizeShopDoc({ ...data, id: d.id }, key);
      if (n.storeName) list.push(n);

      // 後で exact 検索しても速いようキャッシュ
      shopCacheByName.set(n.storeName, n);
    });

    // 重複排除
    const uniqMap = new Map();
    for (const x of list) uniqMap.set(x.storeName, x);
    const uniq = Array.from(uniqMap.values());

    suggestCache.set(key, uniq);
    return uniq;
  }

  // ---------- サジェストUI ----------
  function getSuggestBox(index) {
    return $(`cb_store_suggest_${index}`);
  }

  function hideSuggest(index) {
    const box = getSuggestBox(index);
    if (!box) return;
    box.style.display = "none";
    box.innerHTML = "";
  }

  function renderSuggest(index, list) {
    const box = getSuggestBox(index);
    if (!box) return;

    if (!list || list.length === 0) {
      box.style.display = "none";
      box.innerHTML = "";
      return;
    }

    const rows = list
      .map((item) => {
        const name = escapeHtml(item.storeName || "");
        const id = escapeHtml(item.storeId || "");
        return `
          <button
            type="button"
            class="cb-suggest-item"
            data-store-index="${index}"
            data-store-name="${name}"
            style="
              width:100%;
              text-align:left;
              border:none;
              background:#fff;
              padding:8px 10px;
              cursor:pointer;
              border-bottom:1px solid #f1f1f1;
              font-size:13px;
              line-height:1.4;
            "
          >
            <div style="font-weight:600;">${name}</div>
            <div style="font-size:12px; color:#666;">店CD: ${id || "-"}</div>
          </button>
        `;
      })
      .join("");

    box.innerHTML = rows;
    box.style.display = "block";

    box.querySelectorAll(".cb-suggest-item").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        const target = ev.currentTarget;
        if (!(target instanceof HTMLElement)) return;
        const i = Number(target.getAttribute("data-store-index"));
        const selectedName = target.getAttribute("data-store-name") || "";
        const nameInput = $(`cb_store_name_${i}`);
        if (nameInput) {
          nameInput.value = selectedName;
        }
        hideSuggest(i);
      });
    });
  }

  function bindStoreNameAutocomplete(index) {
    const input = $(`cb_store_name_${index}`);
    if (!input) return;

    // フォーカス時に候補を出す（入力済なら検索）
    input.addEventListener("focus", async () => {
      const kw = String(input.value ?? "").trim();
      if (kw.length < MIN_KEYWORD_LEN) return;
      try {
        const list = await searchShopByStoreNamePrefix(kw);
        renderSuggest(index, list);
      } catch (e) {
        console.warn("[cannibalDynamicTable] suggest focus error", e);
      }
    });

    input.addEventListener("input", () => {
      const kw = String(input.value ?? "").trim();

      if (suggestTimerByIndex.has(index)) {
        clearTimeout(suggestTimerByIndex.get(index));
      }

      if (kw.length < MIN_KEYWORD_LEN) {
        hideSuggest(index);
        return;
      }

      const timerId = setTimeout(async () => {
        try {
          const list = await searchShopByStoreNamePrefix(kw);
          renderSuggest(index, list);
        } catch (e) {
          console.warn("[cannibalDynamicTable] suggest input error", e);
          hideSuggest(index);
        }
      }, 180);

      suggestTimerByIndex.set(index, timerId);
    });

    input.addEventListener("keydown", (e) => {
      // ESCで閉じる
      if (e.key === "Escape") {
        hideSuggest(index);
      }
    });

    input.addEventListener("blur", () => {
      // クリック選択より先に閉じないよう少し遅延
      setTimeout(() => hideSuggest(index), 160);
    });
  }

  // 年次値 -> 単月値（営業日数ベース）
  // 要件:
  // - operatingDays === 365 のとき: v / 12
  // - それ以外（>0）のとき: v / operatingDays * 30
  // - 未設定・0以下・非数はフォールバックで v / 12
  function monthlyByOperatingDays(v, operatingDays) {
    if (v == null) return null;
    const num = Number(v);
    if (!Number.isFinite(num)) return null;

    const days = Number(operatingDays);

    if (Number.isFinite(days) && days > 0) {
      if (days === 365) {
        return num / 12;
      }
      return (num / days) * 30;
    }

    return num / 12;
  }

  // ---------- 反映 ----------
  async function syncStoreInputsToTablesAsync(token) {
    const count = getSelectedStoreCount();

    for (let i = 1; i <= MAX_STORES; i++) {
      if (token !== refreshToken) return; // 最新更新のみ有効

      const name = $(`cb_store_name_${i}`)?.value?.trim() || `${i}店舗目`;
      const total = toNumber($(`cb_store_users_total_${i}`)?.value);
      const impact = toNumber($(`cb_store_users_impact_${i}`)?.value);

      // 既存店伸長率（入力フォーム値）
      const growthInput = $(`cb_store_growth_rate_${i}`);
      let growthRatePercent = DEFAULT_GROWTH_RATE;
      if (growthInput) {
        const raw = growthInput.value;
        growthRatePercent =
          raw == null || String(raw).trim() === ""
            ? DEFAULT_GROWTH_RATE
            : toNumber(raw);

        if (String(raw ?? "").trim() === "") {
          growthInput.value = formatPercentValue(DEFAULT_GROWTH_RATE, 1);
        }
      }

      // ヘッダ反映
      setText(`waon_col_store${i}`, name);
      setText(`cb_col_store${i}`, name);

      // WAON値
      setText(`waon_users_total_${i}`, formatNumber(total, 0));
      setText(`waon_users_impact_${i}`, formatNumber(impact, 0));

      const ratioId = `waon_impact_ratio_${i}`;
      if (total <= 0) {
        setText(ratioId, "");
      } else {
        setText(ratioId, formatPercent(impact / total, 1));
      }

      // 既存店伸長率
      setText(`waon_growth_${i}`, `${formatPercentValue(growthRatePercent, 1)}%`);

      // Firebaseから店舗データ取得（店舗名一致）
      let shop = null;
      if (i <= count && name && !/^\d+店舗目$/.test(name)) {
        try {
          shop = await fetchShopByStoreName(name);
        } catch (e) {
          console.warn(`[cannibalDynamicTable] 店舗取得失敗 i=${i}`, e);
        }
      }

      // レジパターン
      setText(`waon_staff_${i}`, shop?.registerPattern || "");

      // PL列（store1..5）
      const avgDaily = shop?.dailyAverage ?? null;
      const opDays = shop?.operatingDays ?? null;

      const sales = monthlyByOperatingDays(shop?.totalSales ?? null, opDays);
      const gp = monthlyByOperatingDays(shop?.grossProfit ?? null, opDays);
      const labor = monthlyByOperatingDays(shop?.laborTotal ?? null, opDays);
      const rent = monthlyByOperatingDays(shop?.rentCost ?? null, opDays);
      const utility = monthlyByOperatingDays(shop?.utilityCost ?? null, opDays);
      const depr = monthlyByOperatingDays(shop?.depreciationCost ?? null, opDays);
      const sgaTotal = monthlyByOperatingDays(shop?.sgnaTotal ?? null, opDays);
      const op = monthlyByOperatingDays(shop?.operatingProfit ?? null, opDays);

      // その他販管費 = 販売一般管理費合計 - (人件費 + 地代家賃 + 水道光熱費 + 減価償却費)
      let otherSga = null;
      if (sgaTotal != null && labor != null && rent != null && utility != null && depr != null) {
        otherSga = sgaTotal - (labor + rent + utility + depr);
      }

      setText(`cb_avgDaily_store${i}`, avgDaily == null ? "" : formatNumber(avgDaily, 0));
      setText(`cb_sales_store${i}`, sales == null ? "" : formatNumber(sales, 0));
      setText(`cb_gp_store${i}`, gp == null ? "" : formatNumber(gp, 0));
      setText(`cb_labor_store${i}`, labor == null ? "" : formatNumber(labor, 0));
      setText(`cb_rent_store${i}`, rent == null ? "" : formatNumber(rent, 0));
      setText(`cb_utility_store${i}`, utility == null ? "" : formatNumber(utility, 0));
      setText(`cb_depr_store${i}`, depr == null ? "" : formatNumber(depr, 0));
      setText(`cb_otherSga_store${i}`, otherSga == null ? "" : formatNumber(otherSga, 0));
      setText(`cb_sgaTotal_store${i}`, sgaTotal == null ? "" : formatNumber(sgaTotal, 0));
      setText(`cb_op_store${i}`, op == null ? "" : formatNumber(op, 0));

      // 非表示店舗はクリア
      if (i > count) {
        setText(`waon_users_total_${i}`, "");
        setText(`waon_users_impact_${i}`, "");
        setText(`waon_impact_ratio_${i}`, "");
        setText(`waon_growth_${i}`, "");
        setText(`waon_staff_${i}`, "");

        setText(`cb_avgDaily_store${i}`, "");
        setText(`cb_sales_store${i}`, "");
        setText(`cb_gp_store${i}`, "");
        setText(`cb_labor_store${i}`, "");
        setText(`cb_rent_store${i}`, "");
        setText(`cb_utility_store${i}`, "");
        setText(`cb_depr_store${i}`, "");
        setText(`cb_otherSga_store${i}`, "");
        setText(`cb_sgaTotal_store${i}`, "");
        setText(`cb_op_store${i}`, "");
      }
    }

    // 合計は1〜5店舗の各項目合計（新店は含めない）
    recalcCannibalTotalsFromStoresOnly();
  }

  function scheduleRefresh() {
    refreshToken += 1;
    const token = refreshToken;
    return syncStoreInputsToTablesAsync(token);
  }

  // ---------- 列表示 ----------
  function applyStoreColumnVisibility(storeCount) {
    const waonTable = $(SELECTOR_IDS.waonTable);
    const plTable = $(SELECTOR_IDS.plTable);

    for (let i = 1; i <= MAX_STORES; i++) {
      const visible = i <= storeCount;

      // WAON: 1..5
      if (waonTable?.rows) {
        const waonCol = WAON_COL.storeStart + (i - 1);
        for (let r = 0; r < waonTable.rows.length; r++) {
          showCell(getCellByRowCol(waonTable, r, waonCol), visible);
        }
      }

      // PL: 3..7
      if (plTable?.rows) {
        const plCol = PL_COL.storeStart + (i - 1);
        for (let r = 0; r < plTable.rows.length; r++) {
          showCell(getCellByRowCol(plTable, r, plCol), visible);
        }
      }
    }

    // 2026年度ヘッダのcolspan = 合計1 + 新店1 + storeCount
    const topRow = $("cbHdrTopRow");
    if (topRow?.cells?.[1]) {
      topRow.cells[1].colSpan = 2 + storeCount;
    }

    // 「単月PL」行のcolspan
    const sectionCell = $(SELECTOR_IDS.plTable)?.querySelector("th.section");
    if (sectionCell) {
      sectionCell.colSpan = 3 + storeCount;
    }
  }

  // ---------- 合計再計算 ----------
  // 要件: 合計は1〜5店舗の各項目合計（新店は含めない）
  function recalcCannibalTotalsFromStoresOnly() {
    for (const m of CB_METRICS) {
      const idTotal = `cb_${m}_total`;
      let sum = 0;
      for (let i = 1; i <= MAX_STORES; i++) {
        sum += toNumber(getText(`cb_${m}_store${i}`));
      }
      const digits = m === "avgDaily" ? 0 : 0;
      setText(idTotal, formatNumber(sum, digits));
    }
  }

  function updateBySelection() {
    const count = getSelectedStoreCount();
    renderStoreInputForms(count);
    applyStoreColumnVisibility(count);

    // ここでは計算しない（ボタン待ち）
    for (const m of CB_METRICS) {
      
    }
  }

  function bindEvents() {
    const sel = $(SELECTOR_IDS.storeCount);
    if (!sel) {
      console.warn("[cannibalDynamicTable] #cbTargetStoreCount が見つかりません。");
      return;
    }
    sel.addEventListener("change", updateBySelection);

    // ★ ボタン押下時のみ計算実行
    const btnApply = $(SELECTOR_IDS.applyButton);
    if (!btnApply) {
      console.warn("[cannibalDynamicTable] #btnApplyCannibal が見つかりません。");
      return;
    }

    btnApply.addEventListener("click", async () => {
      if (isApplying) return;
      isApplying = true;
      btnApply.disabled = true;
      const prevText = btnApply.textContent;
      btnApply.textContent = "計算中...";

      try {
        await scheduleRefresh();
      } catch (e) {
        console.error("[cannibalDynamicTable] apply error", e);
        alert(`カニバリ計算でエラーが発生しました。\n${e?.message || e}`);
      } finally {
        isApplying = false;
        btnApply.disabled = false;
        btnApply.textContent = prevText || "カニバリ計算";
      }
    });
  }

  function validateRequiredDom() {
    const missing = [];
    if (!$(SELECTOR_IDS.storeCount)) missing.push(`#${SELECTOR_IDS.storeCount}`);
    if (!$(SELECTOR_IDS.storeInputContainer)) missing.push(`#${SELECTOR_IDS.storeInputContainer}`);
    if (!$(SELECTOR_IDS.waonTable)) missing.push(`#${SELECTOR_IDS.waonTable}`);
    if (!$(SELECTOR_IDS.plTable)) missing.push(`#${SELECTOR_IDS.plTable}`);
    if (!$(SELECTOR_IDS.applyButton)) missing.push(`#${SELECTOR_IDS.applyButton}`);
    if (missing.length) {
      console.warn("[cannibalDynamicTable] 不足DOM:", missing.join(", "));
    }
  }

  function init() {
    validateRequiredDom();
    bindEvents();
    updateBySelection(); // 初期描画のみ（計算はボタン押下で）
    window.updateCannibalByStoreCount = updateBySelection;
    window.applyCannibalCalculation = () => {
      const btn = $(SELECTOR_IDS.applyButton);
      if (btn) btn.click();
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
