# KINETIK

**Play online:** **https://miteshdevloper.github.io/kinetik/**

Camera motion-controlled 3D games in the browser: **Boxing**, **Cricket** and **Running (Hen Dash)**. Everything runs locally on your device — pose tracking uses the bundled MediaPipe Pose Landmarker Lite model and no video leaves the browser. Keyboard, gamepad and touch controls work too, so you can play without a camera.

| Game | What you do |
| --- | --- |
| **Boxing** | Punch, kick and land spinning back kicks in a 3D ring. Play the CPU, a friend on the same screen (Local 2P), over LAN, or practice in Free Roam. |
| **Cricket** | Face deliveries and swing your right wrist (or press Space / tap) as the ball reaches the green timing zone. Chase a target over 1–20 overs or play a team chase over LAN. |
| **Running — Hen Dash** | Step into a lane, hop over yellow hurdles, duck under blue gates and dodge giant chickens along a three-lane farm track. |

## Play locally

Requires Node.js 22.12+ (or 24 LTS) and a modern browser with WebGL 2.

```bash
npm install
npm run build
npm start
```

Open <http://127.0.0.1:4173/>. On Windows you can also double-click `Start-KINETIK.cmd`.

- `npm run dev` starts the Vite dev server with hot reload. It has no room backend.
- `npm start` serves the built `dist/` folder and also provides the WebSocket room backend for **LAN Play** and the optional Gemini commentary endpoints.
- Camera tracking needs `localhost` / `127.0.0.1` or a trusted HTTPS connection (`https://` or `http://localhost`). The built-in server creates a temporary HTTPS link for each LAN address while hosting a room.

## Motion controls

Open **Camera setup** (or **Games → Camera setup**), enable tracking, and stand still until the green lines appear. Stand far enough back that your head, hips and feet are in frame. Try each gesture in the practice row; **Recenter** measures your stance again.

| Action | Boxing gesture |
| --- | --- |
| Move left / right | Step sideways |
| Approach / retreat | Step toward / away from the camera |
| Punch | Extend one hand quickly |
| Kick | Lift a knee facing the camera |
| Back kick | Turn away with one foot planted, then lift the other knee or drive that heel back |
| Guard | Raise fists or cross forearms |
| Jump / Flying kick | Small hop; leap with a knee lift, or jump then kick |
| Burst | Both hands overhead when the meter is full |

- **Cricket:** keep your right wrist in view and sweep it down as the ball enters the green zone. A brief occlusion holds the bat; scoring uses capture times so slow cameras do not shift the timing window.
- **Running:** stand upright with head and feet visible. Step into the left or right third to change lane, and hop during the countdown to check jump detection.

### Default keys

| Action | Player 1 | Player 2 |
| --- | --- | --- |
| Move | `W` `A` `S` `D` | Arrow keys |
| Guard | Left Shift | `O` |
| Punch | `F` | `J` |
| Kick | `G` | `K` |
| Back kick | `X` | `M` |
| Flying kick | `B` | `N` |
| Dodge roll | `R` | `I` |
| Burst | `H` | `L` |
| Jump | Space | `U` |

`Esc` pauses, `T` recenters tracking, `Q` / `E` orbit the camera, `C` restores the ring view and `V` toggles the first-person view against the CPU. Every key can be rebound from **Controls**. Standard gamepads are mapped automatically, and touch controls appear on phones and tablets.

## Tracking and recovery

- All three games use the local **Lite** pose model (33 landmarks) with **GPU** delegate and automatic **CPU** fallback. The first GPU start can take a few seconds while the model compiles.
- A single inference worker is shared by the camera pipeline. If it stalls, the worker restarts on the CPU with the same camera, and a camera stall watchdog resumes after a frozen frame.
- Boxing ignores small wobble and dead zones, requires visible hips and agreeing shoulders for steering, and re-measures your stance during every countdown. **Step sensitivity** (Boxing → Settings) tunes footwork only.
- If the whole pose disappears, a match pauses and keeps the clock, AI and fighters frozen; play resumes after a few good frames.
- **?stats** in the URL (for example `/?stats#boxing`) shows render FPS, pose FPS, inference and round-trip latency.

