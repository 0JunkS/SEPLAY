import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAnalytics, isSupported as isAnalyticsSupported } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-analytics.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyCw_LcgwGg9_n9eY2WDbGoKZffuiW5yCHs",
  authDomain: "seplay-b7387.firebaseapp.com",
  projectId: "seplay-b7387",
  storageBucket: "seplay-b7387.firebasestorage.app",
  messagingSenderId: "530905175095",
  appId: "1:530905175095:web:80764adb9fbef2b8c75bb2",
  measurementId: "G-SDS7YQF4XH",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

isAnalyticsSupported()
  .then((supported) => {
    if (supported) getAnalytics(app);
  })
  .catch(() => {});

const signedOutView = document.getElementById("login-signed-out");
const signedInView = document.getElementById("login-signed-in");
const signInBtn = document.getElementById("google-signin-btn");
const signOutBtn = document.getElementById("google-signout-btn");
const doneBtn = document.getElementById("login-done-btn");
const avatarEl = document.getElementById("login-user-avatar");
const nameEl = document.getElementById("login-user-name");
const emailEl = document.getElementById("login-user-email");
const statusMsgEl = document.getElementById("login-status-msg");

const REDIRECT_PENDING_KEY = "seplay_auth_redirect_pending";

function setStatusMessage(message = "") {
  if (!statusMsgEl) return;
  if (!message) {
    statusMsgEl.textContent = "";
    statusMsgEl.hidden = true;
    return;
  }
  statusMsgEl.textContent = message;
  statusMsgEl.hidden = false;
}

function mapAuthError(err) {
  const code = err && err.code ? err.code : "";
  if (code === "auth/popup-closed-by-user") {
    return "로그인 창이 닫혔습니다. 다시 시도해 주세요.";
  }
  if (code === "auth/cancelled-popup-request") {
    return "";
  }
  if (code === "auth/unauthorized-domain") {
    const host = window.location.hostname || "현재 도메인";
    return `Firebase 콘솔(Authentication → Settings → 승인된 도메인)에 "${host}"을(를) 추가해 주세요.`;
  }
  if (code === "auth/operation-not-allowed") {
    return "Firebase 콘솔(Authentication → Sign-in method)에서 Google 로그인을 활성화해 주세요.";
  }
  if (code === "auth/network-request-failed") {
    return "네트워크 연결을 확인한 뒤 다시 시도해 주세요.";
  }
  return `로그인 중 오류가 발생했습니다. (${code || "unknown"})`;
}

function renderAuthState(user) {
  if (signedOutView) signedOutView.hidden = Boolean(user);
  if (signedInView) signedInView.hidden = !user;

  if (user) {
    if (nameEl) nameEl.textContent = user.displayName || "Google 사용자";
    if (emailEl) emailEl.textContent = user.email || "";
    if (avatarEl) {
      if (user.photoURL) {
        avatarEl.src = user.photoURL;
        avatarEl.hidden = false;
      } else {
        avatarEl.removeAttribute("src");
        avatarEl.hidden = true;
      }
    }
  }

  if (window.SEPlay && window.SEPlay.auth && typeof window.SEPlay.auth.setUser === "function") {
    window.SEPlay.auth.setUser(
      user
        ? {
            uid: user.uid,
            displayName: user.displayName || "",
            email: user.email || "",
            photoURL: user.photoURL || "",
          }
        : null
    );
  }
}

if (signInBtn) {
  signInBtn.dataset.authReady = "1";
  signInBtn.addEventListener("click", async () => {
    setStatusMessage("");
    signInBtn.disabled = true;
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      if (err && err.code === "auth/popup-blocked") {
        try {
          try {
            window.sessionStorage.setItem(REDIRECT_PENDING_KEY, "1");
          } catch (_storageErr) {}
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          try {
            window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
          } catch (_storageErr) {}
          setStatusMessage(mapAuthError(redirectErr));
        }
      } else {
        const msg = mapAuthError(err);
        if (msg) setStatusMessage(msg);
      }
    } finally {
      signInBtn.disabled = false;
    }
  });
}

if (signOutBtn) {
  signOutBtn.addEventListener("click", async () => {
    setStatusMessage("");
    try {
      await signOut(auth);
    } catch (err) {
      setStatusMessage(mapAuthError(err));
    }
  });
}

if (doneBtn) {
  doneBtn.addEventListener("click", () => {
    if (window.SEPlay && typeof window.SEPlay.goBack === "function") {
      window.SEPlay.goBack();
    }
  });
}

getRedirectResult(auth)
  .then((result) => {
    let wasRedirectPending = false;
    try {
      wasRedirectPending = window.sessionStorage.getItem(REDIRECT_PENDING_KEY) === "1";
      if (wasRedirectPending) window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
    } catch (_storageErr) {}

    if ((result && result.user) || wasRedirectPending) {
      if (window.SEPlay && typeof window.SEPlay.navigate === "function") {
        window.SEPlay.navigate("login");
      }
    }
  })
  .catch((err) => {
    try {
      window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
    } catch (_storageErr) {}
    if (window.SEPlay && typeof window.SEPlay.navigate === "function") {
      window.SEPlay.navigate("login");
    }
    const msg = mapAuthError(err);
    if (msg) setStatusMessage(msg);
  });

onAuthStateChanged(auth, (user) => {
  renderAuthState(user);
});
