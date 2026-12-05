(() => {
  const SHAPE_TYPES = ["circle", "triangle", "diamond", "pentagon"];
  const MAX_LIVES = 5;
  const NOTES_PER_BOSS = 14;

  const SHAPE_PALETTE = {
    circle: { fill: "#c5e0b4", outline: "#89bc6f" },
    triangle: { fill: "#9dc3e6", outline: "#639cd3" },
    diamond: { fill: "#ffe699", outline: "#dfb842" },
    pentagon: { fill: "#ff6161", outline: "#dc3d3d" },
  };

  const LANE_KEY_MAP = {
    ArrowLeft: 0,
    KeyD: 0,
    ArrowDown: 1,
    KeyF: 1,
    ArrowUp: 2,
    KeyJ: 2,
    ArrowRight: 3,
    KeyK: 3,
  };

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

  function drawFilledShape(ctx, type, cx, cy, radius, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    traceHollowShape(ctx, type, cx, cy, radius);

    if (type === "star") {
      const grad = ctx.createLinearGradient(cx, cy - radius, cx, cy + radius);
      grad.addColorStop(0.0, "#ff6b6b");
      grad.addColorStop(0.24, "#f89c7f");
      grad.addColorStop(0.45, "#face93");
      grad.addColorStop(0.65, "#eae4a5");
      grad.addColorStop(0.84, "#bedabf");
      grad.addColorStop(1.0, "#9dc3e6");
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = SHAPE_PALETTE[type].fill;
    }

    ctx.fill("evenodd");
    ctx.restore();
  }

  function drawShapeOutline(ctx, type, cx, cy, radius, alpha = 1, scale = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);

    traceHollowShape(ctx, type, cx, cy, radius);
    ctx.fillStyle = SHAPE_PALETTE[type].fill;
    ctx.globalAlpha = alpha * 0.12;
    ctx.fill("evenodd");

    ctx.globalAlpha = alpha;
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.strokeStyle = SHAPE_PALETTE[type].outline;
    ctx.stroke();
    ctx.restore();
  }

  // ==================== ENDLESS DIFFICULTY CURVE ====================
  function getEndlessTimings(elapsedMs) {
    // Ramp smoothly over ~90 seconds and stabilize at a snappy challenge pace
    const intensity = Math.min(1, Math.max(0, elapsedMs / 90000));
    return {
      fallToPauseMs: Math.round(360 - 115 * intensity),
      pauseMs: Math.round(205 - 70 * intensity),
      dashMs: Math.round(420 - 125 * intensity),
      hitWindowMs: Math.round(155 - 25 * intensity),
      spawnIntervalMs: Math.round(740 - 310 * intensity),
    };
  }

  // ==================== ENDLESS RHYTHM GAME ENGINE ====================
  class EndlessRhythmGame {
    constructor({ canvas, bgmAudio = null, onHudUpdate, onBestScore, onGameOver }) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.onHudUpdate = onHudUpdate;
      this.onBestScore = onBestScore;
      this.onGameOver = onGameOver;
      this.sound = new SoundEngine(bgmAudio);

      this.bgImage = null;
      this.rafId = 0;
      this.running = false;
      this.startPerf = 0;

      this.notes = [];
      this.bosses = [];
      this.ripples = [];

      this.nextSpawnAt = 0;
      this.notesSinceBoss = 0;
      this.lastLane = -1;

      this.score = 0;
      this.bestScore = 0;
      this.isNewBest = false;
      this.combo = 0;
      this.maxCombo = 0;
      this.hits = 0;
      this.lives = MAX_LIVES;

      this.width = 0;
      this.height = 0;
      this.dpr = 1;

      this.handleResize = this.resize.bind(this);
      this.handlePointerDown = this.onPointerDown.bind(this);
      this.handleKeyDown = this.onKeyDown.bind(this);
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

    start(initialBestScore = 0) {
      this.stop();
      this.sound.unlock();
      this.sound.startBgm();

      this.notes = [];
      this.bosses = [];
      this.ripples = [];

      this.nextSpawnAt = 600;
      this.notesSinceBoss = 0;
      this.lastLane = -1;

      this.score = 0;
      this.bestScore = Math.max(0, Number(initialBestScore) || 0);
      this.isNewBest = false;
      this.combo = 0;
      this.maxCombo = 0;
      this.hits = 0;
      this.lives = MAX_LIVES;

      this.resize();
      window.addEventListener("resize", this.handleResize);
      this.canvas.addEventListener("pointerdown", this.handlePointerDown);
      window.addEventListener("keydown", this.handleKeyDown);

      this.running = true;
      this.startPerf = performance.now();
      this.emitHud();

      const loop = (now) => {
        if (!this.running) return;
        const elapsed = now - this.startPerf;
        this.tick(elapsed);
        if (!this.running) return;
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
      window.removeEventListener("resize", this.handleResize);
      this.canvas.removeEventListener("pointerdown", this.handlePointerDown);
      window.removeEventListener("keydown", this.handleKeyDown);
    }

    addScore(points) {
      this.score += points;
      if (this.score > this.bestScore) {
        this.bestScore = this.score;
        this.isNewBest = true;
        if (typeof this.onBestScore === "function") {
          this.onBestScore(this.bestScore);
        }
      }
    }

    emitHud() {
      if (typeof this.onHudUpdate === "function") {
        this.onHudUpdate({
          score: this.score,
          bestScore: this.bestScore,
          combo: this.combo,
          lives: this.lives,
          maxLives: MAX_LIVES,
        });
      }
    }

    spawnNextWave(elapsed) {
      const timings = getEndlessTimings(elapsed);

      if (this.notesSinceBoss >= NOTES_PER_BOSS) {
        this.notesSinceBoss = 0;
        const bossDelay = timings.fallToPauseMs + timings.pauseMs + timings.dashMs + 150;
        const bossStart = elapsed + bossDelay;
        const requiredTaps = 10 + Math.floor(Math.random() * 8); // 10..17 random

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

      const shape = SHAPE_TYPES[Math.floor(Math.random() * SHAPE_TYPES.length)];
      let lane = Math.floor(Math.random() * 4);
      if (lane === this.lastLane && Math.random() < 0.65) {
        lane = (lane + 1 + Math.floor(Math.random() * 3)) % 4;
      }
      this.lastLane = lane;

      const pauseStart = elapsed + timings.fallToPauseMs;
      const dashStart = pauseStart + timings.pauseMs;
      const alignAt = dashStart + timings.dashMs;

      this.notes.push({
        shape,
        lane,
        spawnAt: elapsed,
        fallToPauseMs: timings.fallToPauseMs,
        pauseMs: timings.pauseMs,
        dashMs: timings.dashMs,
        hitWindowMs: timings.hitWindowMs,
        pauseStart,
        dashStart,
        alignAt,
        state: "active", // active | fading_hit | missed
        fadeStart: 0,
        outlineFadeStart: 0,
      });

      this.notesSinceBoss += 1;
      this.nextSpawnAt = elapsed + timings.spawnIntervalMs;
    }

    applyMiss() {
      this.combo = 0;
      this.lives = Math.max(0, this.lives - 1);
      this.emitHud();
      if (this.lives <= 0) {
        this.finishRun();
      }
    }

    tick(elapsed) {
      // Spawn infinite waves
      if (elapsed >= this.nextSpawnAt) {
        this.spawnNextWave(elapsed);
      }

      const metrics = this.getLayoutMetrics();

      // Update falling notes
      for (let i = this.notes.length - 1; i >= 0; i -= 1) {
        const note = this.notes[i];
        if (note.state === "active") {
          if (elapsed > note.alignAt + note.hitWindowMs) {
            note.state = "missed";
            note.outlineFadeStart = elapsed;
            this.applyMiss();
            if (!this.running) return;
          }
        } else if (note.state === "fading_hit") {
          if (elapsed - note.fadeStart >= 145) {
            this.notes.splice(i, 1);
          }
        } else if (note.state === "missed") {
          const pos = this.getNotePosition(note, elapsed, metrics);
          if (pos.y > metrics.h + metrics.shapeRadius * 2.2) {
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
    }

    getNotePosition(note, elapsed, metrics) {
      const startY = -metrics.shapeRadius * 1.4;
      const pauseY = metrics.pauseY;
      const targetX = metrics.laneX[note.lane];
      const targetY = metrics.targetY;

      if (elapsed < note.pauseStart) {
        const p = Math.max(0, (elapsed - note.spawnAt) / note.fallToPauseMs);
        const eased = p * (0.45 + 0.55 * p);
        return {
          x: metrics.centerX,
          y: startY + (pauseY - startY) * eased,
        };
      }

      if (elapsed < note.dashStart) {
        return { x: metrics.centerX, y: pauseY };
      }

      const p = (elapsed - note.dashStart) / note.dashMs;
      return {
        x: metrics.centerX + (targetX - metrics.centerX) * p,
        y: pauseY + (targetY - pauseY) * p,
      };
    }

    tryHitNote(note, elapsed) {
      const delta = Math.abs(elapsed - note.alignAt);
      if (delta > note.hitWindowMs) return false;

      note.state = "fading_hit";
      note.fadeStart = elapsed;
      this.hits += 1;
      this.combo += 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.addScore(100 + Math.min(this.combo, 30) * 10);
      this.sound.playHit(this.combo);
      this.emitHud();
      return true;
    }

    onPointerDown(event) {
      if (!this.running) return;
      this.sound.unlock();

      const rect = this.canvas.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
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
            this.combo += 1;
            if (this.combo > this.maxCombo) this.maxCombo = this.combo;
            this.lives = Math.min(MAX_LIVES, this.lives + 1);
            this.addScore(500);
            this.sound.playBossClear();
          } else {
            this.sound.playBossTap(boss.taps, boss.requiredTaps);
          }
          this.emitHud();
          return;
        }
      }

      // 2) Check active notes near alignment
      const hitRadius = Math.max(metrics.shapeRadius * 1.7, 60);
      let bestNote = null;
      let bestDelta = Infinity;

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

        if (Math.min(dOutline, dShape) <= hitRadius && delta < bestDelta) {
          bestDelta = delta;
          bestNote = note;
        }
      }

      if (bestNote && this.tryHitNote(bestNote, elapsed)) {
        this.ripples.push({
          x: metrics.laneX[bestNote.lane],
          y: metrics.targetY,
          color: SHAPE_PALETTE[bestNote.shape].outline,
          radius: metrics.shapeRadius * 1.6,
          createdAt: elapsed,
        });
      }
    }

    onKeyDown(event) {
      if (!this.running) return;
      const lane = LANE_KEY_MAP[event.code];
      if (lane === undefined) return;
      this.sound.unlock();

      const elapsed = performance.now() - this.startPerf;
      const metrics = this.getLayoutMetrics();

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

      if (bestNote && this.tryHitNote(bestNote, elapsed)) {
        this.ripples.push({
          x: metrics.laneX[lane],
          y: metrics.targetY,
          color: SHAPE_PALETTE[bestNote.shape].outline,
          radius: metrics.shapeRadius * 1.6,
          createdAt: elapsed,
        });
      }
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

      // Subtle 4 FNF target lane markers
      for (let lane = 0; lane < 4; lane += 1) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(metrics.laneX[lane], metrics.targetY, metrics.shapeRadius * 0.22, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(60, 60, 60, 0.25)";
        ctx.stroke();
        ctx.restore();
      }

      // Render notes & sudden outlines
      for (let i = 0; i < this.notes.length; i += 1) {
        const note = this.notes[i];
        const targetX = metrics.laneX[note.lane];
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
          }

          if (outlineAlpha > 0.01) {
            drawShapeOutline(
              ctx,
              note.shape,
              targetX,
              targetY,
              metrics.shapeRadius,
              outlineAlpha,
              outlineScale
            );
          }
        }

        const freezePos = note.state === "fading_hit" ? note.fadeStart : elapsed;
        const pos = this.getNotePosition(note, freezePos, metrics);

        if (
          note.state === "active" &&
          (elapsed < note.pauseStart || elapsed >= note.dashStart)
        ) {
          ctx.save();
          ctx.strokeStyle = SHAPE_PALETTE[note.shape].fill;
          ctx.lineWidth = 4;
          ctx.lineCap = "round";
          ctx.globalAlpha = 0.35;
          ctx.beginPath();
          if (elapsed < note.pauseStart) {
            ctx.moveTo(pos.x, pos.y - metrics.shapeRadius * 0.9);
            ctx.lineTo(pos.x, pos.y - metrics.shapeRadius * 2.1);
          } else {
            const dx = targetX - metrics.centerX;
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
          shapeAlpha = 1 - fp;
          shapeScale = 1 + 0.16 * fp;
        }

        if (shapeAlpha > 0.01) {
          drawFilledShape(
            ctx,
            note.shape,
            pos.x,
            pos.y,
            metrics.shapeRadius * shapeScale,
            shapeAlpha
          );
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

        drawFilledShape(ctx, "star", bx, by, metrics.bossRadius * scale, alpha);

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
        const p = Math.min(1, (elapsed - rp.createdAt) / 260);
        ctx.save();
        ctx.globalAlpha = (1 - p) * 0.5;
        ctx.strokeStyle = rp.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius * (0.45 + 0.75 * p), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }

    finishRun() {
      this.stop();
      if (typeof this.onGameOver === "function") {
        this.onGameOver({
          score: this.score,
          bestScore: this.bestScore,
          isNewBest: this.isNewBest,
          maxCombo: this.maxCombo,
          hits: this.hits,
        });
      }
    }
  }

  window.SEPlayGameEngine = {
    EndlessRhythmGame,
    SHAPE_TYPES,
    MAX_LIVES,
    NOTES_PER_BOSS,
    getEndlessTimings,
  };
})();
