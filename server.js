const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT_DIR, "data");
const SCORES_FILE = path.join(DATA_DIR, "scores.json");

const MULTI_MAX_LIVES = 3;
const MULTI_MAX_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const MULTI_COUNTDOWN_MS = 2200;
const MULTI_BOT_WAIT_MS = 12000; // 12 seconds wait before AI bot match
const MULTI_QUEUE_STALE_MS = 45000;
const MULTI_PLAYER_STALE_MS = 18000;
const PLACEMENT_MATCHES_REQUIRED = 5;

const TIER_DEFINITIONS = [
  { key: "bronze", name: "브론즈", minRp: 0, image: "./assets/tier-bronze.png" },
  { key: "silver", name: "실버", minRp: 1000, image: "./assets/tier-silver.png" },
  { key: "gold", name: "골드", minRp: 1400, image: "./assets/tier-gold.png" },
  { key: "diamond", name: "다이아", minRp: 1800, image: "./assets/tier-diamond.png" },
  { key: "se", name: "SE", minRp: 2200, image: "./assets/tier-se.png" },
];

const AI_TIER_PROFILES = {
  bronze: { label: "브론즈 AI", missRate: 0.24, holdExtraMiss: 0.12, perfectRate: 0.2, bossClearRate: 0.25 },
  silver: { label: "실버 AI", missRate: 0.17, holdExtraMiss: 0.08, perfectRate: 0.32, bossClearRate: 0.38 },
  gold: { label: "골드 AI", missRate: 0.115, holdExtraMiss: 0.055, perfectRate: 0.45, bossClearRate: 0.52 },
  diamond: { label: "다이아 AI", missRate: 0.075, holdExtraMiss: 0.04, perfectRate: 0.58, bossClearRate: 0.68 },
  se: { label: "SE AI", missRate: 0.05, holdExtraMiss: 0.025, perfectRate: 0.72, bossClearRate: 0.78 },
};

function getTierInfo(tierKey) {
  return TIER_DEFINITIONS.find((t) => t.key === tierKey) || null;
}

