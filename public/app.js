const board = document.getElementById('board');
const statusEl = document.getElementById('status');
const multiplierEl = document.getElementById('multiplier');
const payoutEl = document.getElementById('payout');
const messageEl = document.getElementById('message');
const startBtn = document.getElementById('startGame');
const cashoutBtn = document.getElementById('cashout');

let gameId = null;
let gameStatus = 'idle';

function setMessage(message) {
  messageEl.textContent = message;
}

function renderBoard(revealed = [], minePositions = [], disableAll = false) {
  const revealedSet = new Set(revealed);
  const mineSet = new Set(minePositions);
  board.innerHTML = '';

  for (let i = 0; i < 25; i++) {
    const tile = document.createElement('button');
    tile.className = 'tile';
    tile.disabled = disableAll || gameStatus !== 'active' || revealedSet.has(i);

    if (revealedSet.has(i)) {
      if (mineSet.has(i)) {
        tile.classList.add('mine');
        tile.textContent = '💣';
      } else {
        tile.classList.add('safe');
        tile.textContent = '💎';
      }
    }

    tile.addEventListener('click', () => revealTile(i));
    board.appendChild(tile);
  }
}

function updateStats(state) {
  statusEl.textContent = state.status;
  multiplierEl.textContent = `${state.multiplier.toFixed(4)}x`;
  payoutEl.textContent = state.payout.toFixed(2);
  gameStatus = state.status;
  cashoutBtn.disabled = state.status !== 'active' || state.safeRevealed === 0;
}

async function startGame() {
  const betAmount = Number(document.getElementById('betAmount').value);
  const mines = Number(document.getElementById('mineCount').value);

  const response = await fetch('/api/game/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ betAmount, mines }),
  });
  const data = await response.json();

  if (!response.ok) {
    setMessage(data.error || 'Unable to start game');
    return;
  }

  gameId = data.gameId;
  updateStats(data);
  renderBoard(data.revealed);
  setMessage('Game started. Reveal tiles and avoid mines.');
}

async function revealTile(cell) {
  if (!gameId) return;

  const response = await fetch('/api/game/reveal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ gameId, cell }),
  });

  const data = await response.json();
  if (!response.ok) {
    setMessage(data.error || 'Reveal failed');
    return;
  }

  updateStats(data);
  renderBoard(data.revealed, data.minePositions || [], data.status !== 'active');

  if (data.hitMine) {
    setMessage('You hit a mine and lost this round.');
  } else {
    setMessage('Safe pick. Keep going or cash out.');
  }
}

async function cashout() {
  if (!gameId) return;

  const response = await fetch('/api/game/cashout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ gameId }),
  });

  const data = await response.json();
  if (!response.ok) {
    setMessage(data.error || 'Cashout failed');
    return;
  }

  updateStats(data);
  renderBoard(data.revealed, data.minePositions || [], true);
  setMessage(`Cashed out successfully for $${data.payout.toFixed(2)}.`);
}

startBtn.addEventListener('click', startGame);
cashoutBtn.addEventListener('click', cashout);
renderBoard();
