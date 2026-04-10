// ./js/shop.js
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.4/firebase-app.js";
import {
  getFirestore,
  doc,
  serverTimestamp,
  writeBatch,
  getDocs,
  query,
  collection,
  where,
  documentId
} from "https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js";

(() => {
  "use strict";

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

  const fileInput = document.getElementById("fileInput");
  const btnLoad = document.getElementById("btnLoad");

  const chipFile = document.getElementById("chipFile");
  const chipCount = document.getElementById("chipCount");
  const chipValidation = document.getElementById("chipValidation");

  const previewTable = document.getElementById("previewTable");
  const logBox = document.getElementById("logBox");

  // 必須ヘッダー
  const REQUIRED_HEADERS = ["店ＣＤ", "店 名"];

  // ヘッダー名 => Firestoreフィールド
  const HEADER_MAP = {
    "店ＣＤ": "storeId",
    "店 名": "storeName",
    "総売上高": "totalSales",
    "営業総利益": "grossProfit",
    "人件費合計": "laborTotal",
    "水道光熱費": "utilityCost",
    "地代家賃": "rentCost",
    "販売一般管理費合計": "sgnaTotal",
    "営業利益": "operatingProfit",
    "減価償却費": "depreciationCost",
    "日平均": "dailyAverage",
    "営業日数": "operatingDays", // 追加
    "時給": "hourlyWage",
    "レジパターン": "registerPattern"
  };

  const NUMERIC_KEYS = new Set([
    "totalSales",
    "grossProfit",
    "laborTotal",
    "utilityCost",
    "rentCost",
    "sgnaTotal",
    "operatingProfit",
    "depreciationCost",
    "dailyAverage",
    "operatingDays", // 追加
    "hourlyWage"
  ]);

  let isProcessing = false;

  function setLog(msg) {
    logBox.textContent = `ログ: ${msg}`;
  }

  function setChip(el, text, type = "") {
    el.className = "chip" + (type ? ` ${type}` : "");
    el.textContent = text;
  }

  function escapeHtml(s) {
    return String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function normalizeHeader(s) {
    return String(s ?? "").replace(/\u3000/g, " ").trim();
  }

  function toNumberOrNull(v) {
    const s = String(v ?? "").trim();
    if (!s) return null;
    const cleaned = s.replaceAll(",", "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }

  function normalizeRows(rawRows) {
    if (!rawRows.length) return { headers: [], rows: [] };

    const headers = (rawRows[0] || []).map((x) => normalizeHeader(x));

    const rows = rawRows
      .slice(1)
      .filter((r) => Array.isArray(r))
      .map((cols) => {
        const obj = {};
        for (let i = 0; i < headers.length; i++) {
          obj[headers[i]] =
            cols[i] !== undefined && cols[i] !== null ? String(cols[i]).trim() : "";
        }
        return obj;
      })
      .filter((row) => headers.some((key) => String(row[key] ?? "").trim() !== ""));

    return { headers, rows };
  }

  function validate(rows, headers) {
    const missingCols = REQUIRED_HEADERS.filter((h) => !headers.includes(h));
    const rowErrors = [];

    if (missingCols.length === 0) {
      rows.forEach((r, idx) => {
        const missing = REQUIRED_HEADERS.filter((h) => !String(r[h] ?? "").trim());
        if (missing.length) {
          rowErrors.push(`行 ${idx + 2}: ${missing.join(", ")} が未入力`);
        }
      });
    }

    return { missingCols, rowErrors };
  }

  function renderTable(headers, rows) {
    if (!headers.length) {
      previewTable.innerHTML = `
        <thead><tr><th>ここにプレビューが表示されます</th></tr></thead>
        <tbody><tr><td>XLSXを読み込んでください</td></tr></tbody>
      `;
      return;
    }

    const thead = `<thead><tr>${headers
      .map((h) => `<th>${escapeHtml(h)}</th>`)
      .join("")}</tr></thead>`;
    const sliced = rows.slice(0, 500);

    const tbody = `<tbody>${
      sliced
        .map(
          (r) =>
            `<tr>${headers.map((h) => `<td>${escapeHtml(r[h] ?? "")}</td>`).join("")}</tr>`
        )
        .join("")
    }</tbody>`;

    previewTable.innerHTML = thead + tbody;
  }

  async function readXlsxTo2DArray(file) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    if (!wb.SheetNames?.length) throw new Error("シートが見つかりません");
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
  }

  function buildFirestoreDoc(row) {
    const out = {};

    for (const [jpHeader, fieldName] of Object.entries(HEADER_MAP)) {
      const raw = row[jpHeader] ?? "";
      if (NUMERIC_KEYS.has(fieldName)) {
        out[fieldName] = toNumberOrNull(raw);
      } else {
        out[fieldName] = String(raw ?? "").trim() || null;
      }
    }

    out.updatedAt = serverTimestamp();
    out.source = "xlsx_upload";

    return out;
  }

  // ファイル内の同一店ＣＤ重複を除去（後勝ち）
  function dedupeRowsByStoreId(rows) {
    const map = new Map();
    const dupIds = new Set();

    for (const r of rows) {
      const id = String(r["店ＣＤ"] ?? "").trim();
      if (!id) continue;
      if (map.has(id)) dupIds.add(id);
      map.set(id, r); // 後勝ち
    }

    return {
      uniqueRows: Array.from(map.values()),
      duplicateIdsInFile: Array.from(dupIds)
    };
  }

  // Firestore上の既存IDを取得（where in の上限10のため分割）
  async function getExistingIdsInFirestore(storeIds) {
    const existing = new Set();
    const ids = Array.from(new Set(storeIds.filter(Boolean)));
    const IN_LIMIT = 10;

    for (let i = 0; i < ids.length; i += IN_LIMIT) {
      const chunk = ids.slice(i, i + IN_LIMIT);
      const q = query(collection(db, "shop"), where(documentId(), "in", chunk));
      const snap = await getDocs(q);
      snap.forEach((d) => existing.add(d.id));
    }

    return existing;
  }

  async function saveRowsToFirestore(rows) {
    // batch上限500、余裕を見て450
    const CHUNK = 450;
    let saved = 0;

    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      const batch = writeBatch(db);

      for (const r of chunk) {
        const storeId = String(r["店ＣＤ"] ?? "").trim();
        if (!storeId) continue;

        const ref = doc(db, "shop", storeId);
        const payload = buildFirestoreDoc(r);
        // merge:true で上書き（存在時）/新規（不存在時）
        batch.set(ref, payload, { merge: true });
        saved++;
      }

      await batch.commit();
    }

    return saved;
  }

  btnLoad.addEventListener("click", async () => {
    if (isProcessing) return;

    const file = fileInput.files?.[0];
    if (!file) {
      setChip(chipValidation, "検証: ファイル未選択", "err");
      setLog("ファイルを選択してください");
      return;
    }

    const name = file.name || "";
    if (!/\.xlsx$/i.test(name)) {
      setChip(chipValidation, "検証: xlsxのみ対応", "err");
      setLog("xlsxファイルを選択してください");
      return;
    }

    isProcessing = true;
    btnLoad.disabled = true;
    setChip(chipFile, `ファイル: ${name}`);
    setLog("読み込み中...");

    try {
      // 1) 読み込み & 正規化
      const rawRows = await readXlsxTo2DArray(file);
      const { headers, rows } = normalizeRows(rawRows);

      renderTable(headers, rows);
      setChip(chipCount, `件数: ${rows.length}`);

      // 2) 検証
      const result = validate(rows, headers);
      if (result.missingCols.length) {
        setChip(chipValidation, `検証: 必須列不足 (${result.missingCols.join(", ")})`, "err");
        setLog(`必須ヘッダー不足: ${result.missingCols.join(", ")}`);
        return;
      }
      if (result.rowErrors.length) {
        setChip(chipValidation, `検証: 入力不備あり (${result.rowErrors.length}件)`, "warn");
        setLog(
          result.rowErrors.slice(0, 20).join("\n") +
            (result.rowErrors.length > 20 ? "\n...省略..." : "")
        );
        return;
      }

      // 3) ファイル内重複チェック
      const { uniqueRows, duplicateIdsInFile } = dedupeRowsByStoreId(rows);
      if (duplicateIdsInFile.length > 0) {
        setLog(
          `ファイル内に店ＣＤ重複が ${duplicateIdsInFile.length} 件ありました（後の行を採用）`
        );
      }

      // 4) Firestore既存チェック（店ＣＤ）
      setLog("既存データをチェック中...");
      const ids = uniqueRows.map((r) => String(r["店ＣＤ"] ?? "").trim());
      const existingIds = await getExistingIdsInFirestore(ids);

      const newRows = [];
      const overwriteRows = [];

      for (const r of uniqueRows) {
        const id = String(r["店ＣＤ"] ?? "").trim();
        if (!id) continue;
        if (existingIds.has(id)) {
          overwriteRows.push(r);
        } else {
          newRows.push(r);
        }
      }

      setChip(chipValidation, "検証: OK", "ok");
      setLog(
        `チェック完了: 新規 ${newRows.length} 件 / 上書き候補 ${overwriteRows.length} 件`
      );

      // 5) 新規保存確認
      let savedNew = 0;
      let savedOverwrite = 0;

      if (newRows.length > 0) {
        const okNew = window.confirm(
          `新規保存しますか？\n新規: ${newRows.length}件\n上書き候補: ${overwriteRows.length}件`
        );
        if (okNew) {
          setLog("新規データの保存を開始します...");
          savedNew = await saveRowsToFirestore(newRows);
        } else {
          setLog("新規保存をスキップしました");
        }
      }

      // 6) 上書き確認（要件）
      if (overwriteRows.length > 0) {
        const okOverwrite = window.confirm(
          `店ＣＤが既に存在するデータが ${overwriteRows.length} 件あります。\n上書き保存を開始しますか？`
        );
        if (okOverwrite) {
          setLog("上書き保存を開始します...");
          savedOverwrite = await saveRowsToFirestore(overwriteRows);
        } else {
          setLog("上書き保存をキャンセルしました");
        }
      }

      // 7) 完了表示
      const totalSaved = savedNew + savedOverwrite;
      setChip(chipValidation, "保存: 完了", "ok");
      setLog(
        `アップロード完了：新規 ${savedNew}件 / 上書き ${savedOverwrite}件 / 合計 ${totalSaved}件`
      );

      window.alert(
        `アップロードが完了しました。\n新規保存: ${savedNew} 件\n上書き保存: ${savedOverwrite} 件\n合計: ${totalSaved} 件`
      );
    } catch (err) {
      console.error(err);
      setChip(chipValidation, "保存: エラー", "err");
      setLog(`処理失敗: ${err?.message || err}`);
      window.alert(`アップロードに失敗しました。\n${err?.message || err}`);
    } finally {
      isProcessing = false;
      btnLoad.disabled = false;
    }
  });

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) {
      setChip(chipFile, `ファイル: ${file.name}`);
      setChip(chipValidation, "検証: 未実行");
      setChip(chipCount, "件数: 0");
      setLog("ファイルを選択しました");
    } else {
      setChip(chipFile, "ファイル未選択");
    }
  });
})();
