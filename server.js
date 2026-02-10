const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const HOUSE_EDGE = 0.99;
const BOARD_SIZE = 25;

const sessions = new Map();

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error('Body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function createBoard(mines) {
  const cells = Array.from({ length: BOARD_SIZE }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return new Set(cells.slice(0, mines));
}

function combination(n, k) {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const m = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= m; i++) {
    result = (result * (n - m + i)) / i;
  }
  return result;
}

function multiplier(mines, safeRevealed) {
  if (safeRevealed <= 0) return 1;
  const safeCells = BOARD_SIZE - mines;
  const raw = combination(BOARD_SIZE, safeRevealed) / combination(safeCells, safeRevealed);
  return Number((raw * HOUSE_EDGE).toFixed(4));
}

function publicGameState(game, exposeMines = false) {
  return {
    gameId: game.id,
    betAmount: game.betAmount,
    mines: game.mines,
    status: game.status,
    revealed: [...game.revealed],
    safeRevealed: game.safeRevealed,
    multiplier: multiplier(game.mines, game.safeRevealed),
    payout: Number((game.betAmount * multiplier(game.mines, game.safeRevealed)).toFixed(2)),
    minePositions: exposeMines ? [...game.minePositions] : undefined,
  };
}

function serveFile(reqPath, res) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const filePath = path.join(__dirname, 'public', path.normalize(safePath));

  if (!filePath.startsWith(path.join(__dirname, 'public'))) {
    json(res, 403, { error: 'Forbidden' });
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      json(res, 404, { error: 'Not found' });
      return;
    }

    const ext = path.extname(filePath);
    const contentTypes = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
    };

    res.writeHead(200, { 'Content-Type': contentTypes[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

async function handleApi(req, res, urlObj) {
  if (req.method === 'POST' && urlObj.pathname === '/api/game/start') {
    const body = await parseBody(req);
    const betAmount = Number(body.betAmount);
    const mines = Number(body.mines);

    if (!Number.isFinite(betAmount) || betAmount <= 0) {
      return json(res, 400, { error: 'betAmount must be > 0' });
    }

    if (!Number.isInteger(mines) || mines < 1 || mines > 24) {
      return json(res, 400, { error: 'mines must be an integer between 1 and 24' });
    }

    const game = {
      id: crypto.randomUUID(),
      betAmount,
      mines,
      minePositions: createBoard(mines),
      revealed: new Set(),
      safeRevealed: 0,
      status: 'active',
    };

    sessions.set(game.id, game);
    return json(res, 201, publicGameState(game));
  }

  if (req.method === 'POST' && urlObj.pathname === '/api/game/reveal') {
    const body = await parseBody(req);
    const game = sessions.get(body.gameId);
    const cell = Number(body.cell);

    if (!game) return json(res, 404, { error: 'Game not found' });
    if (game.status !== 'active') return json(res, 400, { error: 'Game is already finished' });
    if (!Number.isInteger(cell) || cell < 0 || cell >= BOARD_SIZE) {
      return json(res, 400, { error: 'cell must be between 0 and 24' });
    }

    if (game.revealed.has(cell)) {
      return json(res, 400, { error: 'Cell already revealed' });
    }

    game.revealed.add(cell);

    if (game.minePositions.has(cell)) {
      game.status = 'lost';
      return json(res, 200, { ...publicGameState(game, true), hitMine: true, payout: 0 });
    }

    game.safeRevealed += 1;
    return json(res, 200, { ...publicGameState(game), hitMine: false });
  }

  if (req.method === 'POST' && urlObj.pathname === '/api/game/cashout') {
    const body = await parseBody(req);
    const game = sessions.get(body.gameId);

    if (!game) return json(res, 404, { error: 'Game not found' });
    if (game.status !== 'active') return json(res, 400, { error: 'Game is already finished' });
    if (game.safeRevealed <= 0) return json(res, 400, { error: 'Reveal at least one safe tile before cashout' });

    game.status = 'won';
    return json(res, 200, publicGameState(game, true));
  }

  if (req.method === 'GET' && urlObj.pathname.startsWith('/api/game/')) {
    const gameId = urlObj.pathname.split('/').pop();
    const game = sessions.get(gameId);
    if (!game) return json(res, 404, { error: 'Game not found' });
    return json(res, 200, publicGameState(game, game.status !== 'active'));
  }

  return json(res, 404, { error: 'API route not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host}`);
    if (urlObj.pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
      return;
    }
    serveFile(urlObj.pathname, res);
  } catch (error) {
    json(res, 500, { error: error.message || 'Internal server error' });
  }
});

server.listen(PORT, () => {
  console.log(`Mines app running on http://localhost:${PORT}`);
});
