# Fireside Tabletop

Cozy tabletop games to play with friends in the browser. The first game is **Emberwood**, an original hex-map game about settling a forest valley before winter.

## Run it

```
npm install
npm run dev
```

`npm test` runs the rule, room and simulated-game tests. `npm run build` creates a static site in `dist/`.

## How it fits together

- `src/game`: rules and maps in plain TypeScript, with no UI or network code. Add maps in `maps.ts`.
- `src/net`: rooms. The host's browser runs the game and sends each player only what they may see.
- `src/ui`: React screens.

PeerJS's public server introduces players to each other; game data then goes directly between browsers, or through a relay when a network blocks that. The host's game is saved in their browser, so the room can be resumed there.

To try it alone, open the site in two tabs and join from the second one.

## Hosting

Every push to `main` runs the tests and publishes the site to GitHub Pages. This needs **Settings → Pages → Source** set to **GitHub Actions** once.