function tierFromRp(rp) {
  let matched = TIER_DEFINITIONS[0];
  for (const t of TIER_DEFINITIONS) {
    if (rp >= t.minRp) matched = t;
  }
  return matched.key;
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

function getEndlessTimingsForAi(elapsedMs) {
  const intensity = Math.min(1, Math.max(0, elapsedMs / 120000));
  const speedMultiplier = Math.min(1.72, 1 + 0.72 * intensity);
  return {
    intensity,
    fallToPauseMs: Math.max(235, Math.round(465 / speedMultiplier)),
    pauseMs: 0,
    dashMs: Math.max(260, Math.round(505 / speedMultiplier)),
    spawnIntervalMs: Math.max(415, Math.round(820 / speedMultiplier)),
  };
}

function getOrDefaultRankedRecord(store, playerId, displayName = "") {
  if (!store.ranked || typeof store.ranked !== "object") store.ranked = {};
  const existing = store.ranked[playerId];
  if (existing) {
    if (displayName && !existing.displayName) existing.displayName = displayName;
    if ((Number(existing.placementPlayed) || 0) >= PLACEMENT_MATCHES_REQUIRED && !existing.tier) {
      existing.tier = tierFromRp(Number(existing.rp) || 0);
    }
    return existing;
  }
  return {
    playerId,
    displayName,
    placementPlayed: 0,
    placementWins: 0,
    placementLosses: 0,
    placementDraws: 0,
    placementPoints: 0,
    rp: 0,
    tier: null,
    wins: 0,
    losses: 0,
    draws: 0,
    updatedAt: null,
  };
}

function syncClientRankedRecord(store, playerId, displayName, clientProfile) {
  const rec = getOrDefaultRankedRecord(store, playerId, displayName);
  if (!clientProfile || typeof clientProfile !== "object") return rec;

  const clientPlayed = Math.max(0, Math.min(PLACEMENT_MATCHES_REQUIRED, Math.floor(Number(clientProfile.placementPlayed) || 0)));
  const clientTier = clientProfile.tier && getTierInfo(clientProfile.tier) ? clientProfile.tier : null;
  const serverPlaced = Boolean(rec.tier) || (Number(rec.placementPlayed) || 0) >= PLACEMENT_MATCHES_REQUIRED;
  const clientPlaced = Boolean(clientTier) || clientPlayed >= PLACEMENT_MATCHES_REQUIRED;

  const serverGames = (Number(rec.wins) || 0) + (Number(rec.draws) || 0) + (Number(rec.losses) || 0);
  const clientGames = Math.max(0, Math.floor(Number(clientProfile.wins) || 0))
    + Math.max(0, Math.floor(Number(clientProfile.draws) || 0))
    + Math.max(0, Math.floor(Number(clientProfile.losses) || 0));

  const shouldAdopt =
    (!serverPlaced && clientPlaced) ||
    (!serverPlaced && !clientPlaced && clientPlayed > (Number(rec.placementPlayed) || 0)) ||
    (serverPlaced && clientPlaced && clientGames > serverGames);

  if (shouldAdopt) {
    rec.placementPlayed = clientPlaced ? PLACEMENT_MATCHES_REQUIRED : clientPlayed;
    rec.placementWins = Math.max(0, Math.floor(Number(clientProfile.placementWins) || 0));
    rec.placementLosses = Math.max(0, Math.floor(Number(clientProfile.placementLosses) || 0));
    rec.placementDraws = Math.max(0, Math.floor(Number(clientProfile.placementDraws) || 0));
    rec.placementPoints = Math.max(0, Math.floor(Number(clientProfile.placementPoints) || 0));
    rec.wins = Math.max(0, Math.floor(Number(clientProfile.wins) || 0));
    rec.losses = Math.max(0, Math.floor(Number(clientProfile.losses) || 0));
    rec.draws = Math.max(0, Math.floor(Number(clientProfile.draws) || 0));
    rec.rp = Math.max(0, Math.floor(Number(clientProfile.rp) || 0));
    rec.tier = clientPlaced ? (clientTier || tierFromRp(rec.rp)) : null;
    rec.displayName = displayName || rec.displayName || "";
    rec.updatedAt = new Date().toISOString();
    store.ranked[playerId] = rec;
    writeStore(store);
  }
  return rec;
}

function serializeRankedProfile(record) {
  const info = record && record.tier ? getTierInfo(record.tier) : null;
  return {
    playerId: record.playerId,
    displayName: record.displayName || "",
    placementPlayed: Number(record.placementPlayed) || 0,
    placementRequired: PLACEMENT_MATCHES_REQUIRED,
    placementWins: Number(record.placementWins) || 0,
    placementLosses: Number(record.placementLosses) || 0,
    placementDraws: Number(record.placementDraws) || 0,
    tier: info ? info.key : null,
    tierName: info ? info.name : "배치고사",
    tierImage: info ? info.image : "",
    rp: Number(record.rp) || 0,
    wins: Number(record.wins) || 0,
    losses: Number(record.losses) || 0,
    draws: Number(record.draws) || 0,
  };
}

function chooseAiTierForPlayer(record) {
  if (record && record.tier && AI_TIER_PROFILES[record.tier]) {
    return record.tier;
  }
  const played = record ? Number(record.placementPlayed) || 0 : 0;
  const wins = record ? Number(record.placementWins) || 0 : 0;
  if (played === 0 || wins === 0) return "bronze";
  if (wins <= 2) return "silver";
  if (wins === 3) return "gold";
  return "diamond";
}

function recordRankedMatchOutcome(match) {
  if (!match || match.queueType !== "ranked") return null;
  const store = readStore();
  if (!store.ranked || typeof store.ranked !== "object") store.ranked = {};
  const updates = {};

  for (const pid of match.order) {
    const pState = match.players[pid];
    if (!pState || pState.isBot) continue;

    const record = getOrDefaultRankedRecord(store, pid, pState.displayName);
    const before = serializeRankedProfile(record);
    const isDraw = !match.winnerId;
    const isWin = match.winnerId === pid;
    let justPlaced = false;
    let rpDelta = 0;

    if (isWin) record.wins += 1;
    else if (isDraw) record.draws += 1;
    else record.losses += 1;

    if (record.placementPlayed < PLACEMENT_MATCHES_REQUIRED) {
      record.placementPlayed += 1;
      if (isWin) record.placementWins += 1;
      else if (isDraw) record.placementDraws += 1;
      else record.placementLosses += 1;

      const basePts = isWin ? 100 : isDraw ? 55 : 20;
      const perfBonus = Math.min(20, Math.floor((pState.score || 0) / 450)) + (pState.lives || 0) * 6;
      record.placementPoints += basePts + perfBonus;

      if (record.placementPlayed >= PLACEMENT_MATCHES_REQUIRED) {
        justPlaced = true;
        const pts = record.placementPoints;
        if (pts >= 540) {
          record.tier = "se";
          record.rp = 2250;
        } else if (pts >= 430) {
          record.tier = "diamond";
          record.rp = 1880;
        } else if (pts >= 320) {
          record.tier = "gold";
          record.rp = 1480;
        } else if (pts >= 210) {
          record.tier = "silver";
          record.rp = 1080;
        } else {
          record.tier = "bronze";
          record.rp = 720;
        }
      }
    } else {
      const prevRp = record.rp;
      if (isWin) record.rp += 45;
      else if (isDraw) record.rp += 10;
      else record.rp = Math.max(0, record.rp - 30);
      rpDelta = record.rp - prevRp;
      record.tier = tierFromRp(record.rp);
    }

    record.displayName = pState.displayName || record.displayName;
    record.updatedAt = new Date().toISOString();
    store.ranked[pid] = record;

    updates[pid] = {
      before,
      after: serializeRankedProfile(record),
      justPlaced,
      rpDelta,
    };
  }

  writeStore(store);
  return updates;
}

// ==================== 1v1 MULTIPLAYER IN-MEMORY STATE ====================
const multiQueues = { ranked: [], casual: [] }; // [{ playerId, displayName, queueType, tier, joinedAt, botTimer }]
const multiMatches = new Map(); // matchId -> match
const playerMatchMap = new Map(); // playerId -> matchId
const sseClients = new Map(); // playerId -> Set<res>

function sendSseEvent(playerId, eventName, payload) {
  const clients = sseClients.get(playerId);
  if (!clients || clients.size === 0) return;
  const chunk = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try {
      res.write(chunk);
    } catch (_err) {
      clients.delete(res);
    }
  }
}

function serializeMatch(match) {
  if (!match) return null;
  const players = {};
  for (const [id, p] of Object.entries(match.players)) {
    const tInfo = p.tier ? getTierInfo(p.tier) : null;
    players[id] = {
      playerId: p.playerId,
      displayName: p.displayName,
      isBot: Boolean(p.isBot),
      tier: tInfo ? tInfo.key : null,
      tierName: tInfo ? tInfo.name : "배치고사",
      tierImage: tInfo ? tInfo.image : "",
      lives: p.lives,
      score: p.score,
      combo: p.combo,
      maxCombo: p.maxCombo,
      hits: p.hits,
    };
  }
  return {
    matchId: match.matchId,
    queueType: match.queueType,
    isBotMatch: Boolean(match.isBotMatch),
    status: match.status,
    seed: match.seed,
    countdownMs: MULTI_COUNTDOWN_MS,
    startedAt: match.startedAt,
    endsAt: match.endsAt,
    maxDurationMs: MULTI_MAX_DURATION_MS,
    maxLives: MULTI_MAX_LIVES,
    winnerId: match.winnerId,
    finishReason: match.finishReason,
    rankedUpdates: match.rankedUpdates || null,
    players,
    serverNow: Date.now(),
  };
}

function broadcastMatch(match, eventName = "match_state") {
  const snapshot = serializeMatch(match);
  for (const playerId of match.order) {
    if (match.players[playerId] && match.players[playerId].isBot) continue;
    sendSseEvent(playerId, eventName, snapshot);
  }
  return snapshot;
}

function finishMultiMatch(match, winnerId, finishReason) {
  if (!match || match.status !== "active") return serializeMatch(match);
  match.status = "finished";
  match.winnerId = winnerId || null;
  match.finishReason = finishReason;
  match.finishedAt = Date.now();
  if (match.timeoutTimer) {
    clearTimeout(match.timeoutTimer);
    match.timeoutTimer = null;
  }
  if (match.aiInterval) {
    clearInterval(match.aiInterval);
    match.aiInterval = null;
  }
  for (const pid of match.order) {
    if (playerMatchMap.get(pid) === match.matchId) {
      playerMatchMap.delete(pid);
    }
  }
  if (match.queueType === "ranked") {
    match.rankedUpdates = recordRankedMatchOutcome(match);
  }
  setTimeout(() => {
    multiMatches.delete(match.matchId);
  }, 60000).unref();
  return broadcastMatch(match, "match_finished");
}

function evaluateMatchTimeoutAndStale(match) {
  if (!match || match.status !== "active") return false;
  const now = Date.now();
  if (now >= match.endsAt) {
    finishMultiMatch(match, null, "timeout_draw");
    return true;
  }
  if (now >= match.startedAt) {
    const [pA, pB] = match.order.map((id) => match.players[id]);
    const aStale = !pA.isBot && now - pA.lastSeen > MULTI_PLAYER_STALE_MS;
    const bStale = !pB.isBot && now - pB.lastSeen > MULTI_PLAYER_STALE_MS;
    if (aStale && !bStale) {
      finishMultiMatch(match, pB.playerId, "opponent_left");
      return true;
    }
    if (bStale && !aStale) {
      finishMultiMatch(match, pA.playerId, "opponent_left");
      return true;
    }
    if (aStale && bStale) {
      finishMultiMatch(match, null, "timeout_draw");
      return true;
    }
  }
  return false;
}

function startAiMatchSimulation(match, botId, humanId, aiTier) {
  const aiCfg = AI_TIER_PROFILES[aiTier] || AI_TIER_PROFILES.silver;
  const chartRng = createSeededRng(match.seed);
  const aiRollRng = createSeededRng((match.seed ^ 0x9e3779b9) >>> 0);

  let nextSpawnAt = 600;
  let notesSinceBoss = 0;
  let nonHoldStreak = 0;
  let lastLane = -1;
  const pendingEvents = [];

  function generateWavesUntil(targetElapsed) {
    while (nextSpawnAt <= targetElapsed + 1500) {
      const elapsed = nextSpawnAt;
      const timings = getEndlessTimingsForAi(elapsed);

      if (notesSinceBoss >= 14) {
        notesSinceBoss = 0;
        const bossDelay = timings.fallToPauseMs + timings.pauseMs + timings.dashMs + 150;
        const bossStart = elapsed + bossDelay;
        chartRng(); // requiredTaps
        pendingEvents.push({ type: "boss", at: bossStart + 2500 });
        nextSpawnAt = bossStart + 2500 + 520;
        continue;
      }

      const isDual = chartRng() < 0.24;
      const noteCount = isDual ? 2 : 1;
      if (isDual) {
        chartRng();
        chartRng();
        lastLane = 2;
      } else {
        const lane = Math.floor(chartRng() * 4);
        if (lane === lastLane && chartRng() < 0.65) chartRng();
        lastLane = lane;
      }

      const alignAt = elapsed + timings.fallToPauseMs + timings.pauseMs + timings.dashMs;
      const isHold = nonHoldStreak >= 3 || chartRng() < 0.36;
      nonHoldStreak = isHold ? 0 : nonHoldStreak + 1;
      const holdDurationMs = isHold
        ? Math.max(380, Math.round((640 + chartRng() * 260) / (1 + 0.45 * timings.intensity)))
        : 0;

      for (let i = 0; i < noteCount; i += 1) {
        chartRng(); // shape
        pendingEvents.push({
          type: "note",
          at: isHold ? alignAt + holdDurationMs : alignAt,
          isHold,
        });
      }

      notesSinceBoss += 1;
      nextSpawnAt =
        elapsed +
        timings.spawnIntervalMs +
        Math.round(holdDurationMs * 0.85) +
        (isDual ? Math.round(timings.spawnIntervalMs * 0.2) : 0);
    }
  }

  let lastBroadcastAt = 0;
  match.aiInterval = setInterval(() => {
    if (match.status !== "active") {
      clearInterval(match.aiInterval);
      match.aiInterval = null;
      return;
    }
    const now = Date.now();
    if (now < match.startedAt) return;
    if (evaluateMatchTimeoutAndStale(match)) return;

    const elapsed = now - match.startedAt;
    generateWavesUntil(elapsed);

    const bot = match.players[botId];
    bot.lastSeen = now;
    let changed = false;
    let lifeLost = false;

    while (pendingEvents.length > 0 && pendingEvents[0].at <= elapsed) {
      const ev = pendingEvents.shift();
      if (ev.type === "boss") {
        if (aiRollRng() < aiCfg.bossClearRate) {
          bot.hits += 1;
          bot.combo += 1;
          if (bot.combo > bot.maxCombo) bot.maxCombo = bot.combo;
          bot.score += 500 + Math.floor(aiCfg.perfectRate * 140);
        } else {
          bot.combo = 0;
          bot.lives = Math.max(0, bot.lives - 1);
          lifeLost = true;
        }
        changed = true;
      } else {
        const missProb = aiCfg.missRate + (ev.isHold ? aiCfg.holdExtraMiss : 0);
        if (aiRollRng() < missProb) {
          bot.combo = 0;
          bot.lives = Math.max(0, bot.lives - 1);
          lifeLost = true;
        } else {
          const isPerfect = aiRollRng() < aiCfg.perfectRate;
          bot.hits += ev.isHold ? 2 : 1;
          bot.combo += ev.isHold ? 2 : 1;
          if (bot.combo > bot.maxCombo) bot.maxCombo = bot.combo;
          const base = ev.isHold ? (isPerfect ? 260 : 175) : isPerfect ? 120 : 90;
          bot.score += base + Math.min(bot.combo, 30) * 10;
        }
        changed = true;
      }

      if (bot.lives <= 0) {
        const human = match.players[humanId];
        if (human && human.lives > 0) {
          finishMultiMatch(match, humanId, "knockout");
        } else {
          finishMultiMatch(match, null, "double_ko_draw");
        }
        return;
      }
    }

    if (changed && (lifeLost || now - lastBroadcastAt >= 480)) {
      lastBroadcastAt = now;
      broadcastMatch(match, "match_state");
    }
  }, 240);
  match.aiInterval.unref();
}

function createAndStartMatch({ p1, p2, queueType, isBotMatch = false, aiTier = null }) {
  const now = Date.now();
  const matchId = `m_${crypto.randomBytes(6).toString("hex")}`;
  const seed = crypto.randomInt(1, 2147483647);
  const startedAt = now + MULTI_COUNTDOWN_MS;
  const endsAt = startedAt + MULTI_MAX_DURATION_MS;

  const match = {
    matchId,
    queueType,
    isBotMatch,
    status: "active",
    seed,
    createdAt: now,
    startedAt,
    endsAt,
    winnerId: null,
    finishReason: null,
    rankedUpdates: null,
    order: [p1.playerId, p2.playerId],
    players: {
      [p1.playerId]: {
        playerId: p1.playerId,
        displayName: p1.displayName,
        isBot: Boolean(p1.isBot),
        tier: p1.tier || null,
        lives: MULTI_MAX_LIVES,
        score: 0,
        combo: 0,
        maxCombo: 0,
        hits: 0,
        lastSeen: now,
      },
      [p2.playerId]: {
        playerId: p2.playerId,
        displayName: p2.displayName,
        isBot: Boolean(p2.isBot),
        tier: p2.tier || null,
        lives: MULTI_MAX_LIVES,
        score: 0,
        combo: 0,
        maxCombo: 0,
        hits: 0,
        lastSeen: now,
      },
    },
    timeoutTimer: null,
    aiInterval: null,
  };

  match.timeoutTimer = setTimeout(() => {
    finishMultiMatch(match, null, "timeout_draw");
  }, MULTI_COUNTDOWN_MS + MULTI_MAX_DURATION_MS);
  match.timeoutTimer.unref();

  multiMatches.set(matchId, match);
  if (!p1.isBot) playerMatchMap.set(p1.playerId, matchId);
  if (!p2.isBot) playerMatchMap.set(p2.playerId, matchId);

  if (isBotMatch && p2.isBot) {
    startAiMatchSimulation(match, p2.playerId, p1.playerId, aiTier || p2.tier || "silver");
  }

  return broadcastMatch(match, "match_found");
}

function removeFromQueue(playerId) {
  for (const qType of ["ranked", "casual"]) {
    const q = multiQueues[qType];
    for (let i = q.length - 1; i >= 0; i -= 1) {
      if (q[i].playerId === playerId) {
        if (q[i].botTimer) clearTimeout(q[i].botTimer);
        q.splice(i, 1);
      }
    }
  }
}

function findWaitingEntry(playerId) {
  for (const qType of ["ranked", "casual"]) {
    const found = multiQueues[qType].find((q) => q.playerId === playerId);
    if (found) return found;
  }
  return null;
}

function pruneStaleQueue(queueType) {
  const now = Date.now();
  const q = multiQueues[queueType];
  for (let i = q.length - 1; i >= 0; i -= 1) {
    const lastActive = q[i].lastSeen || q[i].joinedAt;
    if (now - lastActive > MULTI_QUEUE_STALE_MS) {
      if (q[i].botTimer) clearTimeout(q[i].botTimer);
      q.splice(i, 1);
    }
  }
}

function createAiMatchForPlayer({ playerId, displayName, queueType, clientRankedProfile = null }) {
  const store = readStore();
  const rankedRecord = syncClientRankedRecord(store, playerId, displayName, clientRankedProfile);
  const aiTier = chooseAiTierForPlayer(rankedRecord);
  const aiCfg = AI_TIER_PROFILES[aiTier] || AI_TIER_PROFILES.silver;

  const matchSnapshot = createAndStartMatch({
    p1: {
      playerId,
      displayName,
      isBot: false,
      tier: rankedRecord.tier || null,
    },
    p2: {
      playerId: `ai_${aiTier}_${crypto.randomBytes(3).toString("hex")}`,
      displayName: aiCfg.label,
      isBot: true,
      tier: aiTier,
    },
    queueType,
    isBotMatch: true,
    aiTier,
  });

  return { matchSnapshot, rankedRecord };
}

function pairWithAiBot(playerId, queueType) {
  const q = multiQueues[queueType];
  const idx = q.findIndex((entry) => entry.playerId === playerId);
  if (idx === -1) return;
  const [human] = q.splice(idx, 1);
  if (human.botTimer) clearTimeout(human.botTimer);
  createAiMatchForPlayer({
    playerId: human.playerId,
    displayName: human.displayName,
    queueType,
  });
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
};

function ensureStoreFile() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(SCORES_FILE)) {
    fs.writeFileSync(SCORES_FILE, JSON.stringify({ players: {}, ranked: {}, economy: {} }, null, 2), "utf8");
  }
}

function readStore() {
  ensureStoreFile();
  try {
    const raw = fs.readFileSync(SCORES_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.players === "object" && parsed.players !== null) {
      if (!parsed.ranked || typeof parsed.ranked !== "object") parsed.ranked = {};
      if (!parsed.economy || typeof parsed.economy !== "object") parsed.economy = {};
      return parsed;
    }
  } catch (_err) {
    // Fall back to empty store if file was corrupted
  }
  return { players: {}, ranked: {}, economy: {} };
}

const SKIN_CATALOG = {
  "classic-se": { id: "classic-se", name: "클래식 SE", rarity: "common", price: 0 },
  "metal-se": { id: "metal-se", name: "메탈 SE", rarity: "rare", price: 80 },
};
const claimedRewardRuns = new Set();

function calculateCoinsEarned({ elapsedMs = 0, hits = 0, bossesCleared = 0 } = {}) {
  const sec = Math.max(0, Math.min(3600, Number(elapsedMs) || 0)) / 1000;
  const h = Math.max(0, Math.min(20000, Number(hits) || 0));
  const bosses = Math.max(0, Math.min(200, Number(bossesCleared) || 0));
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

function getOrDefaultEconomyRecord(store, playerId) {
  if (!store.economy || typeof store.economy !== "object") store.economy = {};
  const existing = store.economy[playerId];
  if (existing && typeof existing === "object") {
    const owned = Array.isArray(existing.ownedSkins) ? existing.ownedSkins.filter((s) => SKIN_CATALOG[s]) : [];
    if (!owned.includes("classic-se")) owned.unshift("classic-se");
    const equipped = SKIN_CATALOG[existing.equippedSkin] && owned.includes(existing.equippedSkin)
      ? existing.equippedSkin
      : "classic-se";
    return {
      playerId,
      coins: Math.max(0, Math.floor(Number(existing.coins) || 0)),
      ownedSkins: owned,
      equippedSkin: equipped,
      updatedAt: existing.updatedAt || null,
    };
  }
  return {
    playerId,
    coins: 0,
    ownedSkins: ["classic-se"],
    equippedSkin: "classic-se",
    updatedAt: null,
  };
}

function writeStore(store) {
  ensureStoreFile();
  const tmpFile = `${SCORES_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), "utf8");
  fs.renameSync(tmpFile, SCORES_FILE);
}

function computeStats(store, playerId, overrideScore = null) {
  const entries = Object.values(store.players).filter(
    (item) => item && Number.isFinite(item.bestScore) && item.bestScore > 0
  );
  const totalPlayers = entries.length;
  const playerRecord = playerId ? store.players[playerId] : null;
  const storedBest = playerRecord ? Number(playerRecord.bestScore) || 0 : 0;
  const queryScore = Number.isFinite(overrideScore) && overrideScore > 0 ? Math.floor(overrideScore) : 0;
  const targetScore = Math.max(storedBest, queryScore);

  if (totalPlayers === 0 || targetScore <= 0) {
    return {
      hasScore: false,
      bestScore: targetScore,
      rank: null,
      totalPlayers,
      percentile: null,
    };
  }

  let higherCount = 0;
  for (const entry of entries) {
    if (entry.bestScore > targetScore) {
      higherCount += 1;
    }
  }

  const rank = higherCount + 1;
  let percentile;
  if (higherCount === 0) {
    percentile = totalPlayers === 1 ? 1 : Math.max(0.1, Number(((1 / totalPlayers) * 100).toFixed(1)));
  } else {
    percentile = Math.min(100, Number(((rank / totalPlayers) * 100).toFixed(1)));
  }

  return {
    hasScore: true,
    bestScore: targetScore,
    rank,
    totalPlayers,
    percentile,
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 16384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch (_err) {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(safePath);
  } catch (_err) {
    res.writeHead(400);
    res.end("Bad Request");
    return;
  }

  const resolved = path.resolve(ROOT_DIR, `.${decodedPath}`);
  if (!resolved.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  // Only allow serving client files, never server.js, package.json, or data/
  const rel = path.relative(ROOT_DIR, resolved);
  if (
    rel === "server.js" ||
    rel === "package.json" ||
    rel === "data" ||
    rel.startsWith(`data${path.sep}`)
  ) {
    res.writeHead(404);
    res.end("Not Found");
    return;
  }

  fs.stat(resolved, (err, stat) => {
    if (err || !stat.isFile()) {
      // Fallback to index.html for unknown page routes (non-asset)
      const fallback = path.join(ROOT_DIR, "index.html");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      fs.createReadStream(fallback).pipe(res);
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const rangeHeader = req.headers.range;

    if (rangeHeader && ext === ".mp3") {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? parseInt(match[2], 10) : stat.size - 1;
        if (start < stat.size && end < stat.size && start <= end) {
          res.writeHead(206, {
            "Content-Type": contentType,
            "Content-Range": `bytes ${start}-${end}/${stat.size}`,
            "Accept-Ranges": "bytes",
            "Content-Length": end - start + 1,
          });
          fs.createReadStream(resolved, { start, end }).pipe(res);
          return;
        }
      }
    }

    const headers = {
      "Content-Type": contentType,
      "Content-Length": stat.size,
      "Accept-Ranges": "bytes",
    };
    if (ext === ".html" || ext === ".js" || ext === ".css") {
      headers["Cache-Control"] = "no-store";
    }
    res.writeHead(200, headers);
    fs.createReadStream(resolved).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const { pathname } = url;

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    res.end();
    return;
  }

  if (pathname === "/api/health" && (req.method === "GET" || req.method === "HEAD")) {
    const store = readStore();
    const totalPlayers = Object.keys(store.players).length;
    if (req.method === "HEAD") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end();
      return;
    }
    sendJson(res, 200, { ok: true, totalPlayers });
    return;
  }

  if (pathname === "/api/scores" && req.method === "GET") {
    const store = readStore();
    const sorted = Object.values(store.players)
      .filter((p) => p && p.bestScore > 0)
      .sort((a, b) => b.bestScore - a.bestScore);
    sendJson(res, 200, {
      totalPlayers: sorted.length,
      topScores: sorted.slice(0, 50),
    });
    return;
  }

  if (pathname === "/api/percentile" && req.method === "GET") {
    const playerId = (url.searchParams.get("playerId") || "").trim().slice(0, 80);
    const rawScore = url.searchParams.get("score");
    const overrideScore = rawScore !== null ? Number(rawScore) : null;
    const store = readStore();
    const stats = computeStats(store, playerId, overrideScore);
    sendJson(res, 200, stats);
    return;
  }

  if (pathname === "/api/scores" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const playerId = String(body.playerId || "").trim().slice(0, 80);
      const displayName = String(body.displayName || "").trim().slice(0, 40);
      const score = Number(body.score);
      const maxCombo = Math.max(0, Math.floor(Number(body.maxCombo) || 0));

      if (!playerId) {
        sendJson(res, 400, { error: "playerId is required" });
        return;
      }
      if (!Number.isFinite(score) || score < 0) {
        sendJson(res, 400, { error: "valid non-negative score is required" });
        return;
      }

      const cleanScore = Math.floor(score);
      const store = readStore();
      const existing = store.players[playerId];
      const bestScore = Math.max(existing ? Number(existing.bestScore) || 0 : 0, cleanScore);
      const bestCombo = Math.max(existing ? Number(existing.maxCombo) || 0 : 0, maxCombo);

      store.players[playerId] = {
        playerId,
        displayName: displayName || (existing && existing.displayName) || "",
        bestScore,
        maxCombo: bestCombo,
        updatedAt: new Date().toISOString(),
      };
      writeStore(store);

      const stats = computeStats(store, playerId, bestScore);
      sendJson(res, 200, stats);
    } catch (err) {
      sendJson(res, 400, { error: err.message || "Bad Request" });
    }
    return;
  }

  // ==================== RANKED PROFILE & 1v1 MULTIPLAYER ROUTES ====================
  if (pathname === "/api/ranked/profile" && req.method === "GET") {
    const playerId = (url.searchParams.get("playerId") || "").trim().slice(0, 80);
    if (!playerId) {
      sendJson(res, 400, { error: "playerId is required" });
      return;
    }
    const store = readStore();
    const record = getOrDefaultRankedRecord(store, playerId);
    sendJson(res, 200, serializeRankedProfile(record));
    return;
  }

  if (pathname === "/api/multi/stream" && req.method === "GET") {
    const playerId = (url.searchParams.get("playerId") || "").trim().slice(0, 80);
    if (!playerId) {
      sendJson(res, 400, { error: "playerId is required" });
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "Access-Control-Allow-Origin": "*",
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, serverNow: Date.now() })}\n\n`);

    if (!sseClients.has(playerId)) {
      sseClients.set(playerId, new Set());
    }
    sseClients.get(playerId).add(res);

    const activeMatchId = playerMatchMap.get(playerId);
    const activeMatch = activeMatchId ? multiMatches.get(activeMatchId) : null;
    if (activeMatch && activeMatch.status === "active") {
      res.write(`event: match_found\ndata: ${JSON.stringify(serializeMatch(activeMatch))}\n\n`);
    }

    const pingTimer = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch (_err) {
        clearInterval(pingTimer);
      }
    }, 15000);

    req.on("close", () => {
      clearInterval(pingTimer);
      const set = sseClients.get(playerId);
      if (set) {
        set.delete(res);
        if (set.size === 0) sseClients.delete(playerId);
      }
    });
    return;
  }

  if (pathname === "/api/multi/queue" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const playerId = String(body.playerId || "").trim().slice(0, 80);
      const displayName = String(body.displayName || "").trim().slice(0, 24) || "플레이어";
      const queueType = body.queueType === "ranked" ? "ranked" : "casual";
      const botWaitMs = Number.isFinite(Number(body.botWaitMs)) && Number(body.botWaitMs) >= 100
        ? Math.min(MULTI_BOT_WAIT_MS, Math.floor(Number(body.botWaitMs)))
        : MULTI_BOT_WAIT_MS;
      if (!playerId) {
        sendJson(res, 400, { error: "playerId is required" });
        return;
      }

      pruneStaleQueue(queueType);
      const existingMatchId = playerMatchMap.get(playerId);
      const existingMatch = existingMatchId ? multiMatches.get(existingMatchId) : null;
      if (existingMatch && existingMatch.status === "active") {
        existingMatch.players[playerId].lastSeen = Date.now();
        sendJson(res, 200, { status: "matched", match: serializeMatch(existingMatch) });
        return;
      }
      playerMatchMap.delete(playerId);
      removeFromQueue(playerId);

      const store = readStore();
      const rankedRecord = syncClientRankedRecord(store, playerId, displayName, body.rankedProfile);
      const queue = multiQueues[queueType];

      if (queue.length > 0) {
        const opponent = queue.shift();
        if (opponent.botTimer) clearTimeout(opponent.botTimer);
        const snapshot = createAndStartMatch({
          p1: {
            playerId: opponent.playerId,
            displayName: opponent.displayName,
            isBot: false,
            tier: opponent.tier || null,
          },
          p2: {
            playerId,
            displayName,
            isBot: false,
            tier: rankedRecord.tier || null,
          },
          queueType,
          isBotMatch: false,
        });
        sendJson(res, 200, {
          status: "matched",
          match: snapshot,
          rankedProfile: serializeRankedProfile(rankedRecord),
        });
        return;
      }

      const joinedAt = Date.now();
      queue.push({
        playerId,
        displayName,
        queueType,
        tier: rankedRecord.tier || null,
        joinedAt,
        lastSeen: joinedAt,
        botTimer: null,
      });

      sendJson(res, 200, {
        status: "waiting",
        queueType,
        queueSize: queue.length,
        serverNow: joinedAt,
        rankedProfile: serializeRankedProfile(rankedRecord),
      });
    } catch (err) {
      sendJson(res, 400, { error: err.message || "Bad Request" });
    }
    return;
  }

  if (pathname === "/api/multi/ai" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const playerId = String(body.playerId || "").trim().slice(0, 80);
      const displayName = String(body.displayName || "").trim().slice(0, 24) || "플레이어";
      const queueType = body.queueType === "ranked" ? "ranked" : "casual";
      if (!playerId) {
        sendJson(res, 400, { error: "playerId is required" });
        return;
      }

      const existingMatchId = playerMatchMap.get(playerId);
      const existingMatch = existingMatchId ? multiMatches.get(existingMatchId) : null;
      if (existingMatch && existingMatch.status === "active") {
        existingMatch.players[playerId].lastSeen = Date.now();
        sendJson(res, 200, { status: "matched", match: serializeMatch(existingMatch) });
        return;
      }
      playerMatchMap.delete(playerId);
      removeFromQueue(playerId);

      const { matchSnapshot, rankedRecord } = createAiMatchForPlayer({
        playerId,
        displayName,
        queueType,
        clientRankedProfile: body.rankedProfile,
      });
      sendJson(res, 200, {
        status: "matched",
        match: matchSnapshot,
        rankedProfile: serializeRankedProfile(rankedRecord),
      });
    } catch (err) {
      sendJson(res, 400, { error: err.message || "Bad Request" });
    }
    return;
  }

  if (pathname === "/api/multi/status" && req.method === "GET") {
    const playerId = (url.searchParams.get("playerId") || "").trim().slice(0, 80);
    const matchIdParam = (url.searchParams.get("matchId") || "").trim().slice(0, 80);
    if (!playerId) {
      sendJson(res, 400, { error: "playerId is required" });
      return;
    }

    const resolvedMatchId = matchIdParam || playerMatchMap.get(playerId);
    const match = resolvedMatchId ? multiMatches.get(resolvedMatchId) : null;
    if (match && match.players[playerId]) {
      match.players[playerId].lastSeen = Date.now();
      evaluateMatchTimeoutAndStale(match);
      sendJson(res, 200, {
        status: match.status === "finished" ? "finished" : "matched",
        match: serializeMatch(match),
      });
      return;
    }

    const qEntry = findWaitingEntry(playerId);
    if (qEntry) {
      qEntry.lastSeen = Date.now();
      sendJson(res, 200, {
        status: "waiting",
        queueType: qEntry.queueType,
        queueSize: multiQueues[qEntry.queueType].length,
        serverNow: Date.now(),
      });
      return;
    }

    sendJson(res, 200, { status: "idle", match: null });
    return;
  }

  if (pathname === "/api/multi/state" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const matchId = String(body.matchId || "").trim().slice(0, 80);
      const playerId = String(body.playerId || "").trim().slice(0, 80);
      const match = multiMatches.get(matchId);
      if (!match || !match.players[playerId]) {
        sendJson(res, 404, { error: "Match not found" });
        return;
      }

      const player = match.players[playerId];
      player.lastSeen = Date.now();

      if (match.status === "active") {
        const nextLives = Math.max(0, Math.min(MULTI_MAX_LIVES, Math.floor(Number(body.lives) ?? player.lives)));
        player.lives = Math.min(player.lives, nextLives);
        player.score = Math.max(player.score, Math.floor(Number(body.score) || 0));
        player.combo = Math.max(0, Math.floor(Number(body.combo) || 0));
        player.maxCombo = Math.max(player.maxCombo, Math.floor(Number(body.maxCombo) || 0));
        player.hits = Math.max(player.hits, Math.floor(Number(body.hits) || 0));

        if (!evaluateMatchTimeoutAndStale(match)) {
          const opponentId = match.order.find((id) => id !== playerId);
          const opponent = opponentId ? match.players[opponentId] : null;
          if (player.lives <= 0) {
            if (opponent && opponent.lives > 0) {
              finishMultiMatch(match, opponent.playerId, "knockout");
            } else {
              finishMultiMatch(match, null, "double_ko_draw");
            }
          } else {
            broadcastMatch(match, "match_state");
          }
        }
      }

      sendJson(res, 200, { match: serializeMatch(match) });
    } catch (err) {
      sendJson(res, 400, { error: err.message || "Bad Request" });
    }
    return;
  }

  if (pathname === "/api/multi/leave" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const playerId = String(body.playerId || "").trim().slice(0, 80);
      const matchId = String(body.matchId || "").trim().slice(0, 80);
      if (playerId) removeFromQueue(playerId);

      const resolvedId = matchId || (playerId ? playerMatchMap.get(playerId) : "");
      const match = resolvedId ? multiMatches.get(resolvedId) : null;
      if (match && match.status === "active" && match.players[playerId]) {
        const opponentId = match.order.find((id) => id !== playerId);
        finishMultiMatch(match, opponentId || null, "opponent_left");
      } else if (playerId) {
        playerMatchMap.delete(playerId);
      }

      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 400, { error: err.message || "Bad Request" });
    }
    return;
  }

  // ==================== ECONOMY & SKIN SHOP ROUTES ====================
  if (pathname === "/api/economy/profile" && req.method === "GET") {
    const playerId = (url.searchParams.get("playerId") || "").trim().slice(0, 80);
    if (!playerId) {
      sendJson(res, 400, { error: "playerId is required" });
      return;
    }
    const store = readStore();
    const profile = getOrDefaultEconomyRecord(store, playerId);
    sendJson(res, 200, profile);
    return;
  }

  if (pathname === "/api/economy/reward" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const playerId = String(body.playerId || "").trim().slice(0, 80);
      const runId = String(body.runId || "").trim().slice(0, 120);
      if (!playerId) {
        sendJson(res, 400, { error: "playerId is required" });
        return;
      }

      const store = readStore();
      const record = getOrDefaultEconomyRecord(store, playerId);
      const claimKey = runId ? `${playerId}:${runId}` : "";
      if (claimKey && claimedRewardRuns.has(claimKey)) {
        sendJson(res, 200, { earnedCoins: 0, profile: record });
        return;
      }

      const earnedCoins = calculateCoinsEarned({
        elapsedMs: body.elapsedMs,
        hits: body.hits,
        bossesCleared: body.bossesCleared,
      });
      if (claimKey) {
        if (claimedRewardRuns.size > 5000) claimedRewardRuns.clear();
        claimedRewardRuns.add(claimKey);
      }

      record.coins += earnedCoins;
      record.updatedAt = new Date().toISOString();
      store.economy[playerId] = record;
      writeStore(store);
      sendJson(res, 200, { earnedCoins, profile: record });
    } catch (err) {
      sendJson(res, 400, { error: err.message || "Bad Request" });
    }
    return;
  }

  if (pathname === "/api/economy/purchase" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const playerId = String(body.playerId || "").trim().slice(0, 80);
      const skinId = String(body.skinId || "").trim();
      const skin = SKIN_CATALOG[skinId];
      if (!playerId || !skin) {
        sendJson(res, 400, { error: "valid playerId and skinId are required" });
        return;
      }

      const store = readStore();
      const record = getOrDefaultEconomyRecord(store, playerId);
      if (!record.ownedSkins.includes(skinId)) {
        if (record.coins < skin.price) {
          sendJson(res, 400, { error: "insufficient_coins", profile: record });
          return;
        }
        record.coins -= skin.price;
        record.ownedSkins.push(skinId);
      }
      record.equippedSkin = skinId;
      record.updatedAt = new Date().toISOString();
      store.economy[playerId] = record;
      writeStore(store);
      sendJson(res, 200, { ok: true, profile: record });
    } catch (err) {
      sendJson(res, 400, { error: err.message || "Bad Request" });
    }
    return;
  }

  if (pathname === "/api/economy/equip" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const playerId = String(body.playerId || "").trim().slice(0, 80);
      const skinId = String(body.skinId || "").trim();
      const skin = SKIN_CATALOG[skinId];
      if (!playerId || !skin) {
        sendJson(res, 400, { error: "valid playerId and skinId are required" });
        return;
      }

      const store = readStore();
      const record = getOrDefaultEconomyRecord(store, playerId);
      if (!record.ownedSkins.includes(skinId)) {
        sendJson(res, 403, { error: "skin_not_owned", profile: record });
        return;
      }
      record.equippedSkin = skinId;
      record.updatedAt = new Date().toISOString();
      store.economy[playerId] = record;
      writeStore(store);
      sendJson(res, 200, { ok: true, profile: record });
    } catch (err) {
      sendJson(res, 400, { error: err.message || "Bad Request" });
    }
    return;
  }

  serveStatic(req, res, pathname);
});

if (require.main === module) {
  ensureStoreFile();
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`SE PLAY server running on http://localhost:${PORT} (0.0.0.0:${PORT})`);
  });
}

module.exports = { server, readStore, writeStore, computeStats };
