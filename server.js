const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT_DIR, "data");
const SCORES_FILE = path.join(DATA_DIR, "scores.json");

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

  serveStatic(req, res, pathname);
});

if (require.main === module) {
  ensureStoreFile();
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`SE PLAY server running on http://localhost:${PORT} (0.0.0.0:${PORT})`);
  });
}

module.exports = { server, readStore, writeStore, computeStats };