More details, walkthroughs and classroom experiments are in [START-HERE.md](START-HERE.md).

## GitHub Pages deployment

Every push to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): it installs dependencies, runs the unit tests, builds with `KINETIK_BASE=/<repo>/` (see [`vite.config.ts`](vite.config.ts)) and publishes `dist/` to GitHub Pages.

The Pages site is a static build, so:

- **Works on Pages:** all single-device games, motion tracking (HTTPS enables the camera), keyboard/gamepad/touch controls, local 2P, free roam and built-in cricket commentary.
- **Needs `npm start`:** **LAN Play** rooms (WebSocket `/room`) and optional Gemini commentary/TTS (`/api/commentary`). On Pages the room menu reports that the room service is unavailable, and commentary uses its built-in lines and browser speech.
- **Local server stays at the root:** without `KINETIK_BASE` the build uses `/`, so `npm start` continues to serve <http://127.0.0.1:4173/> unchanged. Public assets are resolved through `src/asset.ts`.

## Tests

```bash
npm test                                              # unit tests: motion, combat, cricket, running, world, rooms
npm run build                                         # typecheck + production build
npm run test:ui -- all                                # browser checks against dist/ (real MediaPipe worker, fake camera)
npm run test:ui -- backKick .cache/kinetik-live       # one browser check against another build folder
node tests/motion-browser.mjs tests/fixtures/pose.jpg # worker recovery, fallback and two-player checks
node tests/running-views.mjs dist                     # Running camera/HUD checks
```

The browser checks start their own server on a free port and use a synthetic camera stream built from `tests/fixtures/pose.jpg`; they never touch the game you have open in `dist/`.

## Project layout

| Path | Purpose |
| --- | --- |
| `src/main.ts` | Game loop, screens, match lifecycle and glue between systems |
| `src/motion/` | Pose pipeline: `Footwork` steering, gesture tracker, Lite/GPU worker and detector |
| `src/combat.ts`, `src/art/` | Boxing rules, rig, arenas, VFX and stage rendering |
| `src/cricket/` | Bat tracking, delivery/game logic, 3D scene, field map, HUD and commentary |
| `src/running/` | Hen Dash rules (`game.ts`, `zone.ts`), 3D farm, obstacles and HUD |
| `src/ui/` | Lobby, picker, menus, settings, camera studio and shared components |
| `src/audio.ts` | Web Audio music, synthesized effects and recorded cricket clips |
| `public/` | Covers, scene panoramas, icons, cricket sounds, MediaPipe WASM and pose models |
| `server.mjs`, `server/` | Static server, LAN room WebSocket, LAN HTTPS proxy and commentary endpoints |
| `tests/` | Unit, browser, motion recovery, visual and benchmark checks |
| `design/` | Asset registry and design notes (including the deferred Boxing backlog) |
| `tools/` | Offline generators such as the Boxing sound builder |

## Assets and credits

- Pose detection: [MediaPipe Tasks Vision](https://developers.google.com/mediapipe) Pose Landmarker Lite/Full models and WASM runtime (Apache 2.0), bundled under `public/vision/`.
- 3D rendering: [three.js](https://threejs.org/) (MIT). Physics: [cannon-es](https://github.com/pmndrs/cannon-es) (MIT). Icons: [Lucide](https://lucide.dev/) (ISC). Fonts: Anton, Barlow, Barlow Condensed and Russo One via Fontsource (SIL OFL).
- Cricket sound effects by SocializedArtist45, Gregor Quendel, Breviceps and pauliuw — see [`public/cricket/credits.txt`](public/cricket/credits.txt).
- Boxing sound effects, music, arenas, fighters and covers are generated by scripts in this repository (`tools/boxing_audio.py`, `design/backdrops.py`, `tests/covers.mjs`) or authored by hand. Optional referee voice lines and Hindi commentary can be generated through the host-side Gemini integration; no API key is stored in the repository or sent to the browser.

KINETIK is a local-first project. Camera frames, fitted photos and match data stay on your device unless you explicitly share a face still with a LAN teammate.
