// ./js/constructionCard.js
import {
  calcInteriorTotalByExcelFormula,
  renderAirconShapeAmountFromConstruction,
  renderPartitionAmountFromConstruction,
  logShutterAmountFromConstruction,
  calcRefrigerationTotalByExcelFormula,
  logLightingDeliveryTotalByArea,
  logFloorMaterialDeliveryTotalByArea,
  logRollScreenAmountFromConstruction,
  calcGondolaTotalByExcelFormula,
  logHCRefrigeratedCaseTotal,
  logDrinkFixtureTotal,
  calcSignNewDesignTotalByExcelFormula,
  logDesignTotalByArea,
  logPhotocatalystTotalByArea,
  logTobaccoFixtureByLicense,
  renderUsageIssueAmountFromConstruction,
  renderAsbestosAmountFromConstruction,
  logSystemRegisterTotalByCustomerForecast,
  logOtherSystemTotalByExcelFormula,
  logBihin1KawajunByArea,
  logBihin2TaikoAndLockerFromConstruction
} from "./initialCost.js";

function getSpotIdFromPage() {
  return (
    new URLSearchParams(location.search).get("id") ||
    sessionStorage.getItem("propertyId") ||
    ""
  );
}

function toNumberSafe(v) {
  const n = Number(String(v ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
}

/** 千円の表示用（整数） */
function fmtK(v) {
  return Math.round(toNumberSafe(v)).toLocaleString("ja-JP");
}

/**
 * ラベル名を含む .cm-item-card から金額（input[type=number]）を取得
 */
function getStdExtraAmountByLabel(labelText) {
  const cards = Array.from(document.querySelectorAll(".cm-item-card"));
  for (const card of cards) {
    const labels = Array.from(card.querySelectorAll(".cm-label"));
    const hit = labels.some((l) => String(l.textContent || "").includes(labelText));
    if (!hit) continue;

    const amountInput =
      card.querySelector('input.cm-input.amt[type="number"]') ||
      card.querySelector('input.amt[type="number"]') ||
      card.querySelector('input[type="number"]');

    if (amountInput) return toNumberSafe(amountInput.value);

    const textInput =
      card.querySelector('input.cm-input.req[type="text"]') ||
      card.querySelector('input[type="text"]');
    if (textInput) return toNumberSafe(textInput.value);
  }
  return 0;
}

/**
 * 標準外カードから「先行解体」の入力値を取得
 */
function getAdvancedDemolitionAmountK() {
  const byId =
    document.getElementById("advancedDemolitionAmountDisplay") ||
    document.getElementById("preDemolitionAmountDisplay");
  if (byId) return toNumberSafe(byId.value);

  return getStdExtraAmountByLabel("先行解体");
}

/** 工事合計(10年償却)を表示 */
function setConstructionTotal10yK(totalK) {
  const val = toNumberSafe(totalK);
  window.__constructionTotal10yK = val;

  const el = document.getElementById("construction-total-10y");
  if (!el) return;

  if ("value" in el) {
    el.value = String(val);
  } else {
    el.textContent = fmtK(val);
  }
}

/** 投資金額合計を表示（#construction-total） */
function setConstructionTotalInvestmentK(totalK) {
  const val = toNumberSafe(totalK);
  window.__constructionTotalInvestmentK = val;

  const el = document.getElementById("construction-total");
  if (!el) return;

  if ("value" in el) {
    el.value = String(val);
  } else {
    el.textContent = fmtK(val);
  }
}

/**
 * 月額・月数から費用を算出（k入力があれば優先）
 * 例: 敷金
 * - k: #init-deposit-k
 * - months: #init-deposit-months
 */
function calcInitialFeeK(kInputId, monthsInputId) {
  const kEl = document.getElementById(kInputId);
  const mEl = document.getElementById(monthsInputId);

  const kVal = toNumberSafe(kEl?.value);
  const mVal = toNumberSafe(mEl?.value);

  // kが入力されていればそれを優先
  if (kEl && String(kEl.value ?? "").trim() !== "") return kVal;

  // k未入力時は月額×ヶ月（m未入力なら0）
  return kVal * mVal;
}

/** 初期費用（投資金額に加算する分） */
function getInitialCostInputsK() {
  const depositK = calcInitialFeeK("init-deposit-k", "init-deposit-months");
  const keyMoneyK = calcInitialFeeK("init-keymoney-k", "init-keymoney-months");
  const brokerageK = calcInitialFeeK("init-brokerage-k", "init-brokerage-months");
  const consultK = calcInitialFeeK("init-consult-k", "init-consult-months");
  const constructionAssistanceK = toNumberSafe(
    document.getElementById("construction-assistance-k")?.value
  );

  const initialInputTotalK =
    depositK + keyMoneyK + brokerageK + consultK + constructionAssistanceK;

  return {
    depositK,
    keyMoneyK,
    brokerageK,
    consultK,
    constructionAssistanceK,
    initialInputTotalK
  };
}

async function runAllCalculationsAndLogs() {
  const explicitSpotId =
    getSpotIdFromPage() ||
    sessionStorage.getItem("currentSpotId") ||
    sessionStorage.getItem("spotId") ||
    "";

  const airconLabel =
    document.getElementById("airconShapeDisplay")?.value || "区画整形 □";
  const partitionLabel =
    document.getElementById("partitionDisplay")?.value || "(間仕切り)壁新規・不明";
  const usageIssueLabel =
    document.getElementById("usageIssueDisplay")?.value || "既存物販（問題なし）";
  const asbestosLabel =
    document.getElementById("asbestosStatusDisplay")?.value || "対応不要";

  console.groupCollapsed("[btnCalc] 計算結果");

  const interiorResult = await calcInteriorTotalByExcelFormula(explicitSpotId);
  const airconShapeTotal = await renderAirconShapeAmountFromConstruction(airconLabel);
  const partitionTotal = await renderPartitionAmountFromConstruction(partitionLabel);
  const shutterTotal = await logShutterAmountFromConstruction();
  const refrigerationTotal = await calcRefrigerationTotalByExcelFormula();
  const lightingTotal = await logLightingDeliveryTotalByArea(explicitSpotId);
  const floorMaterialTotal = await logFloorMaterialDeliveryTotalByArea(explicitSpotId);
  const rollScreenTotal = await logRollScreenAmountFromConstruction();
  const gondolaTotal = await calcGondolaTotalByExcelFormula(explicitSpotId);
  const hcTotal = await logHCRefrigeratedCaseTotal(explicitSpotId);
  const drinkFixtureTotal = await logDrinkFixtureTotal(explicitSpotId);
  const signNewDesignTotal = await calcSignNewDesignTotalByExcelFormula(explicitSpotId);
  const designTotal = await logDesignTotalByArea(explicitSpotId);
  const photocatalystTotal = await logPhotocatalystTotalByArea(explicitSpotId);
  const tobaccoFixtureTotal = await logTobaccoFixtureByLicense(explicitSpotId);
  const usageIssueTotal = await renderUsageIssueAmountFromConstruction(usageIssueLabel);
  const asbestosTotal = await renderAsbestosAmountFromConstruction(asbestosLabel);
  const registerSystemTotal = await logSystemRegisterTotalByCustomerForecast(explicitSpotId);
  const otherSystemTotal = await logOtherSystemTotalByExcelFormula();

  // 個別ログ対象
  const bihin1KawajunTotal = await logBihin1KawajunByArea(explicitSpotId);
  const bihin2Res = await logBihin2TaikoAndLockerFromConstruction();
  const bihin2TaikoD111 = toNumberSafe(bihin2Res?.d111);
  const lockerEtcD113 = toNumberSafe(bihin2Res?.d113);

  // ===== 入力フォーム値（標準外）=====
  const preDemolitionInputK = getAdvancedDemolitionAmountK();
  const bKojiInputK = getStdExtraAmountByLabel("B工事");

  const zenkannJikahouK = getStdExtraAmountByLabel("全館自火報");
  const dansaHosouK = getStdExtraAmountByLabel("段差解消");
  const denchuSonotaK = getStdExtraAmountByLabel("電柱移設");
  const stdOther3TotalK = zenkannJikahouK + dansaHosouK + denchuSonotaK;

  // ===== 工事合計(10年償却) =====
  // ※ ⑫備品1 / ⑬備品2(D111) / ロッカー(D113) は含めない
  const constructionTotal10yK =
    toNumberSafe(interiorResult) +
    toNumberSafe(airconShapeTotal) +
    toNumberSafe(partitionTotal) +
    toNumberSafe(shutterTotal) +
    toNumberSafe(refrigerationTotal) +
    toNumberSafe(lightingTotal) +
    toNumberSafe(floorMaterialTotal) +
    toNumberSafe(rollScreenTotal) +
    toNumberSafe(gondolaTotal) +
    toNumberSafe(hcTotal) +
    toNumberSafe(drinkFixtureTotal) +
    toNumberSafe(signNewDesignTotal) +
    toNumberSafe(designTotal) +
    toNumberSafe(photocatalystTotal) +
    toNumberSafe(tobaccoFixtureTotal) +
    toNumberSafe(usageIssueTotal) +
    toNumberSafe(preDemolitionInputK) +
    toNumberSafe(bKojiInputK) +
    toNumberSafe(stdOther3TotalK) +
    toNumberSafe(asbestosTotal) +
    toNumberSafe(registerSystemTotal) +
    toNumberSafe(otherSystemTotal);

  setConstructionTotal10yK(constructionTotal10yK);

  // ===== 投資金額合計（工事全体 + 初期費用入力）=====
  // 工事側は「投資金額テーブル」の全項目を加算（⑫/⑬/ロッカー含む）
  const constructionTotalK =
    toNumberSafe(interiorResult) +
    toNumberSafe(airconShapeTotal) +
    toNumberSafe(partitionTotal) +
    toNumberSafe(shutterTotal) +
    toNumberSafe(refrigerationTotal) +
    toNumberSafe(lightingTotal) +
    toNumberSafe(floorMaterialTotal) +
    toNumberSafe(rollScreenTotal) +
    toNumberSafe(gondolaTotal) +
    toNumberSafe(hcTotal) +
    toNumberSafe(drinkFixtureTotal) +
    toNumberSafe(signNewDesignTotal) +
    toNumberSafe(designTotal) +
    toNumberSafe(photocatalystTotal) +
    toNumberSafe(tobaccoFixtureTotal) +
    toNumberSafe(usageIssueTotal) +
    toNumberSafe(preDemolitionInputK) +
    toNumberSafe(bKojiInputK) +
    toNumberSafe(stdOther3TotalK) +
    toNumberSafe(asbestosTotal) +
    toNumberSafe(registerSystemTotal) +
    toNumberSafe(otherSystemTotal) +
    toNumberSafe(bihin1KawajunTotal) +
    toNumberSafe(bihin2TaikoD111) +
    toNumberSafe(lockerEtcD113);

  const {
    depositK,
    keyMoneyK,
    brokerageK,
    consultK,
    constructionAssistanceK,
    initialInputTotalK
  } = getInitialCostInputsK();

  const investmentTotalK = constructionTotalK + initialInputTotalK;

  // 画面反映
  setConstructionTotalInvestmentK(investmentTotalK);

  // ===== READ ONLYカードへ反映 =====
  window.currentConstruction = {
    // 一般工事
    interior: toNumberSafe(interiorResult),
    airConditioning: toNumberSafe(airconShapeTotal),
    partition: toNumberSafe(partitionTotal),
    shutter: toNumberSafe(shutterTotal),

    // 冷凍冷蔵・什器
    refrigeration: toNumberSafe(refrigerationTotal),

    // 建築・備品
    lighting: toNumberSafe(lightingTotal),
    flooring: toNumberSafe(floorMaterialTotal),
    rollScreen: toNumberSafe(rollScreenTotal),

    // 陳列器具什器
    gondola: toNumberSafe(gondolaTotal),
    hcFixtures: toNumberSafe(hcTotal),
    drinkFixtures: toNumberSafe(drinkFixtureTotal),

    // 看板工事
    signNewDesign: toNumberSafe(signNewDesignTotal),

    // その他備品・設計費用
    design: toNumberSafe(designTotal),
    equipment1Kajun: toNumberSafe(bihin1KawajunTotal),
    equipment2Taiko: toNumberSafe(bihin2TaikoD111),
    miscBackroomItems: toNumberSafe(lockerEtcD113),
    photocatalyst: toNumberSafe(photocatalystTotal),
    tobaccoFixtures: toNumberSafe(tobaccoFixtureTotal),

    // 標準外工事
    usageChange: toNumberSafe(usageIssueTotal),
    preDemolition: toNumberSafe(preDemolitionInputK),
    bWork: toNumberSafe(bKojiInputK),
    fireAlarmEtc: toNumberSafe(stdOther3TotalK),
    asbestos: toNumberSafe(asbestosTotal),

    // システム費用
    registerSystem: toNumberSafe(registerSystemTotal),
    otherSystem: toNumberSafe(otherSystemTotal),

    // 合計系（必要なら別UIから利用）
    constructionTotal10yK: toNumberSafe(constructionTotal10yK),
    constructionTotalK: toNumberSafe(constructionTotalK),
    investmentTotalK: toNumberSafe(investmentTotalK),

    // 初期費用内訳
    initDepositK: toNumberSafe(depositK),
    initKeyMoneyK: toNumberSafe(keyMoneyK),
    initBrokerageK: toNumberSafe(brokerageK),
    initConsultK: toNumberSafe(consultK),
    constructionAssistanceK: toNumberSafe(constructionAssistanceK),
    initialInputTotalK: toNumberSafe(initialInputTotalK)
  };

  // 工事10年（従来）
  console.table({
    "②内装合計(千円)": interiorResult,
    "④空調(千円)": airconShapeTotal,
    "⑦間仕切り(千円)": partitionTotal,
    "⑨シャッター(千円)": shutterTotal,
    "③冷設合計(千円)": refrigerationTotal,
    "⑧照明(千円)": lightingTotal,
    "⑩床材(千円)": floorMaterialTotal,
    "⑭ロールスクリーン(千円)": rollScreenTotal,
    "⑥ゴンドラ合計(千円)": gondolaTotal,
    "⑪H&C什器(千円)": hcTotal,
    "⑯ドリンク什器(千円)": drinkFixtureTotal,
    "⑤看板・ニューデザイン(千円)": signNewDesignTotal,
    "①設計(千円)": designTotal,
    "⑮光触媒(千円)": photocatalystTotal,
    "タバコ什器(千円)": tobaccoFixtureTotal,
    "⑰用途の問題(千円)": usageIssueTotal,
    "標準外_先行解体_入力値(千円)": preDemolitionInputK,
    "標準外_B工事_入力値(千円)": bKojiInputK,
    "標準外_全館自火報等その他_3項目合計(千円)": stdOther3TotalK,
    "標準外_アスベスト(千円)": asbestosTotal,
    "システム費用_レジ(千円)": registerSystemTotal,
    "システム費用_その他システム(千円)": otherSystemTotal,
    "工事合計(10年償却)(千円)": constructionTotal10yK
  });

  // 投資金額合計テーブル（要件）
  console.table({
    "②内装合計(千円)": interiorResult,
    "④空調(千円)": airconShapeTotal,
    "⑦間仕切り(千円)": partitionTotal,
    "⑨シャッター(千円)": shutterTotal,
    "③冷設合計(千円)": refrigerationTotal,
    "⑧照明(千円)": lightingTotal,
    "⑩床材(千円)": floorMaterialTotal,
    "⑭ロールスクリーン(千円)": rollScreenTotal,
    "⑥ゴンドラ合計(千円)": gondolaTotal,
    "⑪H&C什器(千円)": hcTotal,
    "⑯ドリンク什器(千円)": drinkFixtureTotal,
    "⑤看板・ニューデザイン(千円)": signNewDesignTotal,
    "①設計(千円)": designTotal,
    "⑮光触媒(千円)": photocatalystTotal,
    "タバコ什器(千円)": tobaccoFixtureTotal,
    "⑰用途の問題(千円)": usageIssueTotal,
    "標準外_先行解体_入力値(千円)": preDemolitionInputK,
    "標準外_B工事_入力値(千円)": bKojiInputK,
    "標準外_全館自火報等その他_3項目合計(千円)": stdOther3TotalK,
    "標準外_アスベスト(千円)": asbestosTotal,
    "システム費用_レジ(千円)": registerSystemTotal,
    "システム費用_その他システム(千円)": otherSystemTotal,
    "⑫備品1(河淳)_個別(千円)": bihin1KawajunTotal,
    "⑬備品2(太幸)_工事!D111_個別(千円)": bihin2TaikoD111,
    "ロッカー等_工事!D113_個別(千円)": lockerEtcD113,

    "初期費用_敷金(千円)": depositK,
    "初期費用_礼金(千円)": keyMoneyK,
    "初期費用_仲介手数料(千円)": brokerageK,
    "初期費用_コンサル費用(千円)": consultK,
    "初期費用_建設協力金(千円)": constructionAssistanceK,
    "初期費用_小計(千円)": initialInputTotalK,

    "工事小計(投資用)(千円)": constructionTotalK,
    "投資金額合計(千円)": investmentTotalK
  });

  console.log(`[⑫備品1(河淳)] 個別(千円): ${fmtK(bihin1KawajunTotal)} ※10年合計に含めない`);
  console.log(`[⑬備品2(太幸)] D111 個別(千円): ${fmtK(bihin2TaikoD111)} ※10年合計に含めない`);
  console.log(`[ロッカー等] D113 個別(千円): ${fmtK(lockerEtcD113)} ※10年合計に含めない`);
  console.log(`[工事合計(10年償却)] 合計(千円): ${fmtK(constructionTotal10yK)}`);
  console.log(`[投資金額合計] 合計(千円): ${fmtK(investmentTotalK)} -> #construction-total`);
  console.groupEnd();

  return {
    constructionTotal10yK,
    constructionTotalK,
    initialInputTotalK,
    investmentTotalK
  };
}

function bindCalcButtonOnce() {
  const btn = document.getElementById("btnConstructionCalc");
  if (!btn) return;

  if (btn.dataset.boundCalcClick === "1") return;
  btn.dataset.boundCalcClick = "1";

  btn.addEventListener("click", async () => {
    try {
      await runAllCalculationsAndLogs();
    } catch (e) {
      console.error("[btnCalc] 実行エラー:", e);
      alert("計算に失敗しました。コンソールを確認してください。");
    }
  });
}

/** 初期費用入力が変わったら #construction-total を再計算したい場合 */
function bindInvestmentInputAutoRecalc() {
  const ids = [
    "init-deposit-k", "init-deposit-months",
    "init-keymoney-k", "init-keymoney-months",
    "init-brokerage-k", "init-brokerage-months",
    "init-consult-k", "init-consult-months",
    "construction-assistance-k"
  ];

  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (el.dataset.boundInvestmentInput === "1") continue;
    el.dataset.boundInvestmentInput = "1";

    el.addEventListener("change", async () => {
      // 直近の工事計算結果を含めて全体再計算
      try {
        await runAllCalculationsAndLogs();
      } catch (e) {
        console.warn("[investment auto recalc] 再計算失敗:", e);
      }
    });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    bindCalcButtonOnce();
    bindInvestmentInputAutoRecalc();
  }, { once: true });
} else {
  bindCalcButtonOnce();
  bindInvestmentInputAutoRecalc();
}
