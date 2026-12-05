(() => {
  const VALID_SCREENS = new Set(["main", "store", "play", "mode", "multi", "settings", "login", "game"]);
  const DEFAULT_STORE_SLOTS = 6;
  const TRANSITION_MS = 240;
  const BEST_SCORE_KEY = "seplay_best_score_v1";
  const PLAYER_ID_KEY = "seplay_player_id_v1";
  const KEYBINDS_KEY = "seplay_keybinds_v1";
  const DEFAULT_RENDER_URL = "https://seplay.onrender.com";
  const MULTI_MAX_LIVES = 3;
  const MULTI_MAX_DURATION_MS = 5 * 60 * 1000;
  const DEFAULT_LANE_KEYS =
    (window.SEPlayGameEngine && window.SEPlayGameEngine.DEFAULT_LANE_KEYS) || [
      "KeyD",
      "KeyF",
      "KeyJ",
      "KeyK",
    ];
  const formatKeyLabel =
    (window.SEPlayGameEngine && window.SEPlayGameEngine.formatKeyLabel) ||
    ((code) => (code || "?").replace(/^Key/, ""));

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
  const gameHudBestWrap = document.getElementById("game-hud-best-wrap");
  const gameHudBestDiv = document.getElementById("game-hud-best-div");
  const gameHudTimer = document.getElementById("game-hud-timer");
  const gameHudTimerWrap = document.getElementById("game-hud-timer-wrap");
  const gameHudTimerDiv = document.getElementById("game-hud-timer-div");
  const gameHudCombo = document.getElementById("game-hud-combo");
  const gameHudLives = document.getElementById("game-hud-lives");
  const gameExitBtn = document.getElementById("game-exit-btn");

  const modeSingleBtn = document.getElementById("mode-single-btn");
  const modeMultiBtn = document.getElementById("mode-multi-btn");

  const multiCancelBtn = document.getElementById("multi-cancel-btn");
  const multiAbortBtn = document.getElementById("multi-abort-btn");
  const multiSpinner = document.getElementById("multi-spinner");
  const multiStatusTitle = document.getElementById("multi-status-title");
  const multiStatusDesc = document.getElementById("multi-status-desc");
  const multiMatchVs = document.getElementById("multi-match-vs");
  const multiVsSelf = document.getElementById("multi-vs-self");
  const multiVsOpp = document.getElementById("multi-vs-opp");

  const multiLeaderboard = document.getElementById("multi-leaderboard");
  const multiCardSelf = document.getElementById("multi-card-self");
  const multiCardOpp = document.getElementById("multi-card-opp");
  const multiSelfPlace = document.getElementById("multi-self-place");
  const multiSelfName = document.getElementById("multi-self-name");
  const multiSelfScore = document.getElementById("multi-self-score");
  const multiSelfLives = document.getElementById("multi-self-lives");
  const multiOppPlace = document.getElementById("multi-opp-place");
  const multiOppName = document.getElementById("multi-opp-name");
  const multiOppScore = document.getElementById("multi-opp-score");
  const multiOppLives = document.getElementById("multi-opp-lives");

  const keybindSlots = Array.from(document.querySelectorAll(".keybind-slot[data-lane-bind]"));
  const keybindHint = document.getElementById("settings-keybind-hint");
  const resetKeysBtn = document.getElementById("settings-reset-keys-btn");

  const soundToggleButtons = Array.from(document.querySelectorAll("[data-sound-toggle]"));

  const gameResultOverlay = document.getElementById("game-result-overlay");
  const gameResultNewBest = document.getElementById("game-result-newbest");
  const gameResultTitle = document.getElementById("game-result-title");
  const gameResultBox1Label = document.getElementById("game-result-box1-label");
  const gameResultBox2Label = document.getElementById("game-result-box2-label");
  const gameResultScore = document.getElementById("game-result-score");
  const gameResultBest = document.getElementById("game-result-best");
  const gameResultMeta = document.getElementById("game-result-meta");
  const gameRetryBtn = document.getElementById("game-retry-btn");
  const gameHomeBtn = document.getElementById("game-home-btn");

  const listeners = new Set();
  const hideTimers = new Map();
  let currentScreen = "main";
  let settingsReturnScreen = "main";
  let pendingGameStart = false;
  let soundEnabled = true;
  let listeningLane = -1;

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

  // ==================== CUSTOM KEY BINDINGS ====================
  function loadKeyBindings() {
    try {
      const raw = window.localStorage.getItem(KEYBINDS_KEY);
      if (!raw) return [...DEFAULT_LANE_KEYS];
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length === 4) {
        return parsed.map((k, idx) =>
          typeof k === "string" && k.trim() ? k.trim() : DEFAULT_LANE_KEYS[idx]
        );
      }
    } catch (_err) {}
    return [...DEFAULT_LANE_KEYS];
  }

  function saveKeyBindings(keys) {
    try {
      window.localStorage.setItem(KEYBINDS_KEY, JSON.stringify(keys));
    } catch (_err) {}
  }

  let customKeyBindings = loadKeyBindings();

  function renderKeyBindings() {
    keybindSlots.forEach((slot) => {
      const lane = Number(slot.dataset.laneBind);
      const isListening = lane === listeningLane;
      slot.classList.toggle("keybind-slot--listening", isListening);
      const labelEl = slot.querySelector("[data-lane-label]");
      if (labelEl) {
        labelEl.textContent = isListening ? "키 입력..." : formatKeyLabel(customKeyBindings[lane]);
      }
    });
  }

  function setListeningLane(laneIndex) {
    listeningLane = laneIndex;
    renderKeyBindings();
    if (keybindHint) {
      keybindHint.textContent =
        laneIndex >= 0
          ? `${laneIndex + 1}번 레인에 지정할 키를 눌러주세요. (Esc 취소)`
          : "";
    }
  }

  function applyKeyBinding(laneIndex, code) {
    if (laneIndex < 0 || laneIndex > 3 || !code) return;
    const prevCode = customKeyBindings[laneIndex];
    const conflictIdx = customKeyBindings.findIndex((k, idx) => idx !== laneIndex && k === code);
    if (conflictIdx !== -1) {
      customKeyBindings[conflictIdx] = prevCode;
    }
    customKeyBindings[laneIndex] = code;
    saveKeyBindings(customKeyBindings);
    if (gameEngine) {
      gameEngine.setKeyBindings(customKeyBindings);
    }
    listeningLane = -1;
    renderKeyBindings();
    if (keybindHint) {
      keybindHint.textContent = `${laneIndex + 1}번 레인 키가 "${formatKeyLabel(code)}"로 저장되었습니다.`;
    }
  }

  function formatTimerMs(ms) {
    const safeSec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
    const min = Math.floor(safeSec / 60);
    const sec = safeSec % 60;
    return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  }

  // ==================== ENDLESS GAME & 1v1 MULTIPLAYER ====================
  const GameEngineCtor =
    window.SEPlayGameEngine && window.SEPlayGameEngine.EndlessRhythmGame;

  let activeMode = "single"; // single | multi
  let multiState = {
    matchId: "",
    status: "idle", // idle | waiting | countdown | playing | finished
    eventSource: null,
    pollTimer: 0,
    countdownTimer: 0,
    lastSyncSentAt: 0,
    lastSyncedLives: MULTI_MAX_LIVES,
    lastSelfSlot: 0,
    match: null,
  };

  function getSelfDisplayName() {
    return authUser && authUser.displayName ? authUser.displayName : "나";
  }

  function configureHudForMode(mode) {
    const isMulti = mode === "multi";
    if (gameHudBestWrap) gameHudBestWrap.hidden = isMulti;
    if (gameHudBestDiv) gameHudBestDiv.hidden = isMulti;
    if (gameHudTimerWrap) gameHudTimerWrap.hidden = !isMulti;
    if (gameHudTimerDiv) gameHudTimerDiv.hidden = !isMulti;
    if (multiLeaderboard) multiLeaderboard.hidden = !isMulti;
    if (isMulti && gameHudTimer) gameHudTimer.textContent = "05:00";
  }

  function renderMultiLeaderboard(match) {
    if (!match || !match.players || !multiLeaderboard) return;
    const selfData = match.players[playerId] || {
      playerId,
      displayName: getSelfDisplayName(),
      lives: MULTI_MAX_LIVES,
      score: 0,
    };
    const oppId = Object.keys(match.players).find((id) => id !== playerId);
    const oppData = (oppId && match.players[oppId]) || {
      playerId: "opponent",
      displayName: "상대",
      lives: MULTI_MAX_LIVES,
      score: 0,
    };

    const selfFirst =
      selfData.lives !== oppData.lives
        ? selfData.lives > oppData.lives
        : selfData.score >= oppData.score;

    const selfSlot = selfFirst ? 0 : 1;
    const oppSlot = selfFirst ? 1 : 0;
    const rankChanged = multiState.lastSelfSlot !== selfSlot;
    multiState.lastSelfSlot = selfSlot;

    if (multiCardSelf) {
      multiCardSelf.dataset.slot = String(selfSlot);
      multiCardSelf.classList.toggle("rank-card--self-first", selfFirst);
      multiCardSelf.classList.toggle("rank-card--self-second", !selfFirst);
      if (rankChanged) {
        multiCardSelf.classList.remove("rank-card--swap-up", "rank-card--swap-down");
        void multiCardSelf.offsetWidth;
        multiCardSelf.classList.add(selfFirst ? "rank-card--swap-up" : "rank-card--swap-down");
      }
    }
    if (multiCardOpp) {
      multiCardOpp.dataset.slot = String(oppSlot);
      if (rankChanged) {
        multiCardOpp.classList.remove("rank-card--swap-up", "rank-card--swap-down");
        void multiCardOpp.offsetWidth;
        multiCardOpp.classList.add(selfFirst ? "rank-card--swap-down" : "rank-card--swap-up");
      }
    }

    if (multiSelfPlace) multiSelfPlace.textContent = selfFirst ? "1st" : "2nd";
    if (multiOppPlace) multiOppPlace.textContent = selfFirst ? "2nd" : "1st";
    if (multiSelfName) multiSelfName.textContent = selfData.displayName || "나";
    if (multiOppName) multiOppName.textContent = oppData.displayName || "상대";
    if (multiSelfScore) multiSelfScore.textContent = (selfData.score || 0).toLocaleString();
    if (multiOppScore) multiOppScore.textContent = (oppData.score || 0).toLocaleString();
    if (multiSelfLives) {
      multiSelfLives.textContent = `${formatLives(selfData.lives, MULTI_MAX_LIVES)} ${selfData.lives}`;
    }
    if (multiOppLives) {
      multiOppLives.textContent = `${formatLives(oppData.lives, MULTI_MAX_LIVES)} ${oppData.lives}`;
    }
  }

  function cleanupMultiNetwork() {
    if (multiState.eventSource) {
      try {
        multiState.eventSource.close();
      } catch (_err) {}
      multiState.eventSource = null;
    }
    if (multiState.pollTimer) {
      window.clearInterval(multiState.pollTimer);
      multiState.pollTimer = 0;
    }
    if (multiState.countdownTimer) {
      window.clearTimeout(multiState.countdownTimer);
      multiState.countdownTimer = 0;
    }
  }

  async function sendMultiLeave(keepalive = false) {
    const matchId = multiState.matchId;
    cleanupMultiNetwork();
    multiState.matchId = "";
    multiState.status = "idle";
    multiState.match = null;
    try {
      await window.fetch(`${RENDER_API_BASE}/api/multi/leave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive,
        body: JSON.stringify({ playerId, matchId }),
      });
    } catch (_err) {}
  }

  async function syncMultiStateToServer(payload, force = false) {
    if (!multiState.matchId || multiState.status !== "playing") return;
    const now = performance.now();
    const livesChanged = payload.lives !== multiState.lastSyncedLives;
    if (!force && !livesChanged && now - multiState.lastSyncSentAt < 280) return;

    multiState.lastSyncSentAt = now;
    multiState.lastSyncedLives = payload.lives;
    try {
      const res = await fetchJsonSafely(`${RENDER_API_BASE}/api/multi/state`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matchId: multiState.matchId,
          playerId,
          lives: payload.lives,
          score: payload.score,
          combo: payload.combo,
          maxCombo: payload.maxCombo,
          hits: payload.hits,
        }),
      });
      if (res && res.match) {
        handleMultiMatchSnapshot(res.match);
      }
    } catch (_err) {}
  }

  function finishMultiplayerUi(match) {
    if (multiState.status === "finished") return;
    multiState.status = "finished";
    cleanupMultiNetwork();
    if (gameEngine && gameEngine.running) {
      gameEngine.stop();
    }
    if (currentScreen !== "game") {
      configureHudForMode("multi");
      pendingGameStart = true;
      showScreen("game");
      pendingGameStart = false;
    }
    renderMultiLeaderboard(match);

    const selfData = match.players[playerId] || { lives: 0, score: 0, displayName: "나" };
    const oppId = Object.keys(match.players).find((id) => id !== playerId);
    const oppData = (oppId && match.players[oppId]) || { lives: 0, score: 0, displayName: "상대" };

    const isDraw = !match.winnerId;
    const isWin = match.winnerId === playerId;

    if (gameResultNewBest) gameResultNewBest.hidden = true;
    if (gameResultTitle) {
      gameResultTitle.textContent = isDraw ? "DRAW! (무승부)" : isWin ? "WIN! 승리!" : "LOSE... 패배";
    }
    if (gameResultBox1Label) gameResultBox1Label.textContent = `${selfData.displayName || "나"} (남은 ♥ ${selfData.lives})`;
    if (gameResultBox2Label) gameResultBox2Label.textContent = `${oppData.displayName || "상대"} (남은 ♥ ${oppData.lives})`;
    if (gameResultScore) gameResultScore.textContent = (selfData.score || 0).toLocaleString();
    if (gameResultBest) gameResultBest.textContent = (oppData.score || 0).toLocaleString();

    if (gameResultMeta) {
      if (match.finishReason === "timeout_draw") {
        gameResultMeta.textContent = "5분 시간 종료로 무승부 처리되었습니다.";
      } else if (match.finishReason === "opponent_left") {
        gameResultMeta.textContent = "상대방이 나가서 승리했습니다!";
      } else if (isDraw) {
        gameResultMeta.textContent = "두 플레이어의 하트가 동시에 소진되어 무승부입니다.";
      } else if (isWin) {
        gameResultMeta.textContent = "상대방의 하트가 먼저 소진되어 승리했습니다!";
      } else {
        gameResultMeta.textContent = "하트가 먼저 모두 소진되어 패배했습니다.";
      }
    }

    if (gameRetryBtn) gameRetryBtn.textContent = "다시 매칭";
    if (gameResultOverlay) gameResultOverlay.hidden = false;
  }

  function launchMultiplayerGame(match) {
    if (!gameEngine || multiState.status === "playing" || multiState.status === "finished") return;
    multiState.status = "playing";
    multiState.lastSyncedLives = MULTI_MAX_LIVES;
    multiState.lastSelfSlot = 0;
    activeMode = "multi";

    ensureBgmPlaying();
    configureHudForMode("multi");
    renderMultiLeaderboard(match);

    pendingGameStart = true;
    if (gameResultOverlay) gameResultOverlay.hidden = true;
    showScreen("game");
    pendingGameStart = false;

    gameEngine.start({
      bestScore: 0,
      maxLives: MULTI_MAX_LIVES,
      seed: match.seed,
      maxDurationMs: match.maxDurationMs || MULTI_MAX_DURATION_MS,
      isMultiplayer: true,
      onStateChange: (hudPayload) => {
        if (multiState.match && multiState.match.players[playerId]) {
          multiState.match.players[playerId].lives = hudPayload.lives;
          multiState.match.players[playerId].score = hudPayload.score;
          renderMultiLeaderboard(multiState.match);
        }
        syncMultiStateToServer(hudPayload, hudPayload.lives <= 0);
      },
      onTimeUp: (finalStats) => {
        syncMultiStateToServer({ ...finalStats, combo: 0 }, true);
      },
    });
  }

  function handleMultiMatchSnapshot(match) {
    if (!match) return;
    multiState.match = match;
    multiState.matchId = match.matchId;

    if (match.status === "finished") {
      finishMultiplayerUi(match);
      return;
    }

    if (multiState.status === "playing") {
      renderMultiLeaderboard(match);
      return;
    }

    if (multiState.status === "waiting" || multiState.status === "idle") {
      multiState.status = "countdown";
      if (multiSpinner) multiSpinner.hidden = true;
      const oppId = Object.keys(match.players).find((id) => id !== playerId);
      const selfName = (match.players[playerId] && match.players[playerId].displayName) || getSelfDisplayName();
      const oppName = (oppId && match.players[oppId] && match.players[oppId].displayName) || "상대";
      if (multiStatusTitle) multiStatusTitle.textContent = "상대를 찾았습니다!";
      if (multiStatusDesc) multiStatusDesc.textContent = "잠시 후 1대1 대결이 시작됩니다.";
      if (multiVsSelf) multiVsSelf.textContent = selfName;
      if (multiVsOpp) multiVsOpp.textContent = oppName;
      if (multiMatchVs) multiMatchVs.hidden = false;

      const delay = Math.max(400, (match.startedAt || 0) - (match.serverNow || Date.now()));
      multiState.countdownTimer = window.setTimeout(() => {
        launchMultiplayerGame(multiState.match || match);
      }, delay);
    }
  }

  async function pollMultiStatus() {
    if (!multiState.matchId && multiState.status !== "waiting") return;
    try {
      const qs = `playerId=${encodeURIComponent(playerId)}&matchId=${encodeURIComponent(multiState.matchId)}`;
      const data = await fetchJsonSafely(`${RENDER_API_BASE}/api/multi/status?${qs}`, {
        cache: "no-store",
      });
      if (data && data.match) {
        handleMultiMatchSnapshot(data.match);
      }
    } catch (_err) {}
  }

  async function startMultiMatchmaking() {
    await sendMultiLeave(false);
    activeMode = "multi";
    multiState.status = "waiting";

    if (multiSpinner) multiSpinner.hidden = false;
    if (multiStatusTitle) multiStatusTitle.textContent = "상대방을 찾는 중...";
    if (multiStatusDesc) {
      multiStatusDesc.innerHTML =
        "하트 3개로 1대1 대결을 진행합니다.<br />하트가 먼저 모두 사라지면 패배, 5분 경과 시 무승부입니다.";
    }
    if (multiMatchVs) multiMatchVs.hidden = true;

    showScreen("multi");

    if (typeof window.EventSource === "function") {
      try {
        const es = new window.EventSource(
          `${RENDER_API_BASE}/api/multi/stream?playerId=${encodeURIComponent(playerId)}`
        );
        es.addEventListener("match_found", (ev) => {
          try {
            handleMultiMatchSnapshot(JSON.parse(ev.data));
          } catch (_err) {}
        });
        es.addEventListener("match_state", (ev) => {
          try {
            handleMultiMatchSnapshot(JSON.parse(ev.data));
          } catch (_err) {}
        });
        es.addEventListener("match_finished", (ev) => {
          try {
            handleMultiMatchSnapshot(JSON.parse(ev.data));
          } catch (_err) {}
        });
        multiState.eventSource = es;
      } catch (_err) {}
    }

    multiState.pollTimer = window.setInterval(pollMultiStatus, 1400);

    try {
      const data = await fetchJsonSafely(`${RENDER_API_BASE}/api/multi/queue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId,
          displayName: getSelfDisplayName(),
        }),
      });
      if (!data) {
        if (multiStatusTitle) multiStatusTitle.textContent = "Render 서버 연결 실패";
        if (multiStatusDesc) {
          multiStatusDesc.textContent = "멀티플레이 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.";
        }
        if (multiSpinner) multiSpinner.hidden = true;
        return;
      }
      if (data.status === "matched" && data.match) {
        handleMultiMatchSnapshot(data.match);
      }
    } catch (_err) {
      if (multiStatusTitle) multiStatusTitle.textContent = "네트워크 오류";
      if (multiSpinner) multiSpinner.hidden = true;
    }
  }

  const gameEngine =
    GameEngineCtor && gameCanvas
      ? new GameEngineCtor({
          canvas: gameCanvas,
          bgmAudio,
          keyBindings: customKeyBindings,
          onHudUpdate: ({ score, bestScore: nextBest, combo, lives, maxLives, remainingMs }) => {
            if (gameHudScore) gameHudScore.textContent = score.toLocaleString();
            if (gameHudBest) gameHudBest.textContent = nextBest.toLocaleString();
            if (gameHudCombo) gameHudCombo.textContent = `${combo} COMBO`;
            if (gameHudLives) gameHudLives.textContent = formatLives(lives, maxLives);
            if (activeMode === "multi" && gameHudTimer && remainingMs !== null) {
              gameHudTimer.textContent = formatTimerMs(remainingMs);
            }
          },
          onBestScore: (nextBest) => {
            if (activeMode === "multi") return;
            bestScore = nextBest;
            saveBestScore(bestScore);
          },
          onGameOver: ({ score, bestScore: finalBest, isNewBest, maxCombo, hits }) => {
            if (activeMode === "multi") {
              syncMultiStateToServer({ lives: 0, score, combo: 0, maxCombo, hits }, true);
              return;
            }
            if (finalBest > bestScore) {
              bestScore = finalBest;
              saveBestScore(bestScore);
            }
            if (gameResultNewBest) gameResultNewBest.hidden = !isNewBest;
            if (gameResultTitle) gameResultTitle.textContent = "GAME OVER";
            if (gameResultBox1Label) gameResultBox1Label.textContent = "SCORE";
            if (gameResultBox2Label) gameResultBox2Label.textContent = "BEST";
            if (gameResultScore) gameResultScore.textContent = score.toLocaleString();
            if (gameResultBest) gameResultBest.textContent = bestScore.toLocaleString();
            if (gameResultMeta) {
              gameResultMeta.textContent = `적중 ${hits}개 · 최대 ${maxCombo} 연속타`;
            }
            if (gameRetryBtn) gameRetryBtn.textContent = "다시 하기";
            if (gameResultOverlay) gameResultOverlay.hidden = false;

            submitScoreToRender(Math.max(score, bestScore), maxCombo);
          },
        })
      : null;

  function startEndlessGame() {
    if (!gameEngine) return;
    activeMode = "single";
    configureHudForMode("single");
    ensureBgmPlaying();
    pendingGameStart = true;
    if (gameResultOverlay) gameResultOverlay.hidden = true;
    showScreen("game");
    pendingGameStart = false;
    gameEngine.start({ bestScore, maxLives: 5, isMultiplayer: false });
  }

  function exitGameToPlay() {
    if (gameEngine) gameEngine.stop();
    if (activeMode === "multi") {
      sendMultiLeave(false);
      activeMode = "single";
    }
    configureHudForMode("single");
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

    if (currentScreen === "settings" && nextName !== "settings") {
      setListeningLane(-1);
    }

    if (currentScreen === "multi" && nextName !== "multi" && nextName !== "game") {
      sendMultiLeave(false);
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
    if (currentScreen === "settings") {
      setListeningLane(-1);
      showScreen(settingsReturnScreen && settingsReturnScreen !== "settings" ? settingsReturnScreen : "main");
      return;
    }
    if (currentScreen === "mode") {
      showScreen("play");
      return;
    }
    if (currentScreen === "multi") {
      sendMultiLeave(false);
      showScreen("mode");
      return;
    }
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

  document.querySelectorAll("[data-open-settings]").forEach((btn) => {
    btn.addEventListener("click", () => {
      ensureBgmPlaying();
      if (currentScreen !== "settings") {
        settingsReturnScreen = currentScreen;
      }
      renderKeyBindings();
      showScreen("settings");
    });
  });

  keybindSlots.forEach((slot) => {
    slot.addEventListener("click", () => {
      const lane = Number(slot.dataset.laneBind);
      setListeningLane(listeningLane === lane ? -1 : lane);
    });
  });

  if (resetKeysBtn) {
    resetKeysBtn.addEventListener("click", () => {
      customKeyBindings = [...DEFAULT_LANE_KEYS];
      saveKeyBindings(customKeyBindings);
      if (gameEngine) gameEngine.setKeyBindings(customKeyBindings);
      listeningLane = -1;
      renderKeyBindings();
      if (keybindHint) {
        keybindHint.textContent = "기본 키(D·F·J·K)로 초기화되었습니다.";
      }
    });
  }

  if (playStartBtn) {
    playStartBtn.addEventListener("click", () => {
      ensureBgmPlaying();
      showScreen("mode");
    });
  }

  if (modeSingleBtn) {
    modeSingleBtn.addEventListener("click", startEndlessGame);
  }

  if (modeMultiBtn) {
    modeMultiBtn.addEventListener("click", startMultiMatchmaking);
  }

  if (multiCancelBtn) {
    multiCancelBtn.addEventListener("click", () => {
      sendMultiLeave(false);
      showScreen("mode");
    });
  }

  if (multiAbortBtn) {
    multiAbortBtn.addEventListener("click", () => {
      sendMultiLeave(false);
      showScreen("mode");
    });
  }

  if (gameExitBtn) {
    gameExitBtn.addEventListener("click", exitGameToPlay);
  }

  if (gameRetryBtn) {
    gameRetryBtn.addEventListener("click", () => {
      if (activeMode === "multi") {
        startMultiMatchmaking();
      } else {
        startEndlessGame();
      }
    });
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
    if (currentScreen === "settings" && listeningLane >= 0) {
      event.preventDefault();
      if (event.code === "Escape") {
        setListeningLane(-1);
        return;
      }
      if (
        event.key === "Shift" ||
        event.key === "Control" ||
        event.key === "Alt" ||
        event.key === "Meta"
      ) {
        return;
      }
      applyKeyBinding(listeningLane, event.code);
      return;
    }
    if (event.key === "Escape" && currentScreen !== "main") {
      goBack();
    }
  });

  window.addEventListener("beforeunload", () => {
    if (multiState.matchId || multiState.status === "waiting") {
      sendMultiLeave(true);
    }
  });

  window.addEventListener("popstate", () => {
    const hashTarget = window.location.hash.replace(/^#/, "");
    const safeTarget =
      hashTarget === "game" || hashTarget === "multi" ? "play" : hashTarget;
    showScreen(VALID_SCREENS.has(safeTarget) ? safeTarget : "main", {
      updateHash: false,
    });
  });

  // ==================== INIT (Always start at initial main screen + BGM) ====================
  renderEmptySlots(DEFAULT_STORE_SLOTS);
  renderKeyBindings();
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
      setKeyBindings: (keys) => {
        if (Array.isArray(keys) && keys.length === 4) {
          customKeyBindings = [...keys];
          saveKeyBindings(customKeyBindings);
          if (gameEngine) gameEngine.setKeyBindings(customKeyBindings);
          renderKeyBindings();
        }
      },
      getKeyBindings: () => [...customKeyBindings],
      startMultiplayerMatchmaking: startMultiMatchmaking,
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
