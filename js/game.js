(() => {
  const SHAPE_TYPES = ["circle", "triangle", "diamond", "pentagon"];
  const MAX_LIVES = 5;
  const NOTES_PER_BOSS = 14;
  const HOLD_NOTE_PROBABILITY = 0.42;
  const CURVED_HOLD_CHANCE = 0.34;
  const TWOCURVE_HOLD_CHANCE = 0.28;
  const MAX_NON_HOLD_STREAK = 3;
  const DUAL_NOTE_PROBABILITY = 0.24; // Chance to spawn 1 left-side (0|1) + 1 right-side (2|3) note together
  const SYNCOPATED_NOTE_PROBABILITY = 0.42; // Add a short off-beat tap between regular waves
  const SPEED_RAMP_DURATION_MS = 120000;
  const MAX_SPEED_MULTIPLIER = 1.72;

  // Judgment image slots: fill `src` here or call `SEPlay.game.setJudgmentImages({ PERFECT, GOOD, MISS, REMOVE })`
  const DEFAULT_JUDGMENT_ASSETS = {
    PERFECT: { src: "./assets/judgment-perfect.png", fallbackText: "PERFECT", color: "#d49b1a", scale: 1.0 },
    GOOD: { src: "./assets/judgment-good.png", fallbackText: "GOOD", color: "#2e9d48", scale: 0.96 },
    MISS: { src: "./assets/judgment-miss.png", fallbackText: "MISS", color: "#eb2f20", scale: 0.96 },
    REMOVE: { src: "./assets/judgment-remove.png", fallbackText: "REMOVE!", color: "#2f5793", scale: 1.0 },
  };

  const SKIN_PALETTES = {
    "classic-se": {
      id: "classic-se",
      name: "클래식 SE",
      rarity: "common",
      isMetallic: false,
      shapes: {
        circle: { fill: "#c5e0b4", outline: "#89bc6f" },
        triangle: { fill: "#9dc3e6", outline: "#639cd3" },
        diamond: { fill: "#ffe699", outline: "#dfb842" },
        pentagon: { fill: "#ff6161", outline: "#dc3d3d" },
      },
      starStops: ["#ff6b6b", "#f89c7f", "#face93", "#eae4a5", "#bedabf", "#9dc3e6"],
    },
    "metal-se": {
      id: "metal-se",
      name: "메탈 SE",
      rarity: "rare",
      isMetallic: true,
      shapes: {
        circle: {
          fill: "#a6985c",
          outline: "#6e6233",
          grad: ["#e6dca6", "#a6985c", "#6c6030"],
          src: "./assets/skin-metal-circle.png",
        },
        triangle: {
          fill: "#8b887e",
          outline: "#54524b",
          grad: ["#dad8d2", "#8b887e", "#56534b"],
          src: "./assets/skin-metal-triangle.png",
        },
        diamond: {
          fill: "#d99d4e",
          outline: "#915f1e",
          grad: ["#fae0aa", "#d99d4e", "#9a6621"],
          src: "./assets/skin-metal-diamond.png",
        },
        pentagon: {
          fill: "#db4031",
          outline: "#8c1e14",
          grad: ["#ff9d8f", "#db4031", "#922116"],
          src: "./assets/skin-metal-pentagon.png",
        },
      },
      starSrc: "./assets/skin-metal-star.png",
      starStops: ["#e8592d", "#eaa858", "#d6b868", "#949272"],
    },
  };

  function preloadSkinSprites() {
    if (typeof Image !== "function") return;
    Object.values(SKIN_PALETTES).forEach((skin) => {
      if (!skin.isMetallic) return;
      skin._sprites = {};
      const loadEntry = (key, src) => {
        if (!src) return;
        const entry = { image: new Image(), loaded: false };
        entry.image.onload = () => {
          entry.loaded = true;
        };
        entry.image.src = src;
        skin._sprites[key] = entry;
      };
      Object.entries(skin.shapes).forEach(([shapeKey, cfg]) => loadEntry(shapeKey, cfg.src));
      if (skin.starSrc) loadEntry("star", skin.starSrc);
    });
  }
  preloadSkinSprites();

  function getSkinPalette(skinId) {
    return SKIN_PALETTES[skinId] || SKIN_PALETTES["classic-se"];
  }

  function calculateCoinsEarned({ elapsedMs = 0, hits = 0, bossesCleared = 0 } = {}) {
    const sec = Math.max(0, Number(elapsedMs) || 0) / 1000;
    const h = Math.max(0, Number(hits) || 0);
    const bosses = Math.max(0, Number(bossesCleared) || 0);
    if (sec < 2 && h === 0) return 0;

    let timeCoins = 0;
    if (sec <= 30) {
      timeCoins = sec * 0.45;
    } else if (sec <= 90) {
      timeCoins = 30 * 0.45 + (sec - 30) * 0.6;
    } else {
      timeCoins = 30 * 0.45 + 60 * 0.6 + (sec - 90) * 0.85;
    }
    const bonus = Math.floor(h / 12) + bosses * 3;
    return Math.max(4, Math.floor(timeCoins + bonus));
  }

  const SHAPE_PALETTE = SKIN_PALETTES["classic-se"].shapes;

  const DEFAULT_LANE_KEYS = ["KeyD", "KeyF", "KeyJ", "KeyK"];

  const ARROW_LANE_FALLBACK = {
    ArrowLeft: 0,
    ArrowDown: 1,
    ArrowUp: 2,
    ArrowRight: 3,
  };

  function formatKeyLabel(code) {
    if (!code) return "?";
    if (code.startsWith("Key")) return code.slice(3).toUpperCase();
    if (code.startsWith("Digit")) return code.slice(5);
    if (code.startsWith("Numpad")) return `N${code.slice(6)}`;
    if (code === "Space") return "SPACE";
    if (code === "ArrowLeft") return "←";
    if (code === "ArrowDown") return "↓";
    if (code === "ArrowUp") return "↑";
    if (code === "ArrowRight") return "→";
    if (code === "Semicolon") return ";";
    if (code === "Comma") return ",";
    if (code === "Period") return ".";
    if (code === "Slash") return "/";
    return code.slice(0, 6).toUpperCase();
  }

  function createSeededRng(seed) {
    let a = (Number(seed) || 1) >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ==================== LIGHTWEIGHT WEB AUDIO SFX ====================
  class SoundEngine {
    constructor(bgmAudio = null) {
      this.ctx = null;
      this.bgmAudio = bgmAudio;
      this.enabled = true;
    }

    unlock() {
      if (!this.enabled) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        if (!this.ctx) {
          this.ctx = new AudioCtx();
        }
        if (this.ctx.state === "suspended") {
          this.ctx.resume().catch(() => {});
        }
      }
    }

    startBgm() {
      if (!this.bgmAudio) return;
      this.bgmAudio.loop = true;
      this.bgmAudio.volume = 0.72;
      this.bgmAudio.muted = !this.enabled;
      if (!this.bgmAudio.paused) return;
      try {
        const p = this.bgmAudio.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } catch (_err) {
        // Ignore autoplay restrictions before first user gesture
      }
    }

    stopBgm() {
      if (!this.bgmAudio) return;
      try {
        this.bgmAudio.pause();
        this.bgmAudio.currentTime = 0;
      } catch (_err) {
        // Ignore media reset errors
      }
    }

    setEnabled(val) {
      this.enabled = Boolean(val);
      if (this.bgmAudio) {
        this.bgmAudio.muted = !this.enabled;
      }
    }

    playTone(freq, durationSec, type = "sine", gainVal = 0.08) {
      if (!this.enabled || !this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(gainVal, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + durationSec);
      } catch (_err) {
        // Ignore audio scheduling errors
      }
    }

    playHit(combo) {
      const pitch = Math.min(880, 440 + combo * 14);
      this.playTone(pitch, 0.085, "sine", 0.09);
    }

    playHoldStart(combo) {
      const pitch = Math.min(760, 390 + combo * 10);
      this.playTone(pitch, 0.11, "triangle", 0.085);
    }

    playHoldRelease(combo) {
      const base = Math.min(920, 480 + combo * 14);
      this.playTone(base, 0.08, "sine", 0.09);
      window.setTimeout(() => this.playTone(base * 1.25, 0.11, "sine", 0.095), 45);
    }

    playMiss() {
      this.playTone(190, 0.14, "sawtooth", 0.055);
    }

    playBossTap(tapCount, requiredTaps) {
      const ratio = tapCount / Math.max(1, requiredTaps);
      this.playTone(380 + ratio * 460, 0.07, "triangle", 0.085);
    }

    playBossClear() {
      this.playTone(587.33, 0.11, "sine", 0.095);
      window.setTimeout(() => this.playTone(783.99, 0.13, "sine", 0.095), 70);
      window.setTimeout(() => this.playTone(1046.5, 0.18, "sine", 0.1), 140);
    }
  }

  // ==================== SHAPE PATH GEOMETRY ====================
  function tracePolygon(ctx, cx, cy, radius, sides, rotationOffset) {
    for (let i = 0; i < sides; i += 1) {
      const angle = rotationOffset + (i * Math.PI * 2) / sides;
      const px = cx + Math.cos(angle) * radius;
      const py = cy + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function traceStar(ctx, cx, cy, outerR, innerR) {
    const spikes = 5;
    for (let i = 0; i < spikes * 2; i += 1) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = -Math.PI / 2 + (i * Math.PI) / spikes;
      const px = cx + Math.cos(angle) * r;
      const py = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function traceHollowShape(ctx, type, cx, cy, radius) {
    ctx.beginPath();
    if (type === "circle") {
      ctx.arc(cx, cy, radius, 0, Math.PI * 2, false);
      ctx.arc(cx, cy, radius * 0.56, 0, Math.PI * 2, true);
      return;
    }

    if (type === "triangle") {
      tracePolygon(ctx, cx, cy + radius * 0.12, radius * 1.06, 3, -Math.PI / 2);
      const innerR = radius * 0.52;
      for (let i = 3; i >= 0; i -= 1) {
        const angle = -Math.PI / 2 + (i * Math.PI * 2) / 3;
        const px = cx + Math.cos(angle) * innerR;
        const py = cy + radius * 0.12 + Math.sin(angle) * innerR;
        if (i === 3) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      return;
    }

    if (type === "diamond") {
      tracePolygon(ctx, cx, cy, radius * 1.02, 4, -Math.PI / 2);
      tracePolygon(ctx, cx, cy, radius * 0.48, 4, -Math.PI / 2);
      return;
    }

    if (type === "pentagon") {
      tracePolygon(ctx, cx, cy + radius * 0.04, radius * 1.02, 5, -Math.PI / 2);
      tracePolygon(ctx, cx, cy + radius * 0.04, radius * 0.62, 5, -Math.PI / 2);
      return;
    }

    if (type === "star") {
      traceStar(ctx, cx, cy, radius * 1.06, radius * 0.44);
      traceStar(ctx, cx, cy, radius * 0.55, radius * 0.23);
    }
  }

  function drawFilledShape(ctx, type, cx, cy, radius, alpha = 1, skinId = "classic-se") {
    const skin = getSkinPalette(skinId);
    const sprite = skin._sprites && skin._sprites[type];
    if (sprite && sprite.loaded && sprite.image.naturalWidth > 0) {
      const targetSize = radius * 2.12;
      const aspect = sprite.image.naturalWidth / Math.max(1, sprite.image.naturalHeight);
      const drawW = aspect >= 1 ? targetSize : targetSize * aspect;
      const drawH = aspect >= 1 ? targetSize / aspect : targetSize;
      const offsetY = type === "triangle" ? radius * 0.06 : 0;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprite.image, cx - drawW / 2, cy + offsetY - drawH / 2, drawW, drawH);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    traceHollowShape(ctx, type, cx, cy, radius);

    if (type === "star") {
      const grad = ctx.createLinearGradient(cx - radius * 0.4, cy - radius, cx + radius * 0.4, cy + radius);
      const stops = skin.starStops || SKIN_PALETTES["classic-se"].starStops;
      stops.forEach((color, idx) => {
        grad.addColorStop(idx / Math.max(1, stops.length - 1), color);
      });
      ctx.fillStyle = grad;
    } else if (skin.isMetallic && skin.shapes[type] && skin.shapes[type].grad) {
      const [c0, c1, c2] = skin.shapes[type].grad;
      const grad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
      grad.addColorStop(0.0, c0);
      grad.addColorStop(0.45, c1);
      grad.addColorStop(0.7, c2);
      grad.addColorStop(1.0, c0);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = skin.shapes[type].fill;
    }

    ctx.fill("evenodd");
    if (skin.isMetallic) {
      ctx.lineWidth = Math.max(1.8, radius * 0.08);
      ctx.lineJoin = "round";
      ctx.strokeStyle =
        type === "star" ? "rgba(255, 255, 255, 0.85)" : skin.shapes[type].outline;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawShapeOutline(ctx, type, cx, cy, radius, alpha = 1, scale = 1, skinId = "classic-se") {
    const skin = getSkinPalette(skinId);
    const palette = skin.shapes[type];
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);

    traceHollowShape(ctx, type, cx, cy, radius);
    ctx.fillStyle = palette.fill;
    ctx.globalAlpha = alpha * (skin.isMetallic ? 0.18 : 0.12);
    ctx.fill("evenodd");

    ctx.globalAlpha = alpha;
    ctx.lineWidth = skin.isMetallic ? 3.5 : 3;
    ctx.lineJoin = "round";
    ctx.strokeStyle = palette.outline;
    ctx.stroke();
    ctx.restore();
  }

  // ==================== ENDLESS DIFFICULTY CURVE ====================
  function getEndlessTimings(elapsedMs) {
    // Accelerate smoothly as the run gets longer, capped at MAX_SPEED_MULTIPLIER
    const intensity = Math.min(1, Math.max(0, elapsedMs / SPEED_RAMP_DURATION_MS));
    const speedMultiplier = Math.min(
      MAX_SPEED_MULTIPLIER,
      1 + (MAX_SPEED_MULTIPLIER - 1) * intensity
    );

    return {
      intensity,
      speedMultiplier,
      fallToPauseMs: Math.max(235, Math.round(465 / speedMultiplier)),
      pauseMs: 0,
      dashMs: Math.max(260, Math.round(505 / speedMultiplier)),
      hitWindowMs: Math.max(195, Math.round(265 - 60 * intensity)),
      spawnIntervalMs: Math.max(415, Math.round(820 / speedMultiplier)),
    };
  }

  // ==================== ENDLESS RHYTHM GAME ENGINE ====================
  class EndlessRhythmGame {
    constructor({
      canvas,
      bgmAudio = null,
      judgmentImages = null,
      keyBindings = null,
      skinId = "classic-se",
      onHudUpdate,
      onBestScore,
      onGameOver,
    }) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.onHudUpdate = onHudUpdate;
      this.onBestScore = onBestScore;
      this.onGameOver = onGameOver;
      this.sound = new SoundEngine(bgmAudio);

      this.skinId = getSkinPalette(skinId).id;
      this.bgImage = null;
      this.judgmentAssets = {};
      this.initJudgmentAssets(judgmentImages);
      this.laneKeys = [...DEFAULT_LANE_KEYS];
      this.laneKeyMap = {};
      this.setKeyBindings(keyBindings);
      this.rafId = 0;
      this.running = false;
      this.startPerf = 0;

      this.notes = [];
      this.bosses = [];
      this.ripples = [];
      this.feedbacks = [];
      this.heldKeys = new Set();
      this.activePointers = new Map();

      this.nextSpawnAt = 0;
      this.nextOffbeatAt = 0;
      this.notesSinceBoss = 0;
      this.nonHoldStreak = 0;
      this.lastLane = -1;

      this.score = 0;
      this.bestScore = 0;
      this.isNewBest = false;
      this.combo = 0;
      this.maxCombo = 0;
      this.hits = 0;
      this.bossesCleared = 0;
      this.lastElapsedMs = 0;
      this.maxLives = MAX_LIVES;
      this.lives = MAX_LIVES;
      this.isMultiplayer = false;
      this.maxDurationMs = 0;
      this.rng = null;
      this.onStateChange = null;
      this.onTimeUp = null;
      this.lastTimeEmitAt = 0;

      this.width = 0;
      this.height = 0;
      this.dpr = 1;

      this.handleResize = this.resize.bind(this);
      this.handlePointerDown = this.onPointerDown.bind(this);
      this.handlePointerMove = this.onPointerMove.bind(this);
      this.handlePointerUp = this.onPointerUp.bind(this);
      this.handleKeyDown = this.onKeyDown.bind(this);
      this.handleKeyUp = this.onKeyUp.bind(this);
      this.handleBlur = this.onBlur.bind(this);
    }

    setBackgroundImage(url) {
      if (!url) {
        this.bgImage = null;
        return;
      }
      const img = new Image();
      img.onload = () => {
        this.bgImage = img;
      };
      img.src = url;
    }

    initJudgmentAssets(customMap = null) {
      this.judgmentAssets = {};
      Object.entries(DEFAULT_JUDGMENT_ASSETS).forEach(([key, config]) => {
        this.setJudgmentAsset(key, config);
      });
      if (customMap && typeof customMap === "object") {
        this.setJudgmentImages(customMap);
      }
    }

    setJudgmentAsset(key, configOrUrl) {
      const normalizedKey = String(key || "").trim().toUpperCase();
      if (!normalizedKey) return;
      const base = this.judgmentAssets[normalizedKey] || {
        src: "",
        fallbackText: normalizedKey,
        color: "#1f4f8e",
        scale: 1,
      };
      const next =
        typeof configOrUrl === "string"
          ? { ...base, src: configOrUrl.trim() }
          : { ...base, ...(configOrUrl || {}) };

      const entry = {
        src: next.src || "",
        fallbackText: next.fallbackText || normalizedKey,
        color: next.color || "#1f4f8e",
        scale: Number.isFinite(next.scale) && next.scale > 0 ? next.scale : 1,
        image: null,
        loaded: false,
      };

      if (entry.src) {
        const img = new Image();
        img.onload = () => {
          entry.loaded = true;
        };
        img.onerror = () => {
          entry.loaded = false;
        };
        img.src = entry.src;
        entry.image = img;
      }

      this.judgmentAssets[normalizedKey] = entry;
    }

    setJudgmentImages(imageMap) {
      if (!imageMap || typeof imageMap !== "object") return;
      Object.entries(imageMap).forEach(([key, val]) => {
        this.setJudgmentAsset(key, val);
      });
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = Math.max(320, rect.width || window.innerWidth);
      this.height = Math.max(480, rect.height || window.innerHeight);
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
    }

    getLayoutMetrics() {
      const w = this.width;
      const h = this.height;
      const playWidth = Math.min(w * 0.88, 600);
      const playLeft = (w - playWidth) / 2;
      const shapeRadius = Math.max(24, Math.min(playWidth / 10.5, h * 0.048, 44));
      const bossRadius = Math.max(54, Math.min(w * 0.14, h * 0.105, 86));
      const pauseY = h * 0.56;
      const targetY = h * 0.82;

      const laneX = [0, 1, 2, 3].map(
        (lane) => playLeft + playWidth * ((lane + 0.5) / 4)
      );

      return {
        w,
        h,
        centerX: w * 0.5,
        playLeft,
        playWidth,
        shapeRadius,
        bossRadius,
        pauseY,
        targetY,
        laneX,
      };
    }

    setKeyBindings(keys = null) {
      const next = [...DEFAULT_LANE_KEYS];
      if (Array.isArray(keys)) {
        for (let i = 0; i < 4; i += 1) {
          if (typeof keys[i] === "string" && keys[i].trim()) {
            next[i] = keys[i].trim();
          }
        }
      }
      this.laneKeys = next;
      const map = {};
      next.forEach((code, lane) => {
        map[code] = lane;
      });
      Object.entries(ARROW_LANE_FALLBACK).forEach(([arrowCode, lane]) => {
        if (map[arrowCode] === undefined) {
          map[arrowCode] = lane;
        }
      });
      this.laneKeyMap = map;
    }

    random() {
      return this.rng ? this.rng() : Math.random();
    }

    start(startConfig = 0) {
      this.stop();
      this.sound.unlock();
      this.sound.startBgm();

      const opts =
        typeof startConfig === "object" && startConfig !== null
          ? startConfig
          : { bestScore: startConfig };

      this.notes = [];
      this.bosses = [];
      this.ripples = [];
      this.feedbacks = [];
      this.heldKeys.clear();
      this.activePointers.clear();

      this.nextSpawnAt = 600;
      this.nextOffbeatAt = 0;
      this.notesSinceBoss = 0;
      this.nonHoldStreak = 0;
      this.lastLane = -1;

      this.isMultiplayer = Boolean(opts.isMultiplayer);
      this.maxLives = Math.max(1, Number(opts.maxLives) || MAX_LIVES);
      this.maxDurationMs = Math.max(0, Number(opts.maxDurationMs) || 0);
      this.rng = Number.isFinite(opts.seed) ? createSeededRng(opts.seed) : null;
      this.onStateChange = typeof opts.onStateChange === "function" ? opts.onStateChange : null;
      this.onTimeUp = typeof opts.onTimeUp === "function" ? opts.onTimeUp : null;
      this.lastTimeEmitAt = 0;

      this.score = 0;
      this.bestScore = Math.max(0, Number(opts.bestScore) || 0);
      this.isNewBest = false;
      this.combo = 0;
      this.maxCombo = 0;
      this.hits = 0;
      this.bossesCleared = 0;
      this.lastElapsedMs = 0;
      this.lives = this.maxLives;

      this.resize();
      window.addEventListener("resize", this.handleResize);
      this.canvas.addEventListener("pointerdown", this.handlePointerDown);
      window.addEventListener("pointermove", this.handlePointerMove);
      window.addEventListener("pointerup", this.handlePointerUp);
      window.addEventListener("pointercancel", this.handlePointerUp);
      window.addEventListener("keydown", this.handleKeyDown);
      window.addEventListener("keyup", this.handleKeyUp);
      window.addEventListener("blur", this.handleBlur);

      this.running = true;
      this.startPerf = performance.now();
      this.emitHud(0);

      const loop = (now) => {
        if (!this.running) return;
        const elapsed = now - this.startPerf;
        this.lastElapsedMs = elapsed;
        this.tick(elapsed);
        if (!this.running) return;
        if (elapsed - this.lastTimeEmitAt >= 250) {
          this.lastTimeEmitAt = elapsed;
          this.emitHud(elapsed, false);
        }
        this.render(elapsed);
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
    }

    stop() {
      this.running = false;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
      this.heldKeys.clear();
      this.activePointers.clear();
      window.removeEventListener("resize", this.handleResize);
      this.canvas.removeEventListener("pointerdown", this.handlePointerDown);
      window.removeEventListener("pointermove", this.handlePointerMove);
      window.removeEventListener("pointerup", this.handlePointerUp);
      window.removeEventListener("pointercancel", this.handlePointerUp);
      window.removeEventListener("keydown", this.handleKeyDown);
      window.removeEventListener("keyup", this.handleKeyUp);
      window.removeEventListener("blur", this.handleBlur);
    }

    setSkin(skinId) {
      this.skinId = getSkinPalette(skinId).id;
    }

    getShapeColors(shape) {
      return getSkinPalette(this.skinId).shapes[shape] || SHAPE_PALETTE[shape];
    }

    getRunStats() {
      const elapsedMs = this.running
        ? Math.max(this.lastElapsedMs, performance.now() - this.startPerf)
        : this.lastElapsedMs;
      return {
        score: this.score,
        bestScore: this.bestScore,
        isNewBest: this.isNewBest,
        maxCombo: this.maxCombo,
        hits: this.hits,
        bossesCleared: this.bossesCleared,
        elapsedMs,
        coinsEarned: calculateCoinsEarned({
          elapsedMs,
          hits: this.hits,
          bossesCleared: this.bossesCleared,
        }),
      };
    }

    addScore(points) {
      this.score += points;
      if (!this.isMultiplayer && this.score > this.bestScore) {
        this.bestScore = this.score;
        this.isNewBest = true;
        if (typeof this.onBestScore === "function") {
          this.onBestScore(this.bestScore);
        }
      }
    }

    emitHud(elapsedMs = null, notifyState = true) {
      const elapsed = elapsedMs !== null ? elapsedMs : this.running ? performance.now() - this.startPerf : this.lastElapsedMs;
      this.lastElapsedMs = Math.max(this.lastElapsedMs, elapsed);
      const remainingMs = this.maxDurationMs > 0 ? Math.max(0, this.maxDurationMs - elapsed) : null;
      const payload = {
        score: this.score,
        bestScore: this.bestScore,
        combo: this.combo,
        lives: this.lives,
        maxLives: this.maxLives,
        hits: this.hits,
        maxCombo: this.maxCombo,
        bossesCleared: this.bossesCleared,
        elapsedMs: elapsed,
        coinsEarned: calculateCoinsEarned({
          elapsedMs: elapsed,
          hits: this.hits,
          bossesCleared: this.bossesCleared,
        }),
        remainingMs,
      };
      if (typeof this.onHudUpdate === "function") {
        this.onHudUpdate(payload);
      }
      if (notifyState && this.onStateChange) {
        this.onStateChange(payload);
      }
    }

    spawnNextWave(elapsed, { offbeat = false } = {}) {
      const timings = getEndlessTimings(elapsed);

      if (!offbeat && this.notesSinceBoss >= NOTES_PER_BOSS) {
        this.notesSinceBoss = 0;
        this.nextOffbeatAt = 0;
        const bossDelay = timings.fallToPauseMs + timings.pauseMs + timings.dashMs + 150;
        const bossStart = elapsed + bossDelay;
        const requiredTaps = 10 + Math.floor(this.random() * 8); // 10..17 random

        this.bosses.push({
          spawnAt: bossStart,
          expiresAt: bossStart + 2500, // 2.5초
          requiredTaps,
          taps: 0,
          lastTapAt: 0,
          state: "waiting", // waiting | active | fading_hit | fading_timeout
          fadeStart: 0,
        });

        this.nextSpawnAt = bossStart + 2500 + 520;
        return;
      }

      // An off-beat is intentionally a quick tap so the player must change
      // lanes while the previous phrase is still in motion.
      const isHold = !offbeat &&
        (this.nonHoldStreak >= MAX_NON_HOLD_STREAK ||
        this.random() < HOLD_NOTE_PROBABILITY);
      this.nonHoldStreak = isHold ? 0 : this.nonHoldStreak + 1;

      let holdKind = "none";
      if (isHold) {
        const kindRoll = this.random();
        if (kindRoll < CURVED_HOLD_CHANCE) {
          holdKind = "curved";
        } else if (kindRoll < CURVED_HOLD_CHANCE + TWOCURVE_HOLD_CHANCE) {
          holdKind = "twocurve";
        } else {
          holdKind = "straight";
        }
      }

      const allowDual = !isHold || holdKind === "straight";
      const isDual = !offbeat && allowDual && this.random() < DUAL_NOTE_PROBABILITY;
      let lanes;
      let lanePath = null;
      let bendRatio = 0;
      let bendEndRatio = 0;

      if (holdKind === "curved") {
        // Smooth curve across 2 or max 3 lanes (e.g., 1->2->3, 4->3->2, 1->2->1)
        const span = this.random() < 0.62 ? 3 : 2;
        if (span === 3) {
          const arcRoll = this.random();
          if (arcRoll < 0.78) {
            const start = Math.floor(this.random() * 2); // 0 or 1
            const goRight = this.random() < 0.5;
            lanePath = goRight ? [start, start + 1, start + 2] : [start + 2, start + 1, start];
          } else {
            const start = Math.floor(this.random() * 4);
            const mid = start === 0 ? 1 : start === 3 ? 2 : this.random() < 0.5 ? start + 1 : start - 1;
            lanePath = [start, mid, start];
          }
        } else {
          const start = Math.floor(this.random() * 4);
          const next = start === 0 ? 1 : start === 3 ? 2 : this.random() < 0.5 ? start + 1 : start - 1;
          lanePath = [start, next];
        }
        this.lastLane = lanePath[lanePath.length - 1];
        lanes = [{ lane: lanePath[0], spawnOffsetXFactor: 0 }];
      } else if (holdKind === "twocurve") {
        // Straight -> one crisp single bend to adjacent lane -> either quick release or short hold
        let start = Math.floor(this.random() * 4);
        if (start === this.lastLane && this.random() < 0.5) {
          start = (start + 1 + Math.floor(this.random() * 3)) % 4;
        }
        const dir = start === 0 ? 1 : start === 3 ? -1 : this.random() < 0.5 ? -1 : 1;
        const end = start + dir;
        lanePath = [start, end];
        this.lastLane = end;
        lanes = [{ lane: start, spawnOffsetXFactor: 0 }];
      } else if (isDual) {
        const leftLane = Math.floor(this.random() * 2); // 0 or 1
        const rightLane = 2 + Math.floor(this.random() * 2); // 2 or 3
        lanes = [
          { lane: leftLane, spawnOffsetXFactor: -0.88 },
          { lane: rightLane, spawnOffsetXFactor: 0.88 },
        ];
        this.lastLane = rightLane;
      } else {
        let lane = Math.floor(this.random() * 4);
        if (lane === this.lastLane && (offbeat || this.random() < 0.65)) {
          lane = (lane + 1 + Math.floor(this.random() * 3)) % 4;
        }
        this.lastLane = lane;
        lanes = [{ lane, spawnOffsetXFactor: 0 }];
      }

      const pauseStart = elapsed + timings.fallToPauseMs;
      const dashStart = pauseStart + timings.pauseMs;
      const alignAt = dashStart + timings.dashMs;

      let holdDurationMs = 0;
      if (holdKind === "curved") {
        const isThreeLane = lanePath.length >= 3;
        holdDurationMs = isThreeLane
          ? Math.max(580, Math.round((860 + this.random() * 240) / (1 + 0.35 * timings.intensity)))
          : Math.max(460, Math.round((680 + this.random() * 200) / (1 + 0.38 * timings.intensity)));
      } else if (holdKind === "twocurve") {
        const quickReleaseAfterBend = this.random() < 0.5;
        if (quickReleaseAfterBend) {
          bendRatio = 0.52;
          bendEndRatio = 0.72;
          holdDurationMs = Math.max(
            430,
            Math.round((620 + this.random() * 140) / (1 + 0.38 * timings.intensity))
          );
        } else {
          bendRatio = 0.28;
          bendEndRatio = 0.42;
          holdDurationMs = Math.max(
            600,
            Math.round((860 + this.random() * 220) / (1 + 0.35 * timings.intensity))
          );
        }
      } else if (isHold) {
        holdDurationMs = Math.max(
          380,
          Math.round((640 + this.random() * 260) / (1 + 0.45 * timings.intensity))
        );
      }

      const releaseAt = alignAt + holdDurationMs;
      const releaseEarlyWindowMs = isHold ? Math.max(255, timings.hitWindowMs + 50) : 0;
      const releaseLateWindowMs = isHold ? Math.max(295, timings.hitWindowMs + 90) : 0;

      for (let idx = 0; idx < lanes.length; idx += 1) {
        const { lane, spawnOffsetXFactor } = lanes[idx];
        const notePath = lanePath ? [...lanePath] : [lane];
        const shape = SHAPE_TYPES[Math.floor(this.random() * SHAPE_TYPES.length)];
        this.notes.push({
          shape,
          lane,
          endLane: notePath[notePath.length - 1],
          lanePath: notePath,
          holdKind,
          bendRatio,
          bendEndRatio,
          spawnOffsetXFactor,
          isHold,
          holdDurationMs,
          releaseAt,
          releaseEarlyWindowMs,
          releaseLateWindowMs,
          spawnAt: elapsed,
          fallToPauseMs: timings.fallToPauseMs,
          pauseMs: timings.pauseMs,
          dashMs: timings.dashMs,
          hitWindowMs: timings.hitWindowMs,
          pauseStart,
          dashStart,
          alignAt,
          state: "active", // active | holding | fading_hit | missed
          holdStartAt: 0,
          holdInput: null,
          holdMissedAt: 0,
          lastHoldPulseAt: 0,
          fadeStart: 0,
          outlineFadeStart: 0,
        });
      }

      const extraHoldGap =
        holdKind === "curved" || holdKind === "twocurve"
          ? holdDurationMs + 260
          : Math.round(holdDurationMs * 0.85);
      if (!offbeat) {
        this.notesSinceBoss += 1;
        const regularGap =
          timings.spawnIntervalMs +
          extraHoldGap +
          (isDual ? Math.round(timings.spawnIntervalMs * 0.2) : 0);
        this.nextSpawnAt = elapsed + regularGap;

        // Schedule the extra tap roughly halfway to the next phrase. It is
        // only introduced after the opening so the rhythm ramps in naturally.
        const canSyncopate = elapsed >= 7000 && this.random() < SYNCOPATED_NOTE_PROBABILITY;
        this.nextOffbeatAt = canSyncopate
          ? elapsed + Math.max(340, Math.round(regularGap * 0.46))
          : 0;
      }
    }

    triggerJudgment(type, x, y, elapsed = null, options = {}) {
      const now = elapsed !== null ? elapsed : performance.now() - this.startPerf;
      const key = String(type || "").trim().toUpperCase();
      const asset = this.judgmentAssets[key];
      this.feedbacks.push({
        type: key,
        x,
        y,
        text: options.text || (asset ? asset.fallbackText : key),
        color: options.color || (asset ? asset.color : "#1f4f8e"),
        createdAt: now,
      });
    }

    removeActiveNotes(predicate = null) {
      if (!this.running && this.notes.length === 0) return 0;
      const elapsed = performance.now() - this.startPerf;
      const metrics = this.getLayoutMetrics();
      let removed = 0;

      for (let i = this.notes.length - 1; i >= 0; i -= 1) {
        const note = this.notes[i];
        if (note.state !== "active" && note.state !== "holding") continue;
        if (typeof predicate === "function" && !predicate(note)) continue;

        const { tHead } = this.getNoteTimeBounds(note, elapsed);
        const pos =
          note.state === "holding"
            ? { x: this.getHoldCursorX(note, elapsed, metrics), y: metrics.targetY }
            : this.getNotePosition(note, tHead, metrics);
        this.triggerJudgment("REMOVE", pos.x, pos.y, elapsed);
        this.ripples.push({
          x: pos.x,
          y: pos.y,
          color: (this.judgmentAssets.REMOVE && this.judgmentAssets.REMOVE.color) || "#6d4fc2",
          radius: metrics.shapeRadius * 1.5,
          createdAt: elapsed,
        });
        this.notes.splice(i, 1);
        removed += 1;
      }
      return removed;
    }

    applyMiss() {
      this.combo = 0;
      this.lives = Math.max(0, this.lives - 1);
      this.sound.playMiss();
      this.emitHud();
      if (this.lives <= 0) {
        this.finishRun();
      }
    }

    getNoteTimeBounds(note, elapsed) {
      if (!note.isHold) {
        const t = note.state === "fading_hit" ? note.fadeStart : elapsed;
        return { tHead: t, tTail: t };
      }
      if (note.state === "holding") {
        return {
          tHead: note.alignAt,
          tTail: Math.min(note.alignAt, elapsed - note.holdDurationMs),
        };
      }
      if (note.state === "fading_hit") {
        return { tHead: note.alignAt, tTail: note.alignAt };
      }
      if (note.state === "missed" && note.holdMissedAt > 0) {
        const dt = elapsed - note.holdMissedAt;
        const tHead = note.alignAt + dt;
        const tTail = Math.min(tHead, note.holdMissedAt - note.holdDurationMs + dt);
        return { tHead, tTail };
      }
      return { tHead: elapsed, tTail: elapsed - note.holdDurationMs };
    }

    tick(elapsed) {
      if (this.maxDurationMs > 0 && elapsed >= this.maxDurationMs) {
        this.stop();
        if (typeof this.onTimeUp === "function") {
          this.onTimeUp({
            score: this.score,
            bestScore: this.bestScore,
            maxCombo: this.maxCombo,
            hits: this.hits,
            lives: this.lives,
          });
        }
        return;
      }

      // Spawn infinite waves
      if (elapsed >= this.nextSpawnAt) {
        this.spawnNextWave(elapsed);
      }
      if (this.nextOffbeatAt > 0 && elapsed >= this.nextOffbeatAt) {
        this.nextOffbeatAt = 0;
        this.spawnNextWave(elapsed, { offbeat: true });
      }

      const metrics = this.getLayoutMetrics();

      // Update falling notes & active holds
      for (let i = this.notes.length - 1; i >= 0; i -= 1) {
        const note = this.notes[i];
        if (note.state === "active") {
          if (elapsed > note.alignAt + note.hitWindowMs * 0.78) {
            note.state = "missed";
            note.outlineFadeStart = elapsed;
            this.triggerJudgment(
              "MISS",
              metrics.laneX[note.lane],
              metrics.targetY - metrics.shapeRadius * 1.38,
              elapsed
            );
            this.applyMiss();
            if (!this.running) return;
          }
        } else if (note.state === "holding") {
          const cursorX = this.getHoldCursorX(note, elapsed, metrics);
          if (note.holdKind === "curved" || note.holdKind === "twocurve") {
            const validNow = this.isHoldTrackingValid(note, elapsed, metrics);
            if (validNow && note.holdInput) {
              note.holdInput.lastValidAt = elapsed;
            } else if (note.holdInput) {
              const inReleaseGrace =
                note.holdInput.type === "key" &&
                this.heldKeys.size === 0 &&
                elapsed >= note.releaseAt - note.releaseEarlyWindowMs;
              if (inReleaseGrace) {
                this.releaseHoldNote(note, elapsed);
                if (!this.running) return;
                continue;
              }
              const graceLimit = note.holdInput.type === "key" && this.heldKeys.size === 0 ? 130 : 185;
              if (elapsed - (note.holdInput.lastValidAt || note.holdStartAt) > graceLimit) {
                note.holdInput = null;
                this.removeNote(note);
                this.triggerJudgment(
                  "MISS",
                  cursorX,
                  metrics.targetY - metrics.shapeRadius * 1.38,
                  elapsed
                );
                this.applyMiss();
                if (!this.running) return;
                continue;
              }
            }
          }

          if (elapsed - note.lastHoldPulseAt >= 180 && elapsed < note.releaseAt) {
            note.lastHoldPulseAt = elapsed;
            this.addScore(15);
            this.emitHud();
            this.ripples.push({
              x: cursorX,
              y: metrics.targetY,
              color: this.getShapeColors(note.shape).outline,
              radius: metrics.shapeRadius * 1.3,
              createdAt: elapsed,
            });
          }
          if (elapsed > note.releaseAt + note.releaseLateWindowMs * 0.78) {
            note.holdInput = null;
            this.removeNote(note);
            this.triggerJudgment(
              "MISS",
              cursorX,
              metrics.targetY - metrics.shapeRadius * 1.38,
              elapsed
            );
            this.applyMiss();
            if (!this.running) return;
          }
        } else if (note.state === "fading_hit") {
          if (elapsed - note.fadeStart >= 145) {
            this.notes.splice(i, 1);
          }
        } else if (note.state === "missed") {
          const missRef = note.holdMissedAt > 0 ? note.holdMissedAt : note.alignAt + note.hitWindowMs * 0.78;
          if (elapsed - missRef >= 240) {
            this.notes.splice(i, 1);
            continue;
          }
          const isPathNote = note.holdKind === "curved" || note.holdKind === "twocurve";
          const tailPos = isPathNote
            ? this.getPathSlicePosition(note, 1, elapsed, metrics)
            : this.getNotePosition(note, this.getNoteTimeBounds(note, elapsed).tTail, metrics);
          if (tailPos.y > metrics.h + metrics.shapeRadius * 2.2) {
            this.notes.splice(i, 1);
          }
        }
      }

      // Update Rainbow Star bosses
      for (let i = this.bosses.length - 1; i >= 0; i -= 1) {
        const boss = this.bosses[i];
        if (boss.state === "waiting" && elapsed >= boss.spawnAt) {
          boss.state = "active";
        }
        if (boss.state === "active" && elapsed >= boss.expiresAt) {
          boss.state = "fading_timeout";
          boss.fadeStart = elapsed;
          this.triggerJudgment("MISS", metrics.centerX, metrics.h * 0.44, elapsed);
          this.applyMiss();
          if (!this.running) return;
        } else if (
          (boss.state === "fading_hit" || boss.state === "fading_timeout") &&
          elapsed - boss.fadeStart >= 190
        ) {
          this.bosses.splice(i, 1);
        }
      }

      // Update tap ripples
      for (let i = this.ripples.length - 1; i >= 0; i -= 1) {
        if (elapsed - this.ripples[i].createdAt >= 260) {
          this.ripples.splice(i, 1);
        }
      }

      // Update floating feedback labels
      for (let i = this.feedbacks.length - 1; i >= 0; i -= 1) {
        if (elapsed - this.feedbacks[i].createdAt >= 520) {
          this.feedbacks.splice(i, 1);
        }
      }
    }

    getNoteProgress(note, elapsed) {
      if (!note.isHold || note.holdDurationMs <= 0) return 0;
      return Math.max(0, Math.min(1, (elapsed - note.alignAt) / note.holdDurationMs));
    }

    getNoteLaneFloat(note, progress) {
      const u = Math.max(0, Math.min(1, progress));
      const path = note.lanePath;
      if (!note.isHold || note.holdKind === "straight" || !path || path.length <= 1) {
        return note.lane;
      }
      if (note.holdKind === "twocurve") {
        const l0 = path[0];
        const l1 = path[1];
        if (u <= note.bendRatio) return l0;
        if (u < note.bendEndRatio) {
          const p = (u - note.bendRatio) / Math.max(0.001, note.bendEndRatio - note.bendRatio);
          return l0 + (l1 - l0) * p;
        }
        return l1;
      }
      // Smooth quintic C2 curved path across 2 or 3 lanes
      const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);
      if (path.length === 2 || (path[1] - path[0]) * (path[2] - path[1]) > 0) {
        return path[0] + (path[path.length - 1] - path[0]) * smoother(u);
      }
      if (u <= 0.5) {
        return path[0] + (path[1] - path[0]) * smoother(u * 2);
      }
      return path[1] + (path[2] - path[1]) * smoother((u - 0.5) * 2);
    }

    laneFloatToX(laneFloat, metrics) {
      const clamped = Math.max(0, Math.min(3, laneFloat));
      const idx = Math.min(2, Math.floor(clamped));
      const frac = clamped - idx;
      return metrics.laneX[idx] + (metrics.laneX[idx + 1] - metrics.laneX[idx]) * frac;
    }

    getHoldCursorX(note, elapsed, metrics) {
      return this.laneFloatToX(this.getNoteLaneFloat(note, this.getNoteProgress(note, elapsed)), metrics);
    }

    getNoteYAtTime(note, t, metrics) {
      const startY = -metrics.shapeRadius * 1.4;
      const targetY = metrics.targetY;
      // Constant vertical velocity from spawn to target so ribbon length never shrinks past mid-screen
      const totalFallMs = Math.max(1, note.alignAt - note.spawnAt);
      const p = (t - note.spawnAt) / totalFallMs;
      return startY + (targetY - startY) * p;
    }

    getPathSlicePosition(note, sliceProgress, elapsed, metrics) {
      const u = Math.max(0, Math.min(1, sliceProgress));
      const baseTime =
        note.state === "missed" && note.holdMissedAt > 0
          ? note.alignAt + (elapsed - note.holdMissedAt)
          : elapsed;
      const tEff = baseTime - u * note.holdDurationMs;
      return {
        x: this.laneFloatToX(this.getNoteLaneFloat(note, u), metrics),
        y: this.getNoteYAtTime(note, tEff, metrics),
      };
    }

    isKeyTrackingCurve(note, expectedLane, progress) {
      const tol = progress >= 0.72 ? 0.75 : 0.96;
      for (const code of this.heldKeys) {
        const kLane = this.laneKeyMap[code];
        if (kLane === undefined) continue;
        if (Math.abs(kLane - expectedLane) <= tol) return true;
        if (progress < 0.22 && kLane === note.lanePath[0]) return true;
        if (progress >= 0.6 && kLane === note.endLane) return true;
      }
      // Allow quick lane taps while following a curved note on desktop.
      const lastLane = note.holdInput && note.holdInput.lastLane;
      const lastLaneAt = note.holdInput && note.holdInput.lastLaneAt;
      const now = performance.now() - this.startPerf;
      if (
        Number.isFinite(lastLane) &&
        Number.isFinite(lastLaneAt) &&
        now - lastLaneAt <= 220 &&
        (Math.abs(lastLane - expectedLane) <= tol ||
          (progress < 0.22 && lastLane === note.lanePath[0]) ||
          (progress >= 0.6 && lastLane === note.endLane))
      ) {
        return true;
      }
      return false;
    }

    isHoldTrackingValid(note, elapsed, metrics) {
      if (!note.holdInput) return false;
      const progress = this.getNoteProgress(note, elapsed);
      if (note.holdInput.type === "pointer") {
        const ptr = this.activePointers.get(note.holdInput.pointerId);
        if (!ptr) return false;
        const cursorX = this.getHoldCursorX(note, elapsed, metrics);
        const trackTol = Math.max(metrics.playWidth * 0.28, metrics.shapeRadius * 2.45);
        return Math.abs(ptr.x - cursorX) <= trackTol;
      }
      if (note.holdInput.type === "key") {
        const expectedLane = this.getNoteLaneFloat(note, progress);
        return this.isKeyTrackingCurve(note, expectedLane, progress);
      }
      return true;
    }

    getNotePosition(note, elapsed, metrics) {
      if (note.holdKind === "curved" || note.holdKind === "twocurve") {
        return this.getPathSlicePosition(note, 0, elapsed, metrics);
      }
      const startX = metrics.centerX + (note.spawnOffsetXFactor || 0) * metrics.shapeRadius;
      const targetX = metrics.laneX[note.lane];
      const totalFallMs = Math.max(1, note.alignAt - note.spawnAt);
      const pX = Math.max(0, Math.min(1, (elapsed - note.spawnAt) / totalFallMs));
      const easeX = pX * pX * (3 - 2 * pX);
      return {
        x: startX + (targetX - startX) * easeX,
        y: this.getNoteYAtTime(note, elapsed, metrics),
      };
    }

    tryHitNote(note, elapsed, holdInput = null) {
      const delta = Math.abs(elapsed - note.alignAt);
      if (delta > note.hitWindowMs) return false;

      const metrics = this.getLayoutMetrics();
      const targetX = metrics.laneX[note.lane];
      const feedbackY = metrics.targetY - metrics.shapeRadius * 1.38;
      const accuracy = Math.max(0, 1 - delta / Math.max(1, note.hitWindowMs));

      if (accuracy < 0.22) {
        note.state = "missed";
        note.holdMissedAt = note.isHold ? elapsed : 0;
        note.outlineFadeStart = elapsed;
        this.triggerJudgment("MISS", targetX, feedbackY, elapsed);
        this.applyMiss();
        return false;
      }

      const isPerfect = accuracy >= 0.72;
      const judgment = isPerfect ? "PERFECT" : "GOOD";

      if (note.isHold) {
        note.state = "holding";
        note.holdStartAt = elapsed;
        note.lastHoldPulseAt = elapsed;
        note.holdInput = holdInput
          ? {
              ...holdInput,
              lastValidAt: elapsed,
              lastLane: holdInput.lane,
              lastLaneAt: elapsed,
            }
          : null;
        this.hits += 1;
        this.combo += 1;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        this.addScore((isPerfect ? 80 : 55) + Math.min(this.combo, 30) * 6);
        this.sound.playHoldStart(this.combo);
        this.triggerJudgment(judgment, targetX, feedbackY, elapsed);
        this.emitHud();
        return true;
      }

      note.state = "fading_hit";
      note.fadeStart = elapsed;
      this.hits += 1;
      this.combo += 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.addScore((isPerfect ? 120 : 90) + Math.min(this.combo, 30) * 10);
      this.sound.playHit(this.combo);
      this.triggerJudgment(judgment, targetX, feedbackY, elapsed);
      this.emitHud();
      return true;
    }

    removeNote(note) {
      const idx = this.notes.indexOf(note);
      if (idx !== -1) {
        this.notes.splice(idx, 1);
      }
    }

    releaseHoldNote(note, elapsed) {
      if (!note || note.state !== "holding") return;
      const metrics = this.getLayoutMetrics();
      const targetX = this.getHoldCursorX(note, elapsed, metrics);
      const targetY = metrics.targetY;
      const feedbackY = targetY - metrics.shapeRadius * 1.38;
      note.holdInput = null;

      const releaseWindow =
        elapsed < note.releaseAt ? note.releaseEarlyWindowMs : note.releaseLateWindowMs;
      const releaseDelta = Math.abs(elapsed - note.releaseAt);
      const accuracy = Math.max(0, 1 - releaseDelta / Math.max(1, releaseWindow));

      if (accuracy < 0.22) {
        note.state = "missed";
        note.holdMissedAt = elapsed;
        note.outlineFadeStart = elapsed;
        this.removeNote(note);
        this.triggerJudgment("MISS", targetX, feedbackY, elapsed);
        this.applyMiss();
        return;
      }

      const isPerfect = accuracy >= 0.72;

      note.state = "fading_hit";
      note.fadeStart = elapsed;
      this.removeNote(note);
      this.hits += 1;
      this.combo += 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.addScore((isPerfect ? 180 : 120) + Math.min(this.combo, 30) * 12);
      this.sound.playHoldRelease(this.combo);
      this.ripples.push({
        x: targetX,
        y: targetY,
        color: this.getShapeColors(note.shape).outline,
        radius: metrics.shapeRadius * 1.85,
        createdAt: elapsed,
      });
      this.triggerJudgment(isPerfect ? "PERFECT" : "GOOD", targetX, feedbackY, elapsed);
      this.emitHud();
    }

    onPointerDown(event) {
      if (!this.running) return;
      this.sound.unlock();

      const rect = this.canvas.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      this.activePointers.set(event.pointerId, { x: px, y: py });
      const elapsed = performance.now() - this.startPerf;
      const metrics = this.getLayoutMetrics();

      // 1) Check active Rainbow Star boss
      for (let i = 0; i < this.bosses.length; i += 1) {
        const boss = this.bosses[i];
        if (boss.state !== "active") continue;
        const bx = metrics.centerX;
        const by = metrics.h * 0.44;
        const dist = Math.hypot(px - bx, py - by);
        if (dist <= metrics.bossRadius * 1.45) {
          boss.taps += 1;
          boss.lastTapAt = elapsed;
          this.addScore(20);
          this.ripples.push({
            x: px,
            y: py,
            color: "#ff8c7a",
            radius: 42,
            createdAt: elapsed,
          });
          if (boss.taps >= boss.requiredTaps) {
            boss.state = "fading_hit";
            boss.fadeStart = elapsed;
            this.hits += 1;
            this.bossesCleared += 1;
            this.combo += 1;
            if (this.combo > this.maxCombo) this.maxCombo = this.combo;
            if (!this.isMultiplayer) {
              this.lives = Math.min(this.maxLives, this.lives + 1);
            }
            this.addScore(500);
            this.sound.playBossClear();
            this.triggerJudgment("PERFECT", bx, by, elapsed);
          } else {
            this.sound.playBossTap(boss.taps, boss.requiredTaps);
          }
          this.emitHud();
          return;
        }
      }

      // 2) Check active notes near alignment (supports simultaneous left+right multi-touch)
      const hitRadius = Math.max(metrics.shapeRadius * 1.7, 60);
      let bestNote = null;
      let bestDelta = Infinity;
      let bestDist = Infinity;

      for (let i = 0; i < this.notes.length; i += 1) {
        const note = this.notes[i];
        if (note.state !== "active") continue;
        const delta = Math.abs(elapsed - note.alignAt);
        if (delta > note.hitWindowMs) continue;

        const targetX = metrics.laneX[note.lane];
        const targetY = metrics.targetY;
        const pos = this.getNotePosition(note, elapsed, metrics);
        const dOutline = Math.hypot(px - targetX, py - targetY);
        const dShape = Math.hypot(px - pos.x, py - pos.y);
        const dist = Math.min(dOutline, dShape);

        if (
          dist <= hitRadius &&
          (delta < bestDelta - 18 || (Math.abs(delta - bestDelta) <= 18 && dist < bestDist))
        ) {
          bestDelta = delta;
          bestDist = dist;
          bestNote = note;
        }
      }

      if (bestNote && this.tryHitNote(bestNote, elapsed, { type: "pointer", pointerId: event.pointerId })) {
        this.ripples.push({
          x: metrics.laneX[bestNote.lane],
          y: metrics.targetY,
          color: this.getShapeColors(bestNote.shape).outline,
          radius: metrics.shapeRadius * 1.6,
          createdAt: elapsed,
        });
      }
    }

    onPointerMove(event) {
      if (!this.running || !this.activePointers.has(event.pointerId)) return;
      const rect = this.canvas.getBoundingClientRect();
      this.activePointers.set(event.pointerId, {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    }

    onPointerUp(event) {
      this.activePointers.delete(event.pointerId);
      if (!this.running) return;
      const elapsed = performance.now() - this.startPerf;
      for (let i = this.notes.length - 1; i >= 0; i -= 1) {
        const note = this.notes[i];
        if (
          note.state === "holding" &&
          note.holdInput &&
          note.holdInput.type === "pointer" &&
          note.holdInput.pointerId === event.pointerId
        ) {
          this.releaseHoldNote(note, elapsed);
        }
      }
    }

    onKeyDown(event) {
      if (!this.running) return;
      const lane = this.laneKeyMap[event.code];
      if (lane === undefined) return;
      if (event.repeat) return;
      this.heldKeys.add(event.code);
      this.sound.unlock();

      const elapsed = performance.now() - this.startPerf;
      const metrics = this.getLayoutMetrics();

      // Update active curved/twocurve hold tracking when pressing next lane key
      for (let i = 0; i < this.notes.length; i += 1) {
        const holdNote = this.notes[i];
        if (
          holdNote.state === "holding" &&
          holdNote.holdInput &&
          holdNote.holdInput.type === "key" &&
          (holdNote.holdKind === "curved" || holdNote.holdKind === "twocurve")
        ) {
          const prog = this.getNoteProgress(holdNote, elapsed);
          const expected = this.getNoteLaneFloat(holdNote, prog);
          if (Math.abs(lane - expected) <= 1.05 || lane === holdNote.endLane) {
            holdNote.holdInput.lastValidAt = elapsed;
            holdNote.holdInput.lastLane = lane;
            holdNote.holdInput.lastLaneAt = elapsed;
          }
        }
      }

      let bestNote = null;
      let bestDelta = Infinity;
      for (let i = 0; i < this.notes.length; i += 1) {
        const note = this.notes[i];
        if (note.state !== "active" || note.lane !== lane) continue;
        const delta = Math.abs(elapsed - note.alignAt);
        if (delta <= note.hitWindowMs && delta < bestDelta) {
          bestDelta = delta;
          bestNote = note;
        }
      }

      if (bestNote && this.tryHitNote(bestNote, elapsed, { type: "key", code: event.code, lane })) {
        this.ripples.push({
          x: metrics.laneX[lane],
          y: metrics.targetY,
          color: this.getShapeColors(bestNote.shape).outline,
          radius: metrics.shapeRadius * 1.6,
          createdAt: elapsed,
        });
      }
    }

    onKeyUp(event) {
      this.heldKeys.delete(event.code);
      if (!this.running) return;
      const lane = this.laneKeyMap[event.code];
      if (lane === undefined) return;

      // Keep holding if another key for the same lane is still pressed
      for (const code of this.heldKeys) {
        if (this.laneKeyMap[code] === lane) return;
      }

      const elapsed = performance.now() - this.startPerf;
      for (let i = this.notes.length - 1; i >= 0; i -= 1) {
        const note = this.notes[i];
        if (note.state !== "holding" || !note.holdInput || note.holdInput.type !== "key") {
          continue;
        }
        if (note.holdKind === "curved" || note.holdKind === "twocurve") {
          const progress = this.getNoteProgress(note, elapsed);
          const expectedLane = this.getNoteLaneFloat(note, progress);
          const inEarlyOrLateRelease = elapsed >= note.releaseAt - note.releaseEarlyWindowMs;
          if (inEarlyOrLateRelease && lane === note.endLane) {
            this.releaseHoldNote(note, elapsed);
            continue;
          }
          if (this.isKeyTrackingCurve(note, expectedLane, progress)) {
            note.holdInput.lastValidAt = elapsed;
            continue;
          }
          if (inEarlyOrLateRelease) {
            this.releaseHoldNote(note, elapsed);
          }
          continue;
        }
        if (note.holdInput.lane === lane) {
          this.releaseHoldNote(note, elapsed);
        }
      }
    }

    onBlur() {
      this.heldKeys.clear();
      this.activePointers.clear();
      if (!this.running) return;
      const elapsed = performance.now() - this.startPerf;
      for (let i = this.notes.length - 1; i >= 0; i -= 1) {
        if (this.notes[i].state === "holding") {
          this.releaseHoldNote(this.notes[i], elapsed);
        }
      }
    }

    drawHoldNote(ctx, note, elapsed, metrics, shapeAlpha, shapeScale) {
      const palette = this.getShapeColors(note.shape);
      const isPathNote = note.holdKind === "curved" || note.holdKind === "twocurve";
      let posHead;
      let posTail;
      let points = [];

      if (isPathNote) {
        const uStart =
          note.state === "holding"
            ? this.getNoteProgress(note, elapsed)
            : note.state === "fading_hit"
            ? 1
            : 0;
        const sampleTime =
          note.state === "holding"
            ? Math.min(elapsed, note.releaseAt)
            : note.state === "fading_hit"
            ? Math.min(note.fadeStart, note.releaseAt)
            : elapsed;

        if (note.holdKind === "twocurve") {
          const knots = [uStart, note.bendRatio, note.bendEndRatio, 1]
            .filter((u) => u >= uStart - 1e-4)
            .sort((a, b) => a - b);
          const deduped = [];
          for (let k = 0; k < knots.length; k += 1) {
            if (deduped.length === 0 || Math.abs(knots[k] - deduped[deduped.length - 1]) > 0.002) {
              deduped.push(knots[k]);
            }
          }
          points = deduped.map((u) => this.getPathSlicePosition(note, u, sampleTime, metrics));
        } else {
          const steps = 64;
          for (let s = 0; s <= steps; s += 1) {
            const u = uStart + ((1 - uStart) * s) / steps;
            points.push(this.getPathSlicePosition(note, u, sampleTime, metrics));
          }
        }

        posHead = points[0] || this.getPathSlicePosition(note, uStart, sampleTime, metrics);
        posTail = points[points.length - 1] || posHead;
      } else {
        const { tHead, tTail } = this.getNoteTimeBounds(note, elapsed);
        posHead = this.getNotePosition(note, tHead, metrics);
        posTail = this.getNotePosition(note, tTail, metrics);
        if (tHead - tTail > 4) {
          const steps = 24;
          for (let s = 0; s <= steps; s += 1) {
            const t = tTail + ((tHead - tTail) * s) / steps;
            points.push(this.getNotePosition(note, t, metrics));
          }
        }
      }

      if (points.length >= 2) {
        const useSmoothCurve = note.holdKind !== "twocurve" && points.length >= 4;
        const traceBodyPath = () => {
          ctx.beginPath();
          ctx.moveTo(points[0].x, points[0].y);
          if (useSmoothCurve) {
            for (let s = 1; s < points.length - 1; s += 1) {
              const midX = (points[s].x + points[s + 1].x) * 0.5;
              const midY = (points[s].y + points[s + 1].y) * 0.5;
              ctx.quadraticCurveTo(points[s].x, points[s].y, midX, midY);
            }
            const last = points[points.length - 1];
            ctx.lineTo(last.x, last.y);
          } else {
            for (let s = 1; s < points.length; s += 1) {
              ctx.lineTo(points[s].x, points[s].y);
            }
          }
        };

        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.globalAlpha = shapeAlpha * (note.state === "holding" ? 0.96 : 0.86);

        traceBodyPath();
        ctx.strokeStyle = palette.outline;
        ctx.lineWidth = metrics.shapeRadius * 1.18 * shapeScale;
        ctx.stroke();

        traceBodyPath();
        ctx.strokeStyle = palette.fill;
        ctx.lineWidth = metrics.shapeRadius * 0.92 * shapeScale;
        ctx.stroke();

        traceBodyPath();
        ctx.strokeStyle =
          note.state === "holding" && elapsed >= note.releaseAt - note.releaseEarlyWindowMs * 0.7
            ? "rgba(255, 255, 255, 0.92)"
            : "rgba(255, 255, 255, 0.5)";
        ctx.lineWidth = metrics.shapeRadius * 0.24 * shapeScale;
        ctx.stroke();

        // Tail end cap marker
        ctx.beginPath();
        ctx.arc(posTail.x, posTail.y, metrics.shapeRadius * 0.34 * shapeScale, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = palette.outline;
        ctx.stroke();
        ctx.restore();
      }

      if (note.state === "holding") {
        const targetX = this.getHoldCursorX(note, elapsed, metrics);
        const targetY = metrics.targetY;
        const holdProgress = this.getNoteProgress(note, elapsed);
        const inReleaseWindow = elapsed >= note.releaseAt - note.releaseEarlyWindowMs * 0.7;

        ctx.save();
        ctx.beginPath();
        ctx.arc(
          targetX,
          targetY,
          metrics.shapeRadius * (inReleaseWindow ? 1.48 : 1.32),
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * (1 - holdProgress)
        );
        ctx.strokeStyle = inReleaseWindow ? "#ffffff" : palette.outline;
        ctx.lineWidth = inReleaseWindow ? 6 : 4.5;
        ctx.lineCap = "round";
        ctx.stroke();
        ctx.restore();

        if (inReleaseWindow) {
          const cuePulse = 1 + 0.06 * Math.sin(elapsed * 0.025);
          this.drawJudgmentSprite(
            ctx,
            "REMOVE",
            targetX,
            targetY - metrics.shapeRadius * 1.5,
            metrics,
            0.96,
            cuePulse,
            "REMOVE!",
            "#2f5793"
          );
        }
      }

      drawFilledShape(
        ctx,
        note.shape,
        posHead.x,
        posHead.y,
        metrics.shapeRadius * shapeScale,
        shapeAlpha,
        this.skinId
      );
    }

    drawJudgmentSprite(ctx, type, x, y, metrics, alpha, popScale, fallbackText = "", fallbackColor = "#1f4f8e") {
      const asset = this.judgmentAssets[type];
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

      if (asset && asset.image && asset.loaded && asset.image.naturalWidth > 0) {
        let drawH = metrics.shapeRadius * 0.8 * asset.scale * popScale;
        const aspect = asset.image.naturalWidth / Math.max(1, asset.image.naturalHeight);
        let drawW = drawH * aspect;
        const maxW = Math.min(metrics.playWidth * 0.34, metrics.w - 20);
        if (drawW > maxW) {
          drawW = maxW;
          drawH = drawW / aspect;
        }
        const clampedX = Math.max(drawW / 2 + 8, Math.min(metrics.w - drawW / 2 - 8, x));
        ctx.drawImage(asset.image, clampedX - drawW / 2, y - drawH / 2, drawW, drawH);
      } else {
        const label = fallbackText || (asset && asset.fallbackText) || type;
        const color = fallbackColor || (asset && asset.color) || "#1f4f8e";
        ctx.font = `900 ${Math.round(metrics.shapeRadius * 0.52 * popScale)}px "Pretendard", "Noto Sans KR", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
        ctx.strokeText(label, x, y);
        ctx.fillStyle = color;
        ctx.fillText(label, x, y);
      }
      ctx.restore();
    }

    render(elapsed) {
      const ctx = this.ctx;
      const metrics = this.getLayoutMetrics();

      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      // Transparent canvas over CSS game-bg.jpg (or custom bgImage if set)
      ctx.clearRect(0, 0, metrics.w, metrics.h);
      if (this.bgImage) {
        ctx.drawImage(this.bgImage, 0, 0, metrics.w, metrics.h);
      }

      // Subtle 4 FNF target lane markers + custom key labels
      for (let lane = 0; lane < 4; lane += 1) {
        const lx = metrics.laneX[lane];
        ctx.save();
        ctx.beginPath();
        ctx.arc(lx, metrics.targetY, metrics.shapeRadius * 0.22, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(60, 60, 60, 0.25)";
        ctx.stroke();

        const keyLabel = formatKeyLabel(this.laneKeys[lane]);
        ctx.font = `800 ${Math.round(Math.max(11, metrics.shapeRadius * 0.36))}px "Pretendard", "Noto Sans KR", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = "rgba(26, 48, 82, 0.52)";
        ctx.fillText(keyLabel, lx, metrics.targetY + metrics.shapeRadius * 1.18);
        ctx.restore();
      }

      // Render notes & sudden outlines
      for (let i = 0; i < this.notes.length; i += 1) {
        const note = this.notes[i];
        const targetX =
          note.isHold && note.state === "holding"
            ? this.getHoldCursorX(note, elapsed, metrics)
            : note.isHold && note.state === "fading_hit" && note.endLane !== undefined
            ? metrics.laneX[note.endLane]
            : note.isHold && note.state === "missed" && note.holdMissedAt > 0
            ? this.getHoldCursorX(note, note.holdMissedAt, metrics)
            : metrics.laneX[note.lane];
        const targetY = metrics.targetY;

        if (elapsed >= note.pauseStart) {
          let outlineAlpha = 1;
          let outlineScale = 1;
          const sinceAppear = elapsed - note.pauseStart;
          if (sinceAppear < 90) {
            const pop = sinceAppear / 90;
            outlineScale = 0.78 + 0.22 * pop;
            outlineAlpha = pop;
          }

          if (note.state === "fading_hit") {
            const fp = Math.min(1, (elapsed - note.fadeStart) / 145);
            outlineAlpha *= 1 - fp;
            outlineScale *= 1 + 0.14 * fp;
          } else if (note.state === "missed") {
            const mp = Math.min(1, (elapsed - note.outlineFadeStart) / 180);
            outlineAlpha *= 1 - mp;
          } else if (note.state === "holding") {
            outlineScale *= 1 + 0.08 * Math.sin(elapsed * 0.025);
          }

          if (outlineAlpha > 0.01) {
            drawShapeOutline(
              ctx,
              note.shape,
              targetX,
              targetY,
              metrics.shapeRadius,
              outlineAlpha,
              outlineScale,
              this.skinId
            );
          }
        }

        const freezePos = note.state === "fading_hit" ? note.fadeStart : elapsed;
        const pos = this.getNotePosition(note, freezePos, metrics);

        if (
          !note.isHold &&
          note.state === "active"
        ) {
          ctx.save();
          ctx.strokeStyle = this.getShapeColors(note.shape).fill;
          ctx.lineWidth = 4;
          ctx.lineCap = "round";
          ctx.globalAlpha = 0.35;
          ctx.beginPath();
          if (elapsed < note.pauseStart) {
            ctx.moveTo(pos.x, pos.y - metrics.shapeRadius * 0.9);
            ctx.lineTo(pos.x, pos.y - metrics.shapeRadius * 2.1);
          } else {
            const startX = metrics.centerX + (note.spawnOffsetXFactor || 0) * metrics.shapeRadius;
            const dx = targetX - startX;
            const dy = targetY - metrics.pauseY;
            const len = Math.max(1, Math.hypot(dx, dy));
            ctx.moveTo(pos.x - (dx / len) * metrics.shapeRadius * 0.85, pos.y - (dy / len) * metrics.shapeRadius * 0.85);
            ctx.lineTo(pos.x - (dx / len) * metrics.shapeRadius * 1.9, pos.y - (dy / len) * metrics.shapeRadius * 1.9);
          }
          ctx.stroke();
          ctx.restore();
        }

        let shapeAlpha = 1;
        let shapeScale = 1;
        if (note.state === "fading_hit") {
          const fp = Math.min(1, (elapsed - note.fadeStart) / 145);
          shapeAlpha = note.isHold ? 0 : 1 - fp;
          shapeScale = 1 + 0.16 * fp;
        } else if (note.state === "missed") {
          const missRef = note.holdMissedAt > 0 ? note.holdMissedAt : note.alignAt + note.hitWindowMs * 0.78;
          shapeAlpha = Math.max(0, 1 - (elapsed - missRef) / 240);
        }

        if (shapeAlpha > 0.01) {
          if (note.isHold) {
            this.drawHoldNote(ctx, note, elapsed, metrics, shapeAlpha, shapeScale);
          } else {
            drawFilledShape(
              ctx,
              note.shape,
              pos.x,
              pos.y,
              metrics.shapeRadius * shapeScale,
              shapeAlpha,
              this.skinId
            );
          }
        }
      }

      // Render Rainbow Star boss
      for (let i = 0; i < this.bosses.length; i += 1) {
        const boss = this.bosses[i];
        if (boss.state === "waiting") continue;

        const bx = metrics.centerX;
        const by = metrics.h * 0.44;
        const remainingRatio = Math.max(
          0,
          (boss.expiresAt - elapsed) / (boss.expiresAt - boss.spawnAt)
        );

        let alpha = 1;
        let scale = 1;

        const appearProgress = Math.min(1, (elapsed - boss.spawnAt) / 180);
        if (appearProgress < 1) {
          scale = 0.65 + 0.35 * appearProgress;
          alpha = appearProgress;
        }

        if (boss.lastTapAt > 0 && boss.state === "active") {
          const sinceTap = elapsed - boss.lastTapAt;
          if (sinceTap < 90) {
            scale *= 1 + 0.14 * (1 - sinceTap / 90);
          }
        }

        if (boss.state === "fading_hit") {
          const fp = Math.min(1, (elapsed - boss.fadeStart) / 190);
          alpha = 1 - fp;
          scale *= 1 + 0.28 * fp;
        } else if (boss.state === "fading_timeout") {
          const fp = Math.min(1, (elapsed - boss.fadeStart) / 190);
          alpha = 1 - fp;
          scale *= 1 - 0.18 * fp;
        }

        if (alpha <= 0.01) continue;

        ctx.save();
        ctx.globalAlpha = alpha;
        const ringR = metrics.bossRadius * 1.32;

        ctx.beginPath();
        ctx.arc(bx, by, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(180, 198, 222, 0.35)";
        ctx.lineWidth = 6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(
          bx,
          by,
          ringR,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * remainingRatio
        );
        ctx.strokeStyle = "#9dc3e6";
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        ctx.stroke();

        drawFilledShape(ctx, "star", bx, by, metrics.bossRadius * scale, alpha, this.skinId);

        const remainingTaps = Math.max(0, boss.requiredTaps - boss.taps);
        ctx.font = `900 ${Math.round(metrics.bossRadius * 0.38)}px "Pretendard", "Noto Sans KR", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(255, 255, 255, 0.82)";
        ctx.strokeText(String(remainingTaps), bx, by + metrics.bossRadius * 1.62);
        ctx.fillStyle = "#26344a";
        ctx.fillText(String(remainingTaps), bx, by + metrics.bossRadius * 1.62);
        ctx.restore();
      }

      // Render hit ripples
      for (let i = 0; i < this.ripples.length; i += 1) {
        const rp = this.ripples[i];
        const p = Math.max(0, Math.min(1, (elapsed - rp.createdAt) / 260));
        ctx.save();
        ctx.globalAlpha = (1 - p) * 0.5;
        ctx.strokeStyle = rp.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius * (0.45 + 0.75 * p), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Render judgment images or fallback labels (PERFECT, GOOD, MISS, REMOVE)
      for (let i = 0; i < this.feedbacks.length; i += 1) {
        const fb = this.feedbacks[i];
        const p = Math.max(0, Math.min(1, (elapsed - fb.createdAt) / 520));
        const alpha = p > 0.55 ? 1 - (p - 0.55) / 0.45 : 1;
        const popScale =
          p < 0.16
            ? 0.76 + 0.3 * (p / 0.16)
            : p < 0.3
            ? 1.06 - 0.06 * ((p - 0.16) / 0.14)
            : 1;
        const fy = fb.y - p * 18;
        this.drawJudgmentSprite(
          ctx,
          fb.type,
          fb.x,
          fy,
          metrics,
          alpha,
          popScale,
          fb.text,
          fb.color
        );
      }

      ctx.restore();
    }

    finishRun() {
      const stats = this.getRunStats();
      this.stop();
      if (typeof this.onGameOver === "function") {
        this.onGameOver(stats);
      }
    }
  }

  window.SEPlayGameEngine = {
    EndlessRhythmGame,
    SHAPE_TYPES,
    SKIN_PALETTES,
    calculateCoinsEarned,
    MAX_LIVES,
    NOTES_PER_BOSS,
    HOLD_NOTE_PROBABILITY,
    MAX_NON_HOLD_STREAK,
    DUAL_NOTE_PROBABILITY,
    MAX_SPEED_MULTIPLIER,
    DEFAULT_JUDGMENT_ASSETS,
    DEFAULT_LANE_KEYS,
    formatKeyLabel,
    getEndlessTimings,
  };
})();
