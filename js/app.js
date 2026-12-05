(() => {
  const VALID_SCREENS = new Set(["main", "store", "play", "login", "game"]);
  const DEFAULT_STORE_SLOTS = 6;
  const TRANSITION_MS = 240;
  const BEST_SCORE_KEY = "seplay_best_score_v1";
  const PLAYER_ID_KEY = "seplay_player_id_v1";
  const DEFAULT_RENDER_URL = "https://seplay.onrender.com";

  function resolveApiBase() {
    if (typeof window.SEPLAY_API_BASE === "string" && window.SEPLAY_API_BASE.trim()) {
      return window.SEPLAY_API_BASE.trim().replace(/\/+$/, "");
    }
    const metaEl =
      typeof document.querySelector === "function"
        ? document.querySelector('meta[name="seplay-api-base"]')
        : null;
    const metaVal = metaEl && typeof metaEl.getAttribute === "function"
      ? (metaEl.getAttribute("content") || "").trim()
      : "";
    if (metaVal) {
      return metaVal.replace(/\/+$/, "");
    }
    return window.location.protocol === "http:" || window.location.protocol === "https:"
      ? window.location.origin
      : DEFAULT_RENDER_URL;
  }

  const RENDER_API_BASE = resolveApiBase();

  const appStage = document.getElementById("app-stage");
  const screenElements = new Map();
  document.querySelectorAll("[data-screen]").forEach((el) => {
    screenElements.set(el.dataset.screen, el);
  });

  const storeGrid = document.getElementById("store-items-grid");
  const bgmAudio = document.getElementById("bgm-audio");

  const playPercentileText = document.getElementById("play-percentile-text");
  const playPercentileSub = document.getElementById("play-percentile-sub");
  const playStartBtn = document.getElementById("play-start-btn");

  const gameCanvas = document.getElementById("game-canvas");
  const gameHudScore = document.getElementById("game-hud-score");
  const gameHudBest = document.getElementById("game-hud-best");
  const gameHudCombo = document.getElementById("game-hud-combo");
  const gameHudLives = document.getElementById("game-hud-lives");
  const gameExitBtn = document.getElementById("game-exit-btn");

  const soundToggleButtons = Array.from(document.querySelectorAll("[data-sound-toggle]"));

  const gameResultOverlay = document.getElementById("game-result-overlay");
  const gameResultNewBest = document.getElementById("game-result-newbest");
  const gameResultScore = document.getElementById("game-result-score");
  const gameResultBest = document.getElementById("game-result-best");
  const gameResultMeta = document.getElementById("game-result-meta");
  const gameRetryBtn = document.getElementById("game-retry-btn");
  const gameHomeBtn = document.getElementById("game-home-btn");

  const listeners = new Set();
  const hideTimers = new Map();
  let currentScreen = "main";
  let pendingGameStart = false;
  let soundEnabled = true;

  // ==================== PLAYER ID & HIGH SCORE PERSISTENCE ====================
  function getOrCreatePlayerId() {
    try {
      let existing = window.localStorage.getItem(PLAYER_ID_KEY);
      if (existing) return existing;
      const rand = Math.random().toString(36).slice(2, 10);
      existing = `seplay_${Date.now().toString(36)}_${rand}`;
      window.localStorage.setItem(PLAYER_ID_KEY, existing);
      return existing;
    } catch (_err) {
      return `seplay_guest_${Math.random().toString(36).slice(2, 8)}`;
    }
  }

  function loadBestScore() {
    try {
      const raw = window.localStorage.getItem(BEST_SCORE_KEY);
      const val = Number(raw);
      return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
    } catch (_err) {
      return 0;
    }
  }

  function saveBestScore(value) {
    try {
      window.localStorage.setItem(BEST_SCORE_KEY, String(Math.max(0, Math.floor(value))));
    } catch (_err) {
      // Ignore storage errors
    }
  }

  const guestPlayerId = getOrCreatePlayerId();
  let authUser = null;
  let playerId = guestPlayerId;
  let bestScore = loadBestScore();

  function setAuthUser(user) {
    authUser = user && user.uid ? user : null;
    playerId = authUser ? `google_${authUser.uid}` : guestPlayerId;

    if (authUser && bestScore > 0) {
      submitScoreToRender(bestScore, 0);
    } else if (currentScreen === "play") {
      refreshPlayRank();
    }
  }

  function formatLives(lives, maxLives) {
    const safeLives = Math.max(0, Math.min(maxLives, lives));
    return "♥".repeat(safeLives) + "♡".repeat(Math.max(0, maxLives - safeLives));
  }

  function formatPercentileValue(percentile) {
    if (!Number.isFinite(percentile)) return "--";
    if (percentile >= 10 || Number.isInteger(percentile)) {
      return String(Math.round(percentile));
    }
    return percentile.toFixed(1).replace(/\.0$/, "");
  }

  // ==================== GLOBAL BGM & SOUND TOGGLE ====================
  function updateSoundButtons() {
    soundToggleButtons.forEach((btn) => {
      btn.setAttribute("aria-pressed", soundEnabled ? "false" : "true");
      const labelEl = btn.querySelector(".sound-toggle-label");
      if (labelEl) {
        const isGameBtn = btn.id === "game-sound-btn";
        labelEl.textContent = isGameBtn
          ? soundEnabled
            ? "SOUND ON"
            : "SOUND OFF"
          : soundEnabled
          ? "BGM ON"
          : "BGM OFF";
      }
    });
  }

  function ensureBgmPlaying() {
    if (!bgmAudio) return;
    bgmAudio.loop = true;
    bgmAudio.volume = 0.72;
    bgmAudio.muted = !soundEnabled;
    if (!bgmAudio.paused) return;
    try {
      const playPromise = bgmAudio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {});
      }
    } catch (_err) {
      // Browser autoplay restriction until first interaction
    }
  }

  function toggleSound() {
    soundEnabled = !soundEnabled;
    if (bgmAudio) {
      bgmAudio.muted = !soundEnabled;
      if (soundEnabled) ensureBgmPlaying();
    }
    if (gameEngine) {
      gameEngine.sound.setEnabled(soundEnabled);
    }
    updateSoundButtons();
  }

  function unlockBgmOnFirstGesture() {
    const handler = () => {
      ensureBgmPlaying();
      if (bgmAudio && !bgmAudio.paused) {
        window.removeEventListener("pointerdown", handler);
        window.removeEventListener("keydown", handler);
      }
    };
    window.addEventListener("pointerdown", handler, { passive: true });
    window.addEventListener("keydown", handler, { passive: true });
  }

  // ==================== RENDER SERVER API CLIENT ====================
  async function fetchJsonSafely(url, options = {}) {
    if (typeof window.fetch !== "function") return null;
    const res = await window.fetch(url, options);
    const contentType = res.headers && res.headers.get ? res.headers.get("content-type") || "" : "";
    if (!res.ok || !contentType.includes("application/json")) {
      return null;
    }
    return res.json();
  }

  function renderRankDisplay(stats) {
    if (!playPercentileText || !playPercentileSub) return;

    if (!stats) {
      playPercentileText.textContent = "상위 --%";
      playPercentileSub.textContent =
        bestScore > 0
          ? `최고 ${bestScore.toLocaleString()}점 · Render 서버 연결 대기`
          : "기록 없음 · 첫 게임을 시작해 보세요";
      return;
    }

    const displayBest = Math.max(bestScore, Number(stats.bestScore) || 0);
    if (displayBest > bestScore) {
      bestScore = displayBest;
      saveBestScore(bestScore);
    }

    if (stats.hasScore && stats.percentile !== null) {
      playPercentileText.textContent = `상위 ${formatPercentileValue(stats.percentile)}%`;
      playPercentileSub.textContent = `최고 ${displayBest.toLocaleString()}점 · ${stats.rank}/${stats.totalPlayers}위`;
    } else {
      playPercentileText.textContent = "상위 --%";
      playPercentileSub.textContent =
        stats.totalPlayers > 0
          ? `기록 없음 · 전체 ${stats.totalPlayers}명 참여 중`
          : "기록 없음 · 첫 기록을 남겨보세요";
    }
  }

  async function refreshPlayRank() {
    if (playPercentileSub) {
      playPercentileSub.textContent = "Render 순위 불러오는 중...";
    }
    try {
      const qs = `playerId=${encodeURIComponent(playerId)}&score=${encodeURIComponent(bestScore)}`;
      const stats = await fetchJsonSafely(`${RENDER_API_BASE}/api/percentile?${qs}`, {
        cache: "no-store",
      });
      renderRankDisplay(stats);
    } catch (_err) {
      renderRankDisplay(null);
    }
  }

  async function submitScoreToRender(score, maxCombo = 0) {
    if (!Number.isFinite(score) || score <= 0) return null;
    try {
      const stats = await fetchJsonSafely(`${RENDER_API_BASE}/api/scores`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId,
          displayName: authUser && authUser.displayName ? authUser.displayName : "",
          score: Math.floor(score),
          maxCombo: Math.floor(maxCombo || 0),
        }),
      });
      if (stats) {
        renderRankDisplay(stats);
      }
      return stats;
    } catch (_err) {
      return null;
    }
  }

  // ==================== STORE EMPTY SLOTS ====================
  function createEmptyItemSlot(index) {
    const slot = document.createElement("div");
    slot.className = "store-item-slot";
    slot.dataset.slotIndex = String(index);
    slot.setAttribute("aria-label", `상점 아이템 슬롯 ${index + 1}`);

    const thumb = document.createElement("div");
    thumb.className = "store-item-slot__thumb";
    thumb.dataset.slotPart = "media";

    const meta = document.createElement("div");
    meta.className = "store-item-slot__meta";

    const line = document.createElement("div");
    line.className = "store-item-slot__line";
    line.dataset.slotPart = "label";

    const action = document.createElement("div");
    action.className = "store-item-slot__action";
    action.dataset.slotPart = "action";

    meta.append(line, action);
    slot.append(thumb, meta);
    return slot;
  }

  function renderEmptySlots(count = DEFAULT_STORE_SLOTS) {
    if (!storeGrid) return;
    const safeCount = Math.max(0, Number(count) || 0);
    storeGrid.innerHTML = "";
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < safeCount; i += 1) {
      fragment.appendChild(createEmptyItemSlot(i));
    }
    storeGrid.appendChild(fragment);
  }

  // ==================== ENDLESS GAME INTEGRATION ====================
  const GameEngineCtor =
    window.SEPlayGameEngine && window.SEPlayGameEngine.EndlessRhythmGame;

  const gameEngine =
    GameEngineCtor && gameCanvas
      ? new GameEngineCtor({
          canvas: gameCanvas,
          bgmAudio,
          onHudUpdate: ({ score, bestScore: nextBest, combo, lives, maxLives }) => {
            if (gameHudScore) gameHudScore.textContent = score.toLocaleString();
            if (gameHudBest) gameHudBest.textContent = nextBest.toLocaleString();
            if (gameHudCombo) gameHudCombo.textContent = `${combo} COMBO`;
            if (gameHudLives) gameHudLives.textContent = formatLives(lives, maxLives);
          },
          onBestScore: (nextBest) => {
            bestScore = nextBest;
            saveBestScore(bestScore);
          },
          onGameOver: ({ score, bestScore: finalBest, isNewBest, maxCombo, hits }) => {
            if (finalBest > bestScore) {
              bestScore = finalBest;
              saveBestScore(bestScore);
            }
            if (gameResultNewBest) gameResultNewBest.hidden = !isNewBest;
            if (gameResultScore) gameResultScore.textContent = score.toLocaleString();
            if (gameResultBest) gameResultBest.textContent = bestScore.toLocaleString();
            if (gameResultMeta) {
              gameResultMeta.textContent = `적중 ${hits}개 · 최대 ${maxCombo} 연속타`;
            }
            if (gameResultOverlay) gameResultOverlay.hidden = false;

            submitScoreToRender(Math.max(score, bestScore), maxCombo);
          },
        })
      : null;

  function startEndlessGame() {
    if (!gameEngine) return;
    ensureBgmPlaying();
    pendingGameStart = true;
    if (gameResultOverlay) gameResultOverlay.hidden = true;
    showScreen("game");
    pendingGameStart = false;
    gameEngine.start(bestScore);
  }

  function exitGameToPlay() {
    if (gameEngine) gameEngine.stop();
    if (gameResultOverlay) gameResultOverlay.hidden = true;
    showScreen("play");
    refreshPlayRank();
  }

  // ==================== NAVIGATION ROUTER ====================
  function showScreen(target, { updateHash = true } = {}) {
    const requested = VALID_SCREENS.has(target) ? target : "main";
    const nextName =
      requested === "game" && !pendingGameStart && !(gameEngine && gameEngine.running)
        ? "play"
        : requested;

    if (nextName === currentScreen) {
      if (updateHash && window.location.hash !== `#${nextName}`) {
        history.replaceState({ screen: nextName }, "", `#${nextName}`);
      }
      return;
    }

    if (currentScreen === "game" && nextName !== "game" && gameEngine) {
      gameEngine.stop();
      if (gameResultOverlay) gameResultOverlay.hidden = true;
    }

    const prevEl = screenElements.get(currentScreen);
    const nextEl = screenElements.get(nextName);
    if (!nextEl) return;

    if (appStage) {
      appStage.classList.toggle("app-stage--fullscreen", nextName === "game");
    }

    if (prevEl) {
      prevEl.classList.remove("screen--active");
      const timerId = window.setTimeout(() => {
        if (currentScreen !== prevEl.dataset.screen) {
          prevEl.hidden = true;
        }
        hideTimers.delete(prevEl.dataset.screen);
      }, TRANSITION_MS);
      hideTimers.set(prevEl.dataset.screen, timerId);
    }

    if (hideTimers.has(nextName)) {
      window.clearTimeout(hideTimers.get(nextName));
      hideTimers.delete(nextName);
    }

    nextEl.hidden = false;
    requestAnimationFrame(() => {
      nextEl.classList.add("screen--active");
    });

    const previousScreen = currentScreen;
    currentScreen = nextName;

    if (nextName === "play") {
      refreshPlayRank();
    }

    if (updateHash) {
      const nextHash = `#${nextName}`;
      if (window.location.hash !== nextHash) {
        history.pushState({ screen: nextName }, "", nextHash);
      }
    }

    listeners.forEach((cb) => {
      try {
        cb({ from: previousScreen, to: nextName });
      } catch (err) {
        console.error("Screen change listener error:", err);
      }
    });
  }

  function goBack() {
    if (currentScreen === "main") return;
    if (currentScreen === "game") {
      exitGameToPlay();
      return;
    }
    showScreen("main");
  }

  // ==================== EVENT LISTENERS ====================
  document.querySelectorAll(".hotspot[data-target]").forEach((btn) => {
    btn.addEventListener("click", () => {
      ensureBgmPlaying();
      showScreen(btn.dataset.target);
    });
  });

  document.querySelectorAll('[data-action="back"]').forEach((btn) => {
    btn.addEventListener("click", goBack);
  });

  if (playStartBtn) {
    playStartBtn.addEventListener("click", startEndlessGame);
  }

  if (gameExitBtn) {
    gameExitBtn.addEventListener("click", exitGameToPlay);
  }

  if (gameRetryBtn) {
    gameRetryBtn.addEventListener("click", startEndlessGame);
  }

  if (gameHomeBtn) {
    gameHomeBtn.addEventListener("click", exitGameToPlay);
  }

  soundToggleButtons.forEach((btn) => {
    btn.addEventListener("click", toggleSound);
  });

  const googleSignInFallbackBtn = document.getElementById("google-signin-btn");
  if (googleSignInFallbackBtn) {
    googleSignInFallbackBtn.addEventListener("click", () => {
      if (googleSignInFallbackBtn.dataset.authReady === "1") return;
      const statusEl = document.getElementById("login-status-msg");
      if (!statusEl) return;
      statusEl.textContent =
        window.location.protocol === "file:"
          ? "파일(file://)로 직접 열면 Google 로그인이 차단됩니다. npm start 후 http://localhost:3000 또는 Render 주소로 접속해 주세요."
          : "Firebase 로그인 모듈을 불러오는 중이거나 차단되었습니다. 새로고침 후 다시 시도해 주세요.";
      statusEl.hidden = false;
    });
  }

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && currentScreen !== "main") {
      goBack();
    }
  });

  window.addEventListener("popstate", () => {
    const hashTarget = window.location.hash.replace(/^#/, "");
    const safeTarget = hashTarget === "game" ? "play" : hashTarget;
    showScreen(VALID_SCREENS.has(safeTarget) ? safeTarget : "main", {
      updateHash: false,
    });
  });

  // ==================== INIT (Always start at initial main screen + BGM) ====================
  renderEmptySlots(DEFAULT_STORE_SLOTS);
  updateSoundButtons();
  ensureBgmPlaying();
  unlockBgmOnFirstGesture();
  history.replaceState({ screen: "main" }, "", "#main");

  // Sync any existing local best score to Render on startup if > 0
  if (bestScore > 0) {
    submitScoreToRender(bestScore, 0);
  }

  // Public integration API
  window.SEPlay = {
    navigate: (screenName) => showScreen(screenName),
    goBack,
    getCurrentScreen: () => currentScreen,
    onScreenChange: (callback) => {
      if (typeof callback !== "function") return () => {};
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    store: {
      renderEmptySlots,
      getGridElement: () => storeGrid,
    },
    rank: {
      refresh: refreshPlayRank,
      submitScore: submitScoreToRender,
      getPlayerId: () => playerId,
      getApiBase: () => RENDER_API_BASE,
    },
    auth: {
      setUser: setAuthUser,
      getUser: () => (authUser ? { ...authUser } : null),
    },
    game: {
      start: startEndlessGame,
      exitToPlay: exitGameToPlay,
      setBackgroundImage: (url) => {
        const gameScreen = screenElements.get("game");
        if (gameScreen) {
          gameScreen.style.setProperty("--game-bg-image", url ? `url("${url}")` : "none");
        }
        if (gameEngine) gameEngine.setBackgroundImage(url);
      },
      setJudgmentImages: (imageMap) => {
        if (gameEngine) gameEngine.setJudgmentImages(imageMap);
      },
      triggerJudgment: (type, x, y) => {
        if (gameEngine) gameEngine.triggerJudgment(type, x, y);
      },
      removeAllNotes: () => (gameEngine ? gameEngine.removeActiveNotes() : 0),
      getBestScore: () => bestScore,
      resetBestScore: () => {
        bestScore = 0;
        saveBestScore(0);
        if (gameHudBest) gameHudBest.textContent = "0";
      },
    },
    mounts: {
      login: document.getElementById("login-mount-root"),
    },
  };
})();
