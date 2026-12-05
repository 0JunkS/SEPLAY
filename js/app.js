(() => {
  const VALID_SCREENS = new Set(["main", "store", "login", "game"]);
  const DEFAULT_STORE_SLOTS = 6;
  const TRANSITION_MS = 240;
  const BEST_SCORE_KEY = "seplay_best_score_v1";

  const appStage = document.getElementById("app-stage");
  const screenElements = new Map();
  document.querySelectorAll("[data-screen]").forEach((el) => {
    screenElements.set(el.dataset.screen, el);
  });

  const storeGrid = document.getElementById("store-items-grid");
  const bgmAudio = document.getElementById("bgm-audio");

  const gameCanvas = document.getElementById("game-canvas");
  const gameHudScore = document.getElementById("game-hud-score");
  const gameHudBest = document.getElementById("game-hud-best");
  const gameHudCombo = document.getElementById("game-hud-combo");
  const gameHudLives = document.getElementById("game-hud-lives");
  const gameExitBtn = document.getElementById("game-exit-btn");
  const gameSoundBtn = document.getElementById("game-sound-btn");
  const gameSoundLabel = document.getElementById("game-sound-label");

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

  // ==================== HIGH SCORE PERSISTENCE ====================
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

  let bestScore = loadBestScore();

  function formatLives(lives, maxLives) {
    const safeLives = Math.max(0, Math.min(maxLives, lives));
    return "♥".repeat(safeLives) + "♡".repeat(Math.max(0, maxLives - safeLives));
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
          },
        })
      : null;

  function startEndlessGame() {
    if (!gameEngine) return;
    pendingGameStart = true;
    if (gameResultOverlay) gameResultOverlay.hidden = true;
    showScreen("game");
    pendingGameStart = false;
    gameEngine.start(bestScore);
  }

  function exitGameToMain() {
    if (gameEngine) gameEngine.stop();
    if (gameResultOverlay) gameResultOverlay.hidden = true;
    showScreen("main");
  }

  // ==================== NAVIGATION ROUTER ====================
  function showScreen(target, { updateHash = true } = {}) {
    const requested = VALID_SCREENS.has(target) ? target : "main";
    const nextName =
      requested === "game" && !pendingGameStart && !(gameEngine && gameEngine.running)
        ? "main"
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
      exitGameToMain();
      return;
    }
    showScreen("main");
  }

  // ==================== EVENT LISTENERS ====================
  document.querySelectorAll(".hotspot[data-target]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.target;
      if (target === "play" || target === "game") {
        startEndlessGame();
        return;
      }
      showScreen(target);
    });
  });

  document.querySelectorAll('[data-action="back"]').forEach((btn) => {
    btn.addEventListener("click", goBack);
  });

  if (gameExitBtn) {
    gameExitBtn.addEventListener("click", exitGameToMain);
  }

  if (gameRetryBtn) {
    gameRetryBtn.addEventListener("click", startEndlessGame);
  }

  if (gameHomeBtn) {
    gameHomeBtn.addEventListener("click", exitGameToMain);
  }

  if (gameSoundBtn) {
    gameSoundBtn.addEventListener("click", () => {
      soundEnabled = !soundEnabled;
      if (gameEngine) gameEngine.sound.setEnabled(soundEnabled);
      gameSoundBtn.setAttribute("aria-pressed", soundEnabled ? "false" : "true");
      if (gameSoundLabel) {
        gameSoundLabel.textContent = soundEnabled ? "SOUND ON" : "SOUND OFF";
      }
    });
  }

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && currentScreen !== "main") {
      goBack();
    }
  });

  window.addEventListener("popstate", () => {
    const hashTarget = window.location.hash.replace(/^#/, "");
    const safeTarget = hashTarget === "game" || hashTarget === "play" ? "main" : hashTarget;
    showScreen(VALID_SCREENS.has(safeTarget) ? safeTarget : "main", {
      updateHash: false,
    });
  });

  // ==================== INIT (Always start at initial main screen) ====================
  renderEmptySlots(DEFAULT_STORE_SLOTS);
  history.replaceState({ screen: "main" }, "", "#main");

  // Public integration API
  window.SEPlay = {
    navigate: (screenName) => {
      if (screenName === "play" || screenName === "game") {
        startEndlessGame();
        return;
      }
      showScreen(screenName);
    },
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
    game: {
      start: startEndlessGame,
      exitToMain: exitGameToMain,
      setBackgroundImage: (url) => {
        const gameScreen = screenElements.get("game");
        if (gameScreen) {
          gameScreen.style.setProperty("--game-bg-image", url ? `url("${url}")` : "none");
        }
        if (gameEngine) gameEngine.setBackgroundImage(url);
      },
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
