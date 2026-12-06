(() => {
  const VALID_SCREENS = new Set([
    "main",
    "store",
    "play",
    "mode",
    "multi-mode",
    "ranked",
    "multi",
    "settings",
    "login",
    "game",
  ]);
  const DEFAULT_STORE_SLOTS = 6;
  const TRANSITION_MS = 240;
  const BEST_SCORE_KEY = "seplay_best_score_v1";
  const PLAYER_ID_KEY = "seplay_player_id_v1";
  const KEYBINDS_KEY = "seplay_keybinds_v1";
  const LOCAL_RANKED_KEY = "seplay_ranked_local_v1";
  const ECONOMY_KEY = "seplay_economy_v1";
  const DEFAULT_RENDER_URL = "https://se-play.onrender.com";
  const STORE_SKIN_CATALOG = [
    {
      id: "classic-se",
      name: "클래식 SE",
      rarity: "common",
      rarityImg: "./assets/rarity-common.png",
      rarityLabel: "common",
      previewImg: "./assets/skin-classic-preview.png",
      price: 0,
    },
    {
      id: "metal-se",
      name: "메탈 SE",
      rarity: "rare",
      rarityImg: "./assets/rarity-rare.png",
      rarityLabel: "Rare",
      previewImg: "./assets/skin-metal-preview.png",
      price: 80,
    },
  ];
  const MULTI_MAX_LIVES = 3;
  const MULTI_MAX_DURATION_MS = 5 * 60 * 1000;
  const LOCAL_TIERS = [
    { key: "bronze", name: "브론즈", minRp: 0, image: "./assets/tier-bronze.png?v=20261206-8" },
    { key: "silver", name: "실버", minRp: 1000, image: "./assets/tier-silver.png?v=20261206-8" },
    { key: "gold", name: "골드", minRp: 1400, image: "./assets/tier-gold.png?v=20261206-8" },
    { key: "diamond", name: "다이아", minRp: 1800, image: "./assets/tier-diamond.png?v=20261206-8" },
    { key: "se", name: "SE", minRp: 2200, image: "./assets/tier-se.png?v=20261206-8" },
  ];
  const LOCAL_AI_PROFILES = {
    bronze: { label: "브론즈 AI", missRate: 0.24, perfectRate: 0.2 },
    silver: { label: "실버 AI", missRate: 0.17, perfectRate: 0.32 },
    gold: { label: "골드 AI", missRate: 0.115, perfectRate: 0.45 },
    diamond: { label: "다이아 AI", missRate: 0.075, perfectRate: 0.58 },
    se: { label: "SE AI", missRate: 0.05, perfectRate: 0.72 },
  };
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
    const host = (window.location.hostname || "").toLowerCase();
    const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "::1";
    if (isLocalHost && (window.location.protocol === "http:" || window.location.protocol === "https:")) {
      return window.location.origin;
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
    return host.endsWith(".onrender.com") &&
      (window.location.protocol === "http:" || window.location.protocol === "https:")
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
  const storeCoinBalance = document.getElementById("store-coin-balance");
  const storeFeedbackMsg = document.getElementById("store-feedback-msg");
  const bgmLobbyAudio = document.getElementById("bgm-lobby-audio");
  const bgmShopAudio = document.getElementById("bgm-shop-audio");
  const bgmAudio = document.getElementById("bgm-audio");

  const rankedStartMatchBtn = document.getElementById("ranked-start-match-btn");
  const rankedProfileTierImg = document.getElementById("ranked-profile-tier-img");
  const rankedProfileTierFallback = document.getElementById("ranked-profile-tier-fallback");
  const rankedProfileTierName = document.getElementById("ranked-profile-tier-name");
  const rankedProfileRp = document.getElementById("ranked-profile-rp");
  const rankedProfileProgress = document.getElementById("ranked-profile-progress");

  const tierPromoOverlay = document.getElementById("tier-promo-overlay");
  const tierPromoBadge = document.getElementById("tier-promo-badge");
  const tierPromoOldImg = document.getElementById("tier-promo-old-img");
  const tierPromoOldFallback = document.getElementById("tier-promo-old-fallback");
  const tierPromoNewImg = document.getElementById("tier-promo-new-img");
  const tierPromoTitle = document.getElementById("tier-promo-title");
  const tierPromoRoute = document.getElementById("tier-promo-route");
  const tierPromoRp = document.getElementById("tier-promo-rp");
  const tierPromoConfirmBtn = document.getElementById("tier-promo-confirm-btn");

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
  const gameHudCoins = document.getElementById("game-hud-coins");
  const gameExitBtn = document.getElementById("game-exit-btn");

  const modeSingleBtn = document.getElementById("mode-single-btn");
  const modeMultiBtn = document.getElementById("mode-multi-btn");
  const modeDefaultSongBtn = document.getElementById("mode-default-song-btn");
  const singleAudioFileInput = document.getElementById("single-audio-file-input");
  const multiRankedBtn = document.getElementById("multi-ranked-btn");
  const multiCasualBtn = document.getElementById("multi-casual-btn");

  const multiCancelBtn = document.getElementById("multi-cancel-btn");
  const multiAiBtn = document.getElementById("multi-ai-btn");
  const multiAbortBtn = document.getElementById("multi-abort-btn");
  const multiLobbyTitle = document.getElementById("multi-lobby-title");
  const multiLobbyTierPill = document.getElementById("multi-lobby-tier-pill");
  const multiLobbyTierImg = document.getElementById("multi-lobby-tier-img");
  const multiLobbyTierText = document.getElementById("multi-lobby-tier-text");
  const multiWaitTimer = document.getElementById("multi-wait-timer");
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
  const multiSelfTierImg = document.getElementById("multi-self-tier-img");
  const multiSelfName = document.getElementById("multi-self-name");
  const multiSelfScore = document.getElementById("multi-self-score");
  const multiSelfLives = document.getElementById("multi-self-lives");
  const multiOppPlace = document.getElementById("multi-opp-place");
  const multiOppTierImg = document.getElementById("multi-opp-tier-img");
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
  const gameResultTierBox = document.getElementById("game-result-tier-box");
  const gameResultTierImg = document.getElementById("game-result-tier-img");
  const gameResultTierTitle = document.getElementById("game-result-tier-title");
  const gameResultTierSub = document.getElementById("game-result-tier-sub");
  const gameResultBox1Label = document.getElementById("game-result-box1-label");
  const gameResultBox2Label = document.getElementById("game-result-box2-label");
  const gameResultScore = document.getElementById("game-result-score");
  const gameResultBest = document.getElementById("game-result-best");
  const gameResultCoinPill = document.getElementById("game-result-coin-pill");
  const gameResultCoinText = document.getElementById("game-result-coin-text");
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
  let windowInactive = false;
  let suspendedAudioTracks = new Set();
  let customAudioUrl = "";
  const DEFAULT_GAME_AUDIO_SRC = "./assets/bgm.mp3?v=20261206";

  function setGameAudioSource(src) {
    if (!bgmAudio || !src) return;
    try {
      bgmAudio.pause();
      bgmAudio.currentTime = 0;
      bgmAudio.src = src;
      bgmAudio.load();
    } catch (_err) {}
  }

  function useDefaultGameAudio() {
    if (customAudioUrl) {
      URL.revokeObjectURL(customAudioUrl);
      customAudioUrl = "";
    }
    setGameAudioSource(DEFAULT_GAME_AUDIO_SRC);
  }

  function useSelectedGameAudio(file) {
    const isAudioFile = file &&
      (file.type.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name || ""));
    if (!isAudioFile) return;
    if (customAudioUrl) URL.revokeObjectURL(customAudioUrl);
    customAudioUrl = URL.createObjectURL(file);
    setGameAudioSource(customAudioUrl);
    startEndlessGame();
  }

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
      const raw = window.localStorage.getItem(getAccountStorageKey(BEST_SCORE_KEY));
      const val = Number(raw);
      return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
    } catch (_err) {
      return 0;
    }
  }

  function saveBestScore(value) {
    try {
      window.localStorage.setItem(
        getAccountStorageKey(BEST_SCORE_KEY),
        String(Math.max(0, Math.floor(value)))
      );
    } catch (_err) {
      // Ignore storage errors
    }
  }

  const guestPlayerId = getOrCreatePlayerId();
  let authUser = null;
  let playerId = guestPlayerId;

  // Keep the browser cache isolated per Google account. The server remains the
  // source of truth, while this cache lets the game start instantly offline.
  function getAccountStorageKey(baseKey) {
    const accountKey = authUser && authUser.uid ? `google_${authUser.uid}` : "guest";
    return `${baseKey}_${accountKey}`;
  }

  let bestScore = loadBestScore();

  function setAuthUser(user) {
    authUser = user && user.uid ? user : null;
    playerId = authUser ? `google_${authUser.uid}` : guestPlayerId;

    // Switch all cached game data at the same time as the player id. Do not
    // upload the guest cache into a newly selected Google account.
    bestScore = loadBestScore();
    economyState = loadEconomyState();
    multiState.rankedProfile = getLocalRankedProfile();
    refreshPlayRank();
    refreshRankedProfile();
    refreshEconomyProfile();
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

  function getBgmTracks() {
    return [bgmLobbyAudio, bgmShopAudio, bgmAudio].filter(Boolean);
  }

  function getActiveBgmAudio(screenName = currentScreen) {
    if (screenName === "store") return bgmShopAudio || bgmLobbyAudio || bgmAudio;
    if (screenName === "game") return bgmAudio || bgmLobbyAudio;
    return bgmLobbyAudio || bgmAudio;
  }

  function syncBgmForScreen(screenName = currentScreen, { restartGame = false } = {}) {
    const activeTrack = getActiveBgmAudio(screenName);
    if (!activeTrack) return;

    getBgmTracks().forEach((track) => {
      track.loop = true;
      track.volume = 0.72;
      track.muted = !soundEnabled;
      if (track !== activeTrack) {
        try {
          if (!track.paused) track.pause();
          if (track === bgmAudio) track.currentTime = 0;
        } catch (_err) {}
      }
    });

    if (restartGame && activeTrack === bgmAudio) {
      try {
        activeTrack.currentTime = 0;
      } catch (_err) {}
    }

    if (!soundEnabled || windowInactive || document.hidden || !activeTrack.paused) return;
    try {
      const playPromise = activeTrack.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {});
      }
    } catch (_err) {
      // Browser autoplay restriction until first interaction
    }
  }

  function ensureBgmPlaying() {
    syncBgmForScreen(currentScreen);
  }

  function pauseAudioWhenWindowInactive() {
    if (windowInactive) return;
    windowInactive = true;
    suspendedAudioTracks = new Set(getBgmTracks().filter((track) => !track.paused));
    getBgmTracks().forEach((track) => {
      try {
        track.pause();
      } catch (_err) {}
    });
  }

  function resumeAudioWhenWindowActive() {
    if (!windowInactive) return;
    windowInactive = false;
    const shouldResume = suspendedAudioTracks.size > 0;
    suspendedAudioTracks.clear();
    if (shouldResume && !document.hidden && soundEnabled) {
      syncBgmForScreen(currentScreen);
    }
  }

  function toggleSound() {
    soundEnabled = !soundEnabled;
    getBgmTracks().forEach((track) => {
      track.muted = !soundEnabled;
    });
    if (soundEnabled) {
      syncBgmForScreen(currentScreen);
    }
    if (gameEngine) {
      gameEngine.sound.setEnabled(soundEnabled);
    }
    updateSoundButtons();
  }

  function unlockBgmOnFirstGesture() {
    const handler = () => {
      ensureBgmPlaying();
      const activeTrack = getActiveBgmAudio(currentScreen);
      if (activeTrack && !activeTrack.paused) {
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
    const requestPlayerId = playerId;
    if (playPercentileSub) {
      playPercentileSub.textContent = "Render 순위 불러오는 중...";
    }
    try {
      const qs = `playerId=${encodeURIComponent(playerId)}&score=${encodeURIComponent(bestScore)}`;
      const stats = await fetchJsonSafely(`${RENDER_API_BASE}/api/percentile?${qs}`, {
        cache: "no-store",
      });
      if (requestPlayerId !== playerId) return null;
      renderRankDisplay(stats);
    } catch (_err) {
      renderRankDisplay(null);
    }
  }

  async function submitScoreToRender(score, maxCombo = 0) {
    if (!Number.isFinite(score) || score <= 0) return null;
    const requestPlayerId = playerId;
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
      if (requestPlayerId !== playerId) return null;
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

  // ==================== COINS & STORE SKINS ====================
  function loadEconomyState() {
    try {
      const raw = window.localStorage.getItem(getAccountStorageKey(ECONOMY_KEY));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          const owned = Array.isArray(parsed.ownedSkins)
            ? parsed.ownedSkins.filter((id) => STORE_SKIN_CATALOG.some((s) => s.id === id))
            : [];
          if (!owned.includes("classic-se")) owned.unshift("classic-se");
          const equipped = owned.includes(parsed.equippedSkin) ? parsed.equippedSkin : "classic-se";
          return {
            coins: Math.max(0, Math.floor(Number(parsed.coins) || 0)),
            ownedSkins: owned,
            equippedSkin: equipped,
          };
        }
      }
    } catch (_err) {}
    return { coins: 0, ownedSkins: ["classic-se"], equippedSkin: "classic-se" };
  }

  function saveEconomyState(state) {
    try {
      window.localStorage.setItem(getAccountStorageKey(ECONOMY_KEY), JSON.stringify(state));
    } catch (_err) {}
  }

  let economyState = loadEconomyState();
  let currentRunId = "";
  let rewardedRunIds = new Set();
  let storeFeedbackTimer = 0;

  function showStoreFeedback(msg) {
    if (!storeFeedbackMsg) return;
    storeFeedbackMsg.textContent = msg;
    storeFeedbackMsg.hidden = false;
    if (storeFeedbackTimer) window.clearTimeout(storeFeedbackTimer);
    storeFeedbackTimer = window.setTimeout(() => {
      if (storeFeedbackMsg) storeFeedbackMsg.hidden = true;
    }, 2800);
  }

  function mergeServerEconomy(serverProfile) {
    if (!serverProfile || typeof serverProfile !== "object") return economyState;
    const ownedSet = new Set(economyState.ownedSkins);
    if (Array.isArray(serverProfile.ownedSkins)) {
      serverProfile.ownedSkins.forEach((id) => {
        if (STORE_SKIN_CATALOG.some((s) => s.id === id)) ownedSet.add(id);
      });
    }
    ownedSet.add("classic-se");
    const owned = Array.from(ownedSet);
    const serverCoins = Math.max(0, Math.floor(Number(serverProfile.coins) || 0));
    const coins = Math.max(economyState.coins, serverCoins);
    const equipped = owned.includes(serverProfile.equippedSkin)
      ? serverProfile.equippedSkin
      : economyState.equippedSkin;
    economyState = { coins, ownedSkins: owned, equippedSkin: equipped };
    saveEconomyState(economyState);
    if (gameEngine && typeof gameEngine.setSkin === "function") {
      gameEngine.setSkin(economyState.equippedSkin);
    }
    renderStoreItems();
    return economyState;
  }

  async function refreshEconomyProfile() {
    const requestPlayerId = playerId;
    renderStoreItems();
    try {
      const profile = await fetchJsonSafely(
        `${RENDER_API_BASE}/api/economy/profile?playerId=${encodeURIComponent(playerId)}`,
        { cache: "no-store" }
      );
      if (requestPlayerId !== playerId) return null;
      if (profile) {
        mergeServerEconomy(profile);
      }
    } catch (_err) {}
  }

  function computeLocalRunCoins(stats = {}) {
    if (window.SEPlayGameEngine && typeof window.SEPlayGameEngine.calculateCoinsEarned === "function") {
      return window.SEPlayGameEngine.calculateCoinsEarned(stats);
    }
    const sec = Math.max(0, Number(stats.elapsedMs) || 0) / 1000;
    const hits = Math.max(0, Number(stats.hits) || 0);
    if (sec < 2 && hits === 0) return 0;
    return Math.max(4, Math.floor(sec * 0.5 + hits / 12));
  }

  function awardCoinsForRun(stats = {}, runId = currentRunId) {
    const safeRunId = runId || `run_${Date.now()}`;
    if (rewardedRunIds.has(safeRunId)) return 0;
    const earned = computeLocalRunCoins(stats);
    rewardedRunIds.add(safeRunId);
    if (earned <= 0) return 0;

    economyState.coins += earned;
    saveEconomyState(economyState);
    renderStoreItems();

    if (typeof window.fetch === "function") {
      fetchJsonSafely(`${RENDER_API_BASE}/api/economy/reward`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId,
          runId: safeRunId,
          elapsedMs: Math.max(0, Math.floor(Number(stats.elapsedMs) || 0)),
          hits: Math.max(0, Math.floor(Number(stats.hits) || 0)),
          bossesCleared: Math.max(0, Math.floor(Number(stats.bossesCleared) || 0)),
        }),
      })
        .then((res) => {
          if (res && res.profile) {
            mergeServerEconomy(res.profile);
          }
        })
        .catch(() => {});
    }
    return earned;
  }

  function updateResultCoinDisplay(earnedCoins) {
    if (!gameResultCoinPill || !gameResultCoinText) return;
    if (earnedCoins > 0) {
      gameResultCoinText.textContent = `+${earnedCoins.toLocaleString()} 코인 획득 · 보유 ${economyState.coins.toLocaleString()}`;
      gameResultCoinPill.hidden = false;
    } else {
      gameResultCoinPill.hidden = true;
    }
  }

  async function handleStoreSkinAction(skin) {
    if (!skin) return;
    const isOwned = economyState.ownedSkins.includes(skin.id);
    if (!isOwned) {
      if (economyState.coins < skin.price) {
        showStoreFeedback(
          `코인이 부족합니다! (보유 ${economyState.coins} / 필요 ${skin.price})`
        );
        return;
      }
      economyState.coins -= skin.price;
      economyState.ownedSkins.push(skin.id);
      economyState.equippedSkin = skin.id;
      saveEconomyState(economyState);
      if (gameEngine && typeof gameEngine.setSkin === "function") {
        gameEngine.setSkin(skin.id);
      }
      renderStoreItems();
      showStoreFeedback(`${skin.name} 스킨 구매 및 장착 완료!`);

      try {
        await fetchJsonSafely(`${RENDER_API_BASE}/api/economy/purchase`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ playerId, skinId: skin.id }),
        });
      } catch (_err) {}
      return;
    }

    if (economyState.equippedSkin === skin.id) return;
    economyState.equippedSkin = skin.id;
    saveEconomyState(economyState);
    if (gameEngine && typeof gameEngine.setSkin === "function") {
      gameEngine.setSkin(skin.id);
    }
    renderStoreItems();
    showStoreFeedback(`${skin.name} 스킨을 장착했습니다!`);

    try {
      await fetchJsonSafely(`${RENDER_API_BASE}/api/economy/equip`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId, skinId: skin.id }),
      });
    } catch (_err) {}
  }

  function renderStoreItems() {
    if (storeCoinBalance) {
      storeCoinBalance.textContent = economyState.coins.toLocaleString();
    }
    if (!storeGrid) return;
    storeGrid.innerHTML = "";
    const fragment = document.createDocumentFragment();

    STORE_SKIN_CATALOG.forEach((skin) => {
      const isOwned = economyState.ownedSkins.includes(skin.id);
      const isEquipped = economyState.equippedSkin === skin.id;

      const card = document.createElement("div");
      card.className = "store-skin-card";
      if (skin.rarity === "rare") card.classList.add("store-skin-card--rare");
      if (isEquipped) card.classList.add("store-skin-card--equipped");
      card.dataset.skinId = skin.id;

      const thumb = document.createElement("div");
      thumb.className = "store-skin-card__thumb";

      const rarityImg = document.createElement("img");
      rarityImg.className = "store-skin-card__rarity";
      rarityImg.src = skin.rarityImg;
      rarityImg.alt = skin.rarityLabel;

      const previewImg = document.createElement("img");
      previewImg.className = "store-skin-card__preview";
      previewImg.src = skin.previewImg;
      previewImg.alt = skin.name;
      previewImg.draggable = false;

      thumb.append(rarityImg, previewImg);

      const titleRow = document.createElement("div");
      titleRow.className = "store-skin-card__title-row";
      const nameEl = document.createElement("span");
      nameEl.className = "store-skin-card__name";
      nameEl.textContent = skin.name;
      titleRow.appendChild(nameEl);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "store-skin-card__btn";

      if (isEquipped) {
        btn.classList.add("store-skin-card__btn--equipped");
        btn.disabled = true;
        btn.textContent = "장착 중";
      } else if (isOwned) {
        btn.classList.add("store-skin-card__btn--equip");
        btn.textContent = "장착하기";
      } else {
        btn.classList.add("store-skin-card__btn--buy");
        const coinIcon = document.createElement("img");
        coinIcon.className = "store-skin-card__btn-coin";
        coinIcon.src = "./assets/coin.png";
        coinIcon.alt = "코인";
        const label = document.createElement("span");
        label.textContent = `${skin.price} 구매`;
        btn.append(coinIcon, label);
      }

      btn.addEventListener("click", () => handleStoreSkinAction(skin));
      card.append(thumb, titleRow, btn);
      fragment.appendChild(card);
    });

    const fillerCount = Math.max(0, DEFAULT_STORE_SLOTS - STORE_SKIN_CATALOG.length);
    for (let i = 0; i < fillerCount; i += 1) {
      fragment.appendChild(createEmptyItemSlot(i + STORE_SKIN_CATALOG.length));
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
  let multiQueueType = "ranked"; // ranked | casual
  let multiState = {
    matchId: "",
    status: "idle", // idle | waiting | countdown | playing | finished
    isLocalAi: false,
    eventSource: null,
    pollTimer: 0,
    waitTimerInterval: 0,
    localBotTimer: 0,
    localAiInterval: 0,
    localDrawTimer: 0,
    botFallbackAt: 0,
    countdownTimer: 0,
    lastSyncSentAt: 0,
    lastSyncedLives: MULTI_MAX_LIVES,
    lastSelfSlot: 0,
    match: null,
    rankedProfile: null,
  };

  function normalizeRankedProfile(rec) {
    if (!rec || typeof rec !== "object") {
      return {
        playerId,
        placementPlayed: 0,
        placementRequired: 5,
        placementWins: 0,
        placementLosses: 0,
        placementDraws: 0,
        placementPoints: 0,
        tier: null,
        tierName: "배치고사",
        tierImage: "",
        rp: 0,
        wins: 0,
        losses: 0,
        draws: 0,
      };
    }
    const copy = { ...rec };
    copy.placementPlayed = Math.max(0, Math.min(5, Number(copy.placementPlayed) || 0));
    copy.placementRequired = 5;
    copy.wins = Math.max(0, Number(copy.wins) || 0);
    copy.losses = Math.max(0, Number(copy.losses) || 0);
    copy.draws = Math.max(0, Number(copy.draws) || 0);
    copy.rp = Math.max(0, Number(copy.rp) || 0);
    if (copy.placementPlayed >= 5 && !copy.tier) {
      let matched = LOCAL_TIERS[0];
      for (const t of LOCAL_TIERS) {
        if (copy.rp >= t.minRp) matched = t;
      }
      copy.tier = matched.key;
    }
    const tInfo = copy.tier ? LOCAL_TIERS.find((t) => t.key === copy.tier) : null;
    if (tInfo) {
      copy.placementPlayed = 5;
      copy.tier = tInfo.key;
      copy.tierName = tInfo.name;
      copy.tierImage = tInfo.image;
    } else {
      copy.tier = null;
      copy.tierName = "배치고사";
      copy.tierImage = "";
    }
    return copy;
  }

  function mergeRankedProfiles(localRaw, serverRaw) {
    const localRec = normalizeRankedProfile(localRaw);
    const serverRec = serverRaw ? normalizeRankedProfile(serverRaw) : null;
    if (!serverRec) return localRec;

    const localPlaced = Boolean(localRec.tier) || localRec.placementPlayed >= 5;
    const serverPlaced = Boolean(serverRec.tier) || serverRec.placementPlayed >= 5;
    if (localPlaced && !serverPlaced) return localRec;
    if (serverPlaced && !localPlaced) return serverRec;

    if (!localPlaced && !serverPlaced) {
      return serverRec.placementPlayed >= localRec.placementPlayed ? serverRec : localRec;
    }

    const localGames = localRec.wins + localRec.draws + localRec.losses;
    const serverGames = serverRec.wins + serverRec.draws + serverRec.losses;
    return serverGames >= localGames ? serverRec : localRec;
  }

  function getLocalRankedProfile() {
    try {
      const raw = window.localStorage.getItem(getAccountStorageKey(LOCAL_RANKED_KEY));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return normalizeRankedProfile(parsed);
        }
      }
    } catch (_err) {}
    return normalizeRankedProfile(null);
  }

  function saveLocalRankedProfile(profile) {
    try {
      const clean = normalizeRankedProfile(profile);
      window.localStorage.setItem(getAccountStorageKey(LOCAL_RANKED_KEY), JSON.stringify(clean));
    } catch (_err) {}
  }

  function recordLocalRankedOutcome(match) {
    if (!match || match.queueType !== "ranked") return null;
    const rec = getLocalRankedProfile();
    const before = { ...rec };
    const selfP = match.players[playerId] || { lives: 0, score: 0 };
    const isDraw = !match.winnerId;
    const isWin = match.winnerId === playerId;
    let justPlaced = false;
    let rpDelta = 0;

    if (isWin) rec.wins += 1;
    else if (isDraw) rec.draws += 1;
    else rec.losses += 1;

    if (rec.placementPlayed < 5 && !rec.tier) {
      rec.placementPlayed += 1;
      if (isWin) rec.placementWins += 1;
      else if (isDraw) rec.placementDraws += 1;
      else rec.placementLosses += 1;
      const basePts = isWin ? 100 : isDraw ? 55 : 20;
      const perf = Math.min(20, Math.floor((selfP.score || 0) / 450)) + (selfP.lives || 0) * 6;
      rec.placementPoints = (rec.placementPoints || 0) + basePts + perf;

      if (rec.placementPlayed >= 5) {
        justPlaced = true;
        const pts = rec.placementPoints;
        if (pts >= 540) { rec.tier = "se"; rec.rp = 2250; }
        else if (pts >= 430) { rec.tier = "diamond"; rec.rp = 1880; }
        else if (pts >= 320) { rec.tier = "gold"; rec.rp = 1480; }
        else if (pts >= 210) { rec.tier = "silver"; rec.rp = 1080; }
        else { rec.tier = "bronze"; rec.rp = 720; }
      }
    } else {
      const prevRp = rec.rp || 0;
      if (isWin) rec.rp = prevRp + 45;
      else if (isDraw) rec.rp = prevRp + 10;
      else rec.rp = Math.max(0, prevRp - 30);
      rpDelta = rec.rp - prevRp;
      let matched = LOCAL_TIERS[0];
      for (const t of LOCAL_TIERS) {
        if (rec.rp >= t.minRp) matched = t;
      }
      rec.tier = matched.key;
    }

    const tInfo = rec.tier ? LOCAL_TIERS.find((t) => t.key === rec.tier) : null;
    rec.tierName = tInfo ? tInfo.name : "배치고사";
    rec.tierImage = tInfo ? tInfo.image : "";
    saveLocalRankedProfile(rec);
    return { [playerId]: { before, after: { ...rec }, justPlaced, rpDelta } };
  }

  function renderTierPill(profile, queueType) {
    if (!multiLobbyTierPill || !multiLobbyTierText) return;
    if (queueType !== "ranked") {
      multiLobbyTierPill.hidden = true;
      return;
    }
    multiLobbyTierPill.hidden = false;
    if (profile && profile.tier && profile.tierImage) {
      if (multiLobbyTierImg) {
        multiLobbyTierImg.src = profile.tierImage;
        multiLobbyTierImg.hidden = false;
      }
      multiLobbyTierText.textContent = `${profile.tierName} · ${profile.rp.toLocaleString()} RP`;
    } else {
      if (multiLobbyTierImg) {
        multiLobbyTierImg.removeAttribute("src");
        multiLobbyTierImg.hidden = true;
      }
      const played = profile ? profile.placementPlayed || 0 : 0;
      const req = profile ? profile.placementRequired || 5 : 5;
      multiLobbyTierText.textContent = `배치고사 ${played}/${req}`;
    }
  }

  function renderRankedProfileCard(profile) {
    if (!rankedProfileTierName || !rankedProfileRp || !rankedProfileProgress) return;
    const current = profile || getLocalRankedProfile();
    const placed = Boolean(current && current.tier && current.tierImage);
    rankedProfileTierName.textContent = placed ? current.tierName : "배치고사";
    rankedProfileRp.textContent = `점수 ${(Number(current && current.rp) || 0).toLocaleString()} RP`;
    rankedProfileProgress.textContent = placed
      ? `${current.wins || 0}승 ${current.losses || 0}패${current.draws ? ` ${current.draws}무` : ""}`
      : `배치고사 ${current && current.placementPlayed ? current.placementPlayed : 0}/${current && current.placementRequired ? current.placementRequired : 5}`;
    if (rankedProfileTierImg && rankedProfileTierFallback) {
      if (placed) {
        rankedProfileTierImg.src = current.tierImage;
        rankedProfileTierImg.hidden = false;
        rankedProfileTierFallback.hidden = true;
      } else {
        rankedProfileTierImg.removeAttribute("src");
        rankedProfileTierImg.hidden = true;
        rankedProfileTierFallback.hidden = false;
      }
    }
  }

  const TIER_ORDER = ["bronze", "silver", "gold", "diamond", "se"];

  function openRankedScreen() {
    multiQueueType = "ranked";
    showScreen("ranked");
    refreshRankedProfile();
  }

  function isTierPromotion(rankedUpdate) {
    if (!rankedUpdate || !rankedUpdate.after || !rankedUpdate.after.tier) return false;
    if (rankedUpdate.justPlaced) return true;
    const beforeTier = rankedUpdate.before && rankedUpdate.before.tier;
    if (!beforeTier) return true;
    return TIER_ORDER.indexOf(rankedUpdate.after.tier) > TIER_ORDER.indexOf(beforeTier);
  }

  function playPromotionFanfare(isSeTier = false) {
    if (!soundEnabled) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      const notes = isSeTier
        ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
        : [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const startAt = ctx.currentTime + 0.56 + idx * 0.095;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx === notes.length - 1 ? "triangle" : "sine";
        osc.frequency.setValueAtTime(freq, startAt);
        gain.gain.setValueAtTime(0.001, startAt);
        gain.gain.exponentialRampToValueAtTime(0.11, startAt + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, startAt + (idx === notes.length - 1 ? 0.55 : 0.24));
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startAt);
        osc.stop(startAt + 0.6);
      });
    } catch (_err) {}
  }

  function hideTierPromotionOverlay() {
    if (!tierPromoOverlay) return;
    tierPromoOverlay.hidden = true;
    tierPromoOverlay.classList.remove("tier-promo-overlay--active", "tier-promo-overlay--se");
  }

  function showTierPromotionAnimation(rankedUpdate) {
    if (!tierPromoOverlay || !rankedUpdate || !rankedUpdate.after) return;
    const before = rankedUpdate.before || {};
    const after = rankedUpdate.after;
    const isSeTier = after.tier === "se";
    const isPlacement = Boolean(rankedUpdate.justPlaced || !before.tier);

    if (tierPromoOldImg && tierPromoOldFallback) {
      if (!isPlacement && before.tierImage) {
        tierPromoOldImg.src = before.tierImage;
        tierPromoOldImg.hidden = false;
        tierPromoOldFallback.hidden = true;
      } else {
        tierPromoOldImg.removeAttribute("src");
        tierPromoOldImg.hidden = true;
        tierPromoOldFallback.hidden = false;
      }
    }

    if (tierPromoNewImg && after.tierImage) {
      tierPromoNewImg.src = after.tierImage;
    }

    if (tierPromoBadge) {
      tierPromoBadge.textContent = isSeTier
        ? "HIGHEST TIER ACHIEVED!"
        : isPlacement
        ? "PLACEMENT COMPLETE!"
        : "TIER PROMOTION!";
    }

    if (tierPromoTitle) {
      tierPromoTitle.textContent = isSeTier
        ? "최고 티어 SE 달성!"
        : isPlacement
        ? `${after.tierName} 티어 배정!`
        : `${after.tierName} 승급!`;
    }

    if (tierPromoRoute) {
      const fromLabel = !isPlacement && before.tierName ? before.tierName : "배치고사";
      tierPromoRoute.textContent = `${fromLabel} → ${after.tierName}`;
    }

    if (tierPromoRp) {
      const deltaStr =
        rankedUpdate.rpDelta > 0
          ? `+${rankedUpdate.rpDelta} RP · `
          : rankedUpdate.rpDelta < 0
          ? `${rankedUpdate.rpDelta} RP · `
          : "";
      tierPromoRp.textContent = `${deltaStr}${(after.rp || 0).toLocaleString()} RP`;
    }

    tierPromoOverlay.classList.remove("tier-promo-overlay--active", "tier-promo-overlay--se");
    if (isSeTier) {
      tierPromoOverlay.classList.add("tier-promo-overlay--se");
    }
    tierPromoOverlay.hidden = false;
    void tierPromoOverlay.offsetWidth;
    tierPromoOverlay.classList.add("tier-promo-overlay--active");
    playPromotionFanfare(isSeTier);
  }

  async function refreshRankedProfile() {
    const requestPlayerId = playerId;
    renderRankedProfileCard(multiState.rankedProfile || getLocalRankedProfile());
    try {
      const profile = await fetchJsonSafely(
        `${RENDER_API_BASE}/api/ranked/profile?playerId=${encodeURIComponent(playerId)}`,
        { cache: "no-store" }
      );
      if (requestPlayerId !== playerId) return null;
      if (profile) {
        const merged = mergeRankedProfiles(getLocalRankedProfile(), profile);
        multiState.rankedProfile = merged;
        saveLocalRankedProfile(merged);
        renderRankedProfileCard(merged);
        if (currentScreen === "multi") {
          renderTierPill(merged, multiQueueType);
        }
        return merged;
      }
      return profile;
    } catch (_err) {
      return null;
    }
  }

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
    if (multiSelfTierImg) {
      if (selfData.tierImage) {
        multiSelfTierImg.src = selfData.tierImage;
        multiSelfTierImg.hidden = false;
      } else {
        multiSelfTierImg.removeAttribute("src");
        multiSelfTierImg.hidden = true;
      }
    }
    if (multiOppTierImg) {
      if (oppData.tierImage) {
        multiOppTierImg.src = oppData.tierImage;
        multiOppTierImg.hidden = false;
      } else {
        multiOppTierImg.removeAttribute("src");
        multiOppTierImg.hidden = true;
      }
    }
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
    if (multiState.waitTimerInterval) {
      window.clearInterval(multiState.waitTimerInterval);
      multiState.waitTimerInterval = 0;
    }
    if (multiState.countdownTimer) {
      window.clearTimeout(multiState.countdownTimer);
      multiState.countdownTimer = 0;
    }
    if (multiState.localBotTimer) {
      window.clearTimeout(multiState.localBotTimer);
      multiState.localBotTimer = 0;
    }
    if (multiState.localAiInterval) {
      window.clearInterval(multiState.localAiInterval);
      multiState.localAiInterval = 0;
    }
    if (multiState.localDrawTimer) {
      window.clearTimeout(multiState.localDrawTimer);
      multiState.localDrawTimer = 0;
    }
  }

  async function sendMultiLeave(keepalive = false) {
    const matchId = multiState.matchId;
    const wasLocal = multiState.isLocalAi;
    cleanupMultiNetwork();
    multiState.matchId = "";
    multiState.status = "idle";
    multiState.isLocalAi = false;
    multiState.match = null;
    if (wasLocal || !matchId) return;
    try {
      await window.fetch(`${RENDER_API_BASE}/api/multi/leave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive,
        body: JSON.stringify({ playerId, matchId }),
      });
    } catch (_err) {}
  }

  function finishLocalAiMatch(winnerId, finishReason) {
    const match = multiState.match;
    if (!match || match.status === "finished") return;
    match.status = "finished";
    match.winnerId = winnerId || null;
    match.finishReason = finishReason;
    if (match.queueType === "ranked") {
      match.rankedUpdates = recordLocalRankedOutcome(match);
    }
    finishMultiplayerUi(match);
  }

  async function syncMultiStateToServer(payload, force = false) {
    if (!multiState.matchId || multiState.status !== "playing") return;
    if (multiState.isLocalAi && multiState.match) {
      const selfP = multiState.match.players[playerId];
      if (selfP) {
        selfP.lives = payload.lives;
        selfP.score = payload.score;
        selfP.combo = payload.combo;
        renderMultiLeaderboard(multiState.match);
        if (payload.lives <= 0) {
          const oppId = Object.keys(multiState.match.players).find((id) => id !== playerId);
          const opp = oppId ? multiState.match.players[oppId] : null;
          finishLocalAiMatch(opp && opp.lives > 0 ? oppId : null, opp && opp.lives > 0 ? "knockout" : "double_ko_draw");
        }
      }
      return;
    }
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
    const runStats = gameEngine && typeof gameEngine.getRunStats === "function"
      ? gameEngine.getRunStats()
      : { elapsedMs: 0, hits: 0, bossesCleared: 0 };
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
    const earnedCoins = awardCoinsForRun(
      {
        elapsedMs: runStats.elapsedMs,
        hits: Math.max(runStats.hits || 0, selfData.hits || 0),
        bossesCleared: runStats.bossesCleared || 0,
      },
      match.matchId || currentRunId
    );
    updateResultCoinDisplay(earnedCoins);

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

    const rankedUpdate = match.rankedUpdates && match.rankedUpdates[playerId];
    if (gameResultTierBox) {
      if (match.queueType === "ranked" && rankedUpdate && rankedUpdate.after) {
        const after = mergeRankedProfiles(getLocalRankedProfile(), rankedUpdate.after);
        multiState.rankedProfile = after;
        saveLocalRankedProfile(after);
        gameResultTierBox.hidden = false;
        if (after.tier && after.tierImage && gameResultTierImg) {
          gameResultTierImg.src = after.tierImage;
          gameResultTierImg.hidden = false;
        } else if (gameResultTierImg) {
          gameResultTierImg.removeAttribute("src");
          gameResultTierImg.hidden = true;
        }
        if (rankedUpdate.justPlaced) {
          if (gameResultTierTitle) {
            gameResultTierTitle.textContent = `배치고사 완료! ${after.tierName} 배정`;
          }
          if (gameResultTierSub) {
            gameResultTierSub.textContent = `${after.placementWins}승 ${after.placementDraws}무 ${after.placementLosses}패 · ${after.rp.toLocaleString()} RP`;
          }
        } else if (!after.tier) {
          if (gameResultTierTitle) {
            gameResultTierTitle.textContent = `배치고사 ${after.placementPlayed}/${after.placementRequired} 완료`;
          }
          if (gameResultTierSub) {
            gameResultTierSub.textContent = `5판 완료 후 티어가 배정됩니다 (${after.placementWins}승 ${after.placementDraws}무 ${after.placementLosses}패)`;
          }
        } else {
          const deltaStr =
            rankedUpdate.rpDelta >= 0 ? `+${rankedUpdate.rpDelta}` : `${rankedUpdate.rpDelta}`;
          if (gameResultTierTitle) {
            gameResultTierTitle.textContent = `${after.tierName} · ${after.rp.toLocaleString()} RP (${deltaStr})`;
          }
          if (gameResultTierSub) {
            gameResultTierSub.textContent = `랭킹전 ${after.wins}승 ${after.draws}무 ${after.losses}패`;
          }
        }
      } else {
        gameResultTierBox.hidden = true;
      }
    }

    if (gameResultMeta) {
      if (match.finishReason === "timeout_draw") {
        gameResultMeta.textContent = "5분 시간 종료로 무승부 처리되었습니다.";
      } else if (match.finishReason === "opponent_left") {
        gameResultMeta.textContent = "상대방이 나가서 승리했습니다!";
      } else if (isDraw) {
        gameResultMeta.textContent = "두 플레이어의 하트가 동시에 소진되어 무승부입니다.";
      } else if (isWin) {
        gameResultMeta.textContent = match.isBotMatch
          ? `${oppData.displayName || "AI"}의 하트가 먼저 소진되어 승리했습니다!`
          : "상대방의 하트가 먼저 소진되어 승리했습니다!";
      } else {
        gameResultMeta.textContent = "하트가 먼저 모두 소진되어 패배했습니다.";
      }
    }

    if (gameRetryBtn) gameRetryBtn.textContent = "다시 매칭";
    if (gameResultOverlay) gameResultOverlay.hidden = false;
    if (match.queueType === "ranked" && isTierPromotion(rankedUpdate)) {
      showTierPromotionAnimation(rankedUpdate);
    } else {
      hideTierPromotionOverlay();
    }
  }

  function launchMultiplayerGame(match) {
    if (!gameEngine || multiState.status === "playing" || multiState.status === "finished") return;
    multiState.status = "playing";
    multiState.lastSyncedLives = MULTI_MAX_LIVES;
    multiState.lastSelfSlot = 0;
    activeMode = "multi";

    configureHudForMode("multi");
    renderMultiLeaderboard(match);

    pendingGameStart = true;
    currentRunId = match.matchId || `multi_${Date.now()}`;
    if (gameResultOverlay) gameResultOverlay.hidden = true;
    hideTierPromotionOverlay();
    showScreen("game");
    pendingGameStart = false;
    syncBgmForScreen("game", { restartGame: true });
    if (gameEngine && typeof gameEngine.setSkin === "function") {
      gameEngine.setSkin(economyState.equippedSkin);
    }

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
      if (multiState.waitTimerInterval) {
        window.clearInterval(multiState.waitTimerInterval);
        multiState.waitTimerInterval = 0;
      }
      if (multiWaitTimer) multiWaitTimer.hidden = true;
      if (multiSpinner) multiSpinner.hidden = true;
      if (multiAiBtn) {
        multiAiBtn.hidden = true;
        multiAiBtn.disabled = false;
      }
      const oppId = Object.keys(match.players).find((id) => id !== playerId);
      const oppObj = oppId ? match.players[oppId] : null;
      const selfName = (match.players[playerId] && match.players[playerId].displayName) || getSelfDisplayName();
      const oppName = (oppObj && oppObj.displayName) || "상대";
      if (multiStatusTitle) {
        multiStatusTitle.textContent = match.isBotMatch
          ? `${oppName}와(과) 매칭되었습니다!`
          : "상대를 찾았습니다!";
      }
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

  function startLocalAiMatchImmediate() {
    if (multiState.status === "playing" || multiState.status === "countdown") return;
    if (currentScreen !== "multi") return;
    cleanupMultiNetwork();
    multiState.status = "waiting";
    multiState.isLocalAi = true;
    const localProfile = getLocalRankedProfile();
    multiState.rankedProfile = localProfile;
    renderTierPill(localProfile, multiQueueType);

    let aiTier = localProfile.tier;
    if (!aiTier) {
      const w = localProfile.placementWins || 0;
      aiTier =
        localProfile.placementPlayed === 0 || w === 0
          ? "bronze"
          : w <= 2 ? "silver" : w === 3 ? "gold" : "diamond";
    }
    const aiCfg = LOCAL_AI_PROFILES[aiTier] || LOCAL_AI_PROFILES.silver;
    const tInfo = LOCAL_TIERS.find((t) => t.key === aiTier);
    const now = Date.now();
    const botId = `local_ai_${aiTier}`;
    const localMatch = {
      matchId: `local_${now}`,
      queueType: multiQueueType,
      isBotMatch: true,
      status: "active",
      seed: Math.floor(Math.random() * 2147483647),
      startedAt: now + 1800,
      endsAt: now + 1800 + MULTI_MAX_DURATION_MS,
      maxDurationMs: MULTI_MAX_DURATION_MS,
      winnerId: null,
      finishReason: null,
      serverNow: now,
      players: {
        [playerId]: {
          playerId,
          displayName: getSelfDisplayName(),
          isBot: false,
          tier: localProfile.tier || null,
          tierName: localProfile.tierName || "배치고사",
          tierImage: localProfile.tierImage || "",
          lives: MULTI_MAX_LIVES,
          score: 0,
          combo: 0,
        },
        [botId]: {
          playerId: botId,
          displayName: aiCfg.label,
          isBot: true,
          tier: aiTier,
          tierName: tInfo ? tInfo.name : "실버",
          tierImage: tInfo ? tInfo.image : LOCAL_TIERS[1].image,
          lives: MULTI_MAX_LIVES,
          score: 0,
          combo: 0,
        },
      },
    };
    handleMultiMatchSnapshot(localMatch);
    multiState.localAiInterval = window.setInterval(() => {
      if (multiState.status !== "playing" || !multiState.match) return;
      const bot = multiState.match.players[botId];
      if (!bot) return;
      if (Math.random() < aiCfg.missRate) {
        bot.combo = 0;
        bot.lives = Math.max(0, bot.lives - 1);
      } else {
        bot.combo += 1;
        const isPerf = Math.random() < aiCfg.perfectRate;
        bot.score += (isPerf ? 120 : 90) + Math.min(bot.combo, 30) * 10;
      }
      renderMultiLeaderboard(multiState.match);
      if (bot.lives <= 0) {
        finishLocalAiMatch(playerId, "knockout");
      }
    }, 720);
    multiState.localDrawTimer = window.setTimeout(() => {
      if (multiState.status === "playing") {
        finishLocalAiMatch(null, "timeout_draw");
      }
    }, 1800 + MULTI_MAX_DURATION_MS);
  }

  async function startAiOpponentMatch() {
    if (multiState.status === "playing" || multiState.status === "countdown") return;
    if (currentScreen !== "multi") return;
    multiState.status = "waiting";
    if (multiAiBtn) multiAiBtn.disabled = true;
    if (multiStatusTitle) multiStatusTitle.textContent = "AI 상대를 불러오는 중...";

    try {
      const controller = typeof window.AbortController === "function" ? new window.AbortController() : null;
      const timerId = controller ? window.setTimeout(() => controller.abort(), 2500) : 0;
      const res = await window.fetch(`${RENDER_API_BASE}/api/multi/ai`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller ? controller.signal : undefined,
        body: JSON.stringify({
          playerId,
          displayName: getSelfDisplayName(),
          queueType: multiQueueType,
          rankedProfile: getLocalRankedProfile(),
        }),
      });
      if (timerId) window.clearTimeout(timerId);
      const ct = (res.headers && res.headers.get && res.headers.get("content-type")) || "";
      if (res.ok && ct.includes("application/json")) {
        const data = await res.json();
        if (
          multiState.status !== "playing" &&
          multiState.status !== "countdown" &&
          currentScreen === "multi" &&
          data &&
          data.match
        ) {
          if (data.rankedProfile) {
            const merged = mergeRankedProfiles(getLocalRankedProfile(), data.rankedProfile);
            multiState.rankedProfile = merged;
            saveLocalRankedProfile(merged);
            renderTierPill(merged, multiQueueType);
          }
          handleMultiMatchSnapshot(data.match);
          return;
        }
      }
    } catch (_err) {}

    if (multiState.status !== "playing" && multiState.status !== "countdown" && currentScreen === "multi") {
      startLocalAiMatchImmediate();
    } else if (multiAiBtn) {
      multiAiBtn.disabled = false;
    }
  }

  async function startMultiMatchmaking(queueType = multiQueueType, options = {}) {
    await sendMultiLeave(false);
    activeMode = "multi";
    multiQueueType = queueType === "casual" ? "casual" : "ranked";
    multiState.status = "waiting";

    if (multiLobbyTitle) {
      multiLobbyTitle.textContent = multiQueueType === "ranked" ? "RANKED 1:1" : "CASUAL 1:1";
    }
    renderTierPill(multiState.rankedProfile, multiQueueType);

    if (multiSpinner) multiSpinner.hidden = false;
    if (multiAiBtn) {
      multiAiBtn.hidden = false;
      multiAiBtn.disabled = false;
    }
    if (multiStatusTitle) {
      multiStatusTitle.textContent =
        multiQueueType === "ranked" ? "랭킹전 상대를 찾는 중..." : "일반전 상대를 찾는 중...";
    }
    if (multiStatusDesc) {
      multiStatusDesc.innerHTML =
        "하트 3개로 1대1 대결을 진행합니다.<br />실제 상대 매칭을 기다리거나 아래 버튼으로 AI와 바로 대결할 수 있습니다.";
    }
    if (multiWaitTimer) {
      multiWaitTimer.textContent = "";
      multiWaitTimer.hidden = true;
    }
    if (multiMatchVs) multiMatchVs.hidden = true;

    showScreen("multi");
    refreshRankedProfile();

    if (options && options.aiOnly) {
      startAiOpponentMatch();
      return;
    }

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

    multiState.pollTimer = window.setInterval(pollMultiStatus, 1000);

    const queueBody = {
      playerId,
      displayName: getSelfDisplayName(),
      queueType: multiQueueType,
      rankedProfile: getLocalRankedProfile(),
    };

    let data = null;
    let isStaticSite = false;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (multiState.status !== "waiting" || currentScreen !== "multi") return;
      try {
        const res = await window.fetch(`${RENDER_API_BASE}/api/multi/queue`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(queueBody),
        });
        const ct = (res.headers && res.headers.get && res.headers.get("content-type")) || "";
        if (res.ok && ct.includes("application/json")) {
          data = await res.json();
          break;
        }
        if (ct.includes("text/html") || res.status === 404) {
          isStaticSite = true;
          break;
        }
      } catch (_err) {
        data = null;
      }
      if (attempt === 0 && multiStatusTitle) {
        multiStatusTitle.textContent = "Render 서버 깨우는 중...";
        if (multiStatusDesc) {
          multiStatusDesc.textContent = "무료 서버가 절전 상태일 때 최초 연결에 시간이 걸릴 수 있습니다.";
        }
      }
      await new Promise((r) => window.setTimeout(r, 2500));
    }

    if (multiState.status !== "waiting" || currentScreen !== "multi") return;

    if (!data) {
      cleanupMultiNetwork();
      const localProfile = getLocalRankedProfile();
      multiState.rankedProfile = localProfile;
      renderTierPill(localProfile, multiQueueType);

      if (multiStatusTitle) {
        multiStatusTitle.textContent = isStaticSite
          ? "Render 웹 서비스 미연결"
          : "서버 오프라인";
      }
      if (multiStatusDesc) {
        multiStatusDesc.innerHTML =
          "실제 상대 매칭 서버에 연결되지 않았습니다.<br />아래 'AI랑 같이 하기' 버튼으로 바로 대결할 수 있습니다.";
      }
      return;
    }

    if (multiStatusTitle) {
      multiStatusTitle.textContent =
        multiQueueType === "ranked" ? "랭킹전 상대를 찾는 중..." : "일반전 상대를 찾는 중...";
    }
    if (multiStatusDesc) {
      multiStatusDesc.innerHTML =
        "하트 3개로 1대1 대결을 진행합니다.<br />실제 상대 매칭을 기다리거나 아래 버튼으로 AI와 바로 대결할 수 있습니다.";
    }
    if (data.rankedProfile) {
      const merged = mergeRankedProfiles(getLocalRankedProfile(), data.rankedProfile);
      multiState.rankedProfile = merged;
      saveLocalRankedProfile(merged);
      renderTierPill(merged, multiQueueType);
    }
    if (data.status === "matched" && data.match) {
      handleMultiMatchSnapshot(data.match);
    }
  }

  const gameEngine =
    GameEngineCtor && gameCanvas
      ? new GameEngineCtor({
          canvas: gameCanvas,
          bgmAudio,
          keyBindings: customKeyBindings,
          skinId: economyState.equippedSkin,
          onHudUpdate: ({ score, bestScore: nextBest, combo, lives, maxLives, remainingMs, coinsEarned }) => {
            if (gameHudScore) gameHudScore.textContent = score.toLocaleString();
            if (gameHudBest) gameHudBest.textContent = nextBest.toLocaleString();
            if (gameHudCombo) gameHudCombo.textContent = `${combo} COMBO`;
            if (gameHudLives) gameHudLives.textContent = formatLives(lives, maxLives);
            if (gameHudCoins && Number.isFinite(coinsEarned)) {
              gameHudCoins.textContent = `+${coinsEarned}`;
            }
            if (activeMode === "multi" && gameHudTimer && remainingMs !== null) {
              gameHudTimer.textContent = formatTimerMs(remainingMs);
            }
          },
          onBestScore: (nextBest) => {
            if (activeMode === "multi") return;
            bestScore = nextBest;
            saveBestScore(bestScore);
          },
          onGameOver: ({ score, bestScore: finalBest, isNewBest, maxCombo, hits, elapsedMs, bossesCleared }) => {
            if (activeMode === "multi") {
              syncMultiStateToServer({ lives: 0, score, combo: 0, maxCombo, hits }, true);
              return;
            }
            if (finalBest > bestScore) {
              bestScore = finalBest;
              saveBestScore(bestScore);
            }
            const earnedCoins = awardCoinsForRun(
              { elapsedMs, hits, bossesCleared },
              currentRunId
            );
            updateResultCoinDisplay(earnedCoins);
            if (gameResultNewBest) gameResultNewBest.hidden = !isNewBest;
            if (gameResultTierBox) gameResultTierBox.hidden = true;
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
    pendingGameStart = true;
    currentRunId = `single_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    if (gameResultOverlay) gameResultOverlay.hidden = true;
    hideTierPromotionOverlay();
    showScreen("game");
    pendingGameStart = false;
    syncBgmForScreen("game", { restartGame: true });
    if (typeof gameEngine.setSkin === "function") {
      gameEngine.setSkin(economyState.equippedSkin);
    }
    gameEngine.start({ bestScore, maxLives: 5, isMultiplayer: false });
  }

  function exitGameToPlay() {
    if (gameEngine) gameEngine.stop();
    hideTierPromotionOverlay();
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
      hideTierPromotionOverlay();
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
    syncBgmForScreen(nextName);

    if (nextName === "play") {
      refreshPlayRank();
    } else if (nextName === "ranked") {
      refreshRankedProfile();
    } else if (nextName === "store") {
      refreshEconomyProfile();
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
    if (currentScreen === "multi-mode") {
      showScreen("mode");
      return;
    }
    if (currentScreen === "ranked") {
      showScreen("multi-mode");
      return;
    }
    if (currentScreen === "multi") {
      sendMultiLeave(false);
      showScreen(multiQueueType === "ranked" ? "ranked" : "multi-mode");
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
    modeSingleBtn.addEventListener("click", () => {
      if (singleAudioFileInput) {
        singleAudioFileInput.value = "";
        singleAudioFileInput.click();
      }
    });
  }

  if (singleAudioFileInput) {
    singleAudioFileInput.addEventListener("change", () => {
      const [file] = singleAudioFileInput.files || [];
      useSelectedGameAudio(file);
    });
  }

  if (modeDefaultSongBtn) {
    modeDefaultSongBtn.addEventListener("click", () => {
      useDefaultGameAudio();
      startEndlessGame();
    });
  }

  if (modeMultiBtn) {
    modeMultiBtn.addEventListener("click", () => {
      ensureBgmPlaying();
      showScreen("multi-mode");
    });
  }

  if (multiRankedBtn) {
    multiRankedBtn.addEventListener("click", () => {
      ensureBgmPlaying();
      openRankedScreen();
    });
  }

  if (rankedStartMatchBtn) {
    rankedStartMatchBtn.addEventListener("click", () => {
      ensureBgmPlaying();
      startMultiMatchmaking("ranked");
    });
  }

  if (multiCasualBtn) {
    multiCasualBtn.addEventListener("click", () => {
      startMultiMatchmaking("casual");
    });
  }

  if (multiCancelBtn) {
    multiCancelBtn.addEventListener("click", () => {
      sendMultiLeave(false);
      showScreen(multiQueueType === "ranked" ? "ranked" : "multi-mode");
    });
  }

  if (multiAiBtn) {
    multiAiBtn.addEventListener("click", startAiOpponentMatch);
  }

  if (multiAbortBtn) {
    multiAbortBtn.addEventListener("click", () => {
      sendMultiLeave(false);
      showScreen(multiQueueType === "ranked" ? "ranked" : "multi-mode");
    });
  }

  if (tierPromoConfirmBtn) {
    tierPromoConfirmBtn.addEventListener("click", hideTierPromotionOverlay);
  }

  if (gameExitBtn) {
    gameExitBtn.addEventListener("click", exitGameToPlay);
  }

  if (gameRetryBtn) {
    gameRetryBtn.addEventListener("click", () => {
      if (activeMode === "multi") {
        startMultiMatchmaking(multiQueueType);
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

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pauseAudioWhenWindowInactive();
    else resumeAudioWhenWindowActive();
  });
  window.addEventListener("blur", pauseAudioWhenWindowInactive);
  window.addEventListener("focus", () => {
    if (!document.hidden) resumeAudioWhenWindowActive();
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
  renderStoreItems();
  refreshEconomyProfile();
  renderKeyBindings();
  updateSoundButtons();
  ensureBgmPlaying();
  unlockBgmOnFirstGesture();
  history.replaceState({ screen: "main" }, "", "#main");

  // Wake Render backend early & sync any existing local best score on startup
  if (typeof window.fetch === "function") {
    window.fetch(`${RENDER_API_BASE}/api/health`, { cache: "no-store" }).catch(() => {});
  }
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
      renderStoreItems,
      getCoins: () => economyState.coins,
      getEquippedSkin: () => economyState.equippedSkin,
      getGridElement: () => storeGrid,
    },
    rank: {
      refresh: refreshPlayRank,
      submitScore: submitScoreToRender,
      getPlayerId: () => playerId,
      getApiBase: () => RENDER_API_BASE,
      openRankedScreen,
      previewPromotion: (fromTier = "bronze", toTier = "silver") => {
        const fromInfo = LOCAL_TIERS.find((t) => t.key === fromTier) || null;
        const toInfo = LOCAL_TIERS.find((t) => t.key === toTier) || LOCAL_TIERS[1];
        showTierPromotionAnimation({
          justPlaced: !fromInfo,
          rpDelta: 45,
          before: fromInfo
            ? { tier: fromInfo.key, tierName: fromInfo.name, tierImage: fromInfo.image }
            : { tier: null, tierName: "배치고사", tierImage: "" },
          after: {
            tier: toInfo.key,
            tierName: toInfo.name,
            tierImage: toInfo.image,
            rp: Math.max(toInfo.minRp, 1000),
          },
        });
      },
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
