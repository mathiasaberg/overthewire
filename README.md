# Over the Wire

Ett grand strategy-spel om andra världskriget för webbläsare och mobil, med multiplayer och HoI2-inspirerat tempo.
Arbetsnamn. Hobbyprojekt.

## Struktur

```
packages/
  sim/       Ren, deterministisk spellogik (ingen I/O). Delas av server och klient.
  data/      Scenarier, provinser, nationer och events (JSON/YAML) + Zod-validering.
  protocol/  Meddelandetyper mellan klient och server.
apps/
  server/    Auktoritativ spelserver (WebSocket). Kör simuleringen och skickar diffar.
  web/       Klient (Vite + React). Touch först, fungerar på mobil.
```

## Kom igång

Kräver Node 22 och pnpm 10 (`corepack enable`).

```sh
pnpm install
pnpm dev            # startar server (ws://localhost:8787) och klient (http://localhost:5173)
pnpm test           # tester + datavalidering
pnpm typecheck
```

Testa på mobil: anslut telefonen till samma wifi och öppna `http://<datorns-ip>:5173`.
Testa multiplayer: öppna två flikar och välj Tyskland respektive Polen.

## Principer

- **Servern bestämmer.** Klienten skickar bara ordrar. Servern validerar, simulerar och skickar händelser.
- **`sim` är deterministisk.** Ingen `Math.random()`, `Date.now()` eller I/O. All slump går via den seedade RNG:n i state.
- **Innehållet är data.** Nya provinser, nationer och events läggs i `packages/data/scenarios/`, inte i kod.
- **1 tick = 1 speltimme.** Hastighet 1–5 (se `SPEED_MS_PER_TICK`).

## Status

Fas 0: grundstruktur. Kartan är en tillfällig SVG-graf tills kartpipelinen (Natural Earth → provins-bitmap → WebGL) är på plats.
