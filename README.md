# Mines Game (Stake-style UI)

This is a lightweight Mines betting game with a Stake-inspired layout.

## Important note
This implementation is intentionally **fair/random** and does not include hidden "cheat" controls or rigging hooks.

## Run locally

```bash
node server.js
```

Then open `http://localhost:3000`.

## API

- `POST /api/game/start` `{ betAmount, mines }`
- `POST /api/game/reveal` `{ gameId, cell }`
- `POST /api/game/cashout` `{ gameId }`
- `GET /api/game/:id`
