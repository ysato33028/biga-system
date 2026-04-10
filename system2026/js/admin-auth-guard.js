"use strict";

import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.4/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.4/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyB6W5BFWF2F4N9PAMAPFQCZgeHzs0mQZgs",
  authDomain: "biga-1151f.firebaseapp.com",
  projectId: "biga-1151f",
  storageBucket: "biga-1151f.firebasestorage.app",
  messagingSenderId: "143231196199",
  appId: "1:143231196199:web:e77ea690698a5e2c1f4202"
};

const ALLOWED_EMAIL = "admin@aeonpeople.biz";
const LOGIN_PAGE = "./login.html";

// 認証確認が終わるまで画面を隠す
document.documentElement.style.visibility = "hidden";

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function goLogin() {
  window.location.replace(LOGIN_PAGE);
}

window.requireAdminAccess = new Promise((resolve, reject) => {
  onAuthStateChanged(
    auth,
    async (user) => {
      if (!user) {
        alert("このページは admin@aeonpeople.biz のみ閲覧できます。");
        reject(new Error("not_logged_in"));
        goLogin();
        return;
      }

      const email = normalizeEmail(user.email);

      if (email !== ALLOWED_EMAIL) {
        try {
          await signOut(auth);
        } catch (e) {
          console.error("signOut error:", e);
        }
      }

      // 許可
      document.documentElement.style.visibility = "";
      document.body?.setAttribute("data-admin-auth", "ok");
      resolve(user);
    },
    (error) => {
      console.error("auth check error:", error);
      alert("認証確認に失敗しました。再度ログインしてください。");
      reject(error);
      goLogin();
    }
  );
});

// 他ファイルから使えるようにしておく
window.__firebaseApp = app;
window.__firebaseAuth = auth;