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
const MULTI_QUEUE_STALE_MS = 30000;
const MULTI_PLAYER_STALE_MS = 18000;

// ==================== 1v1 MULTIPLAYER IN-MEMORY STATE ====================
const multiQueue = []; // [{ playerId, displayName, joinedAt }]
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
    players[id] = {
      playerId: p.playerId,
      displayName: p.displayName,
      lives: p.lives,
      score: p.score,
      combo: p.combo,
      maxCombo: p.maxCombo,
      hits: p.hits,
    };
  }
  return {
    matchId: match.matchId,
    status: match.status,
    seed: match.seed,
    countdownMs: MULTI_COUNTDOWN_MS,
    startedAt: match.startedAt,
    endsAt: match.endsAt,
    maxDurationMs: MULTI_MAX_DURATION_MS,
    maxLives: MULTI_MAX_LIVES,
    winnerId: match.winnerId,
    finishReason: match.finishReason,
    players,
    serverNow: Date.now(),
  };
}

function broadcastMatch(match, eventName = "match_state") {
  const snapshot = serializeMatch(match);
  for (const playerId of match.order) {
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
  for (const pid of match.order) {
    if (playerMatchMap.get(pid) === match.matchId) {
      playerMatchMap.delete(pid);
    }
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
    const aStale = now - pA.lastSeen > MULTI_PLAYER_STALE_MS;
    const bStale = now - pB.lastSeen > MULTI_PLAYER_STALE_MS;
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

function removeFromQueue(playerId) {
  for (let i = multiQueue.length - 1; i >= 0; i -= 1) {
    if (multiQueue[i].playerId === playerId) {
      multiQueue.splice(i, 1);
    }
  }
}

function pruneStaleQueue() {
  const now = Date.now();
  for (let i = multiQueue.length - 1; i >= 0; i -= 1) {
    if (now - multiQueue[i].joinedAt > MULTI_QUEUE_STALE_MS) {
      multiQueue.splice(i, 1);
    }
  }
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
    fs.writeFileSync(SCORES_FILE, JSON.stringify({ players: {} }, null, 2), "utf8");
  }
}

function readStore() {
  ensureStoreFile();
  try {
    const raw = fs.readFileSync(SCORES_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.players === "object" && parsed.players !== null) {
      return parsed;
    }
  } catch (_err) {
    // Fall back to empty store if file was corrupted
  }
  return { players: {} };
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

    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": stat.size,
      "Accept-Ranges": "bytes",
    });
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

  // ==================== 1v1 MULTIPLAYER ROUTES ====================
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
      if (!playerId) {
        sendJson(res, 400, { error: "playerId is required" });
        return;
      }

      pruneStaleQueue();
      const existingMatchId = playerMatchMap.get(playerId);
      const existingMatch = existingMatchId ? multiMatches.get(existingMatchId) : null;
      if (existingMatch && existingMatch.status === "active") {
        existingMatch.players[playerId].lastSeen = Date.now();
        sendJson(res, 200, { status: "matched", match: serializeMatch(existingMatch) });
        return;
      }
      playerMatchMap.delete(playerId);
      removeFromQueue(playerId);

      if (multiQueue.length > 0) {
        const opponent = multiQueue.shift();
        const now = Date.now();
        const matchId = `m_${crypto.randomBytes(6).toString("hex")}`;
        const seed = crypto.randomInt(1, 2147483647);
        const startedAt = now + MULTI_COUNTDOWN_MS;
        const endsAt = startedAt + MULTI_MAX_DURATION_MS;

        const match = {
          matchId,
          status: "active",
          seed,
          createdAt: now,
          startedAt,
          endsAt,
          winnerId: null,
          finishReason: null,
          order: [opponent.playerId, playerId],
          players: {
            [opponent.playerId]: {
              playerId: opponent.playerId,
              displayName: opponent.displayName,
              lives: MULTI_MAX_LIVES,
              score: 0,
              combo: 0,
              maxCombo: 0,
              hits: 0,
              lastSeen: now,
            },
            [playerId]: {
              playerId,
              displayName,
              lives: MULTI_MAX_LIVES,
              score: 0,
              combo: 0,
              maxCombo: 0,
              hits: 0,
              lastSeen: now,
            },
          },
          timeoutTimer: null,
        };

        match.timeoutTimer = setTimeout(() => {
          finishMultiMatch(match, null, "timeout_draw");
        }, MULTI_COUNTDOWN_MS + MULTI_MAX_DURATION_MS);
        match.timeoutTimer.unref();

        multiMatches.set(matchId, match);
        playerMatchMap.set(opponent.playerId, matchId);
        playerMatchMap.set(playerId, matchId);

        const snapshot = broadcastMatch(match, "match_found");
        sendJson(res, 200, { status: "matched", match: snapshot });
        return;
      }

      multiQueue.push({ playerId, displayName, joinedAt: Date.now() });
      sendJson(res, 200, { status: "waiting", queueSize: multiQueue.length });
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

    const qEntry = multiQueue.find((q) => q.playerId === playerId);
    if (qEntry) {
      qEntry.joinedAt = Date.now();
      sendJson(res, 200, { status: "waiting", queueSize: multiQueue.length });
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

  serveStatic(req, res, pathname);
});

if (require.main === module) {
  ensureStoreFile();
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`SE PLAY server running on http://localhost:${PORT} (0.0.0.0:${PORT})`);
  });
}

module.exports = { server, readStore, writeStore, computeStats };
