# Choose a game

Open [KINETIK](http://127.0.0.1:4173/). Select **Boxing**, **Cricket** or **Running** with a click, tap or the arrow keys and Enter. **Games** or **Esc** returns from setup to the picker. In a LAN session, leave the room first. To see how the selection screen works, open [lobby.ts](src/ui/lobby.ts) and follow `picker` and `cycle`. [menu.css](src/ui/menu.css) switches between side-by-side covers and rows on phones.

Home **Settings** controls sound and display across all games. Open Settings after choosing a game for its own options. Changes save automatically when browser storage is available. **Restore defaults** resets only the options in the current panel, including shared sound and display options.

## Boxing movement

Choose **Boxing → Settings → First-person view** or tap **POV** in a fight. **V** switches views against the CPU or over LAN. **C** returns to third person. In Free Roam, drag or use **Q / E** to turn in first person; **V** still toggles the webcam mirror. Two players on one screen share the outside view.

Choose **Boxing → Camera setup → Enable tracking**. Face the camera and stand still until the green lines appear. Try **Left, Right, Closer, Retreat, Punch, Guard, Kick** and **Back kick** in any order. The practice row highlights each move it detects. A shared camera gives each player a separate row. **Recenter** clears the checks and measures your stance again. The checks are optional; **Done** keeps tracking on.

The dashed green lines in the preview mark the range where sideways movement stops. The dot follows your stance and an arrow shows your movement input. In **Boxing → Settings → Step sensitivity**, start at 100%. Increase it if you have limited space or decrease it if the fighter drifts. The setting affects footwork only.

Each bout measures your stance again during the countdown. Stand where you want your center to be, with both hips and shoulders in view. Step left or right to move across the screen. Step toward the webcam to approach your opponent or away to retreat. Return to your starting stance to stop. Press **T** to set a new center and **C** to restore the ringside view after rotating it. **Auto-approach** is off by default. If you turn it on, the fighter will close the distance when you stand centered.

If the camera loses your hips, footwork stops. You can still punch and guard with your upper body visible. If the whole pose disappears, the fight pauses. When you return, hold still for a moment so the game can measure your new center.

### Back kick

Leave clear space around you. Start facing the camera. Turn away with one foot planted, then lift the other knee or gently drive that heel back. Either leg works. Lower the foot before trying again. Check **Back kick** in practice, then try it in range during a bout. A clean hit deals 21 damage. A knee lift facing forward gives a regular kick; a lift during a jump gives a flying kick. The default keyboard controls for a back kick are **X** (P1) and **M** (P2).

## Camera speed and recovery

Camera setup shows pose updates per second, the delay in milliseconds, and the active model and processor. All three games use the local **Lite** model with 33 joints. The first GPU start can take several seconds. A stalled worker restarts on the CPU using the same camera. If the camera disconnects, reconnect it and open **Camera setup**.

For a closer look, open [Boxing](http://127.0.0.1:4173/?stats#boxing), [Cricket](http://127.0.0.1:4173/?stats#cricket) or [Running](http://127.0.0.1:4173/?stats#running) with stats. The first FPS number measures 3D drawing. **Pose FPS** counts tracking updates. **Inference** measures the time spent processing a frame; **total** includes the wait from the camera frame to the result. When tracking slows, KINETIK can draw the 3D scene less often while continuing to check controls and score each game. **Settings → Performance mode** also lowers rendering resolution.

## Boxing counters

Raise Guard in the last tenth of a second before a punch, kick or back kick lands. A perfect guard prevents damage and gives you 20 energy. Immediately punch back for a longer reach and 14 damage. Holding guard still works normally. Burst and flying kicks cannot be parried. Match stats count successful hits separately from blocks.

## Boxing audio

`python tools/boxing_audio.py` recreates the six offline sound effects. To add the five English referee calls, double-click `Generate-Boxing-Voice.cmd` and enter a fresh Gemini key privately. The script requests missing lines only (API charges may apply), saves the WAV files in `src/boxing-audio`, then rebuilds the game. Refresh the game after the build. The key stays out of the game. Playback uses the Effects slider and works offline. To redo a call, delete its WAV and rerun the launcher.

## How your wrist moves the bat

Keep your **right wrist** in view and make a quick sweep as the marker enters the green zone. A brief wrist obstruction holds the bat in place. If the wrist stays hidden, the game pauses and restarts the same unscored delivery once tracking is stable. An already recorded shot still counts. When playing without the camera, use **Space** or tap.

Start with one question: **if I raise my right wrist slowly, why does the bat go up without scoring a shot?**

There are two jobs. Every frame, the game asks **“Where is the wrist?”** It also compares several frames to ask **“Was that a swing?”** You can change the first answer without triggering the second.

## Follow one frame

In VS Code, hold **Ctrl** and click a file link. You can also press **Ctrl+P** and enter a filename. Press **Alt+Left** to come back.

1. **Read the camera.** In [main.ts](src/main.ts), find `tick`. The browser runs this function over and over. `this.cams.sample(...)` gets the latest measurements. `samples[0]` means player one. JavaScript starts counting at zero.
2. **Find the right wrist.** [bat.ts](src/cricket/bat.ts) calls `this.pose.update(...)`. The body model gives 33 numbered pose points. In [stance.ts](src/cricket/stance.ts#L184), `i` is `0` for the left arm and `1` for the right. So `p[15+i]` is the right wrist when `i` is `1`, and `p[13+i]` is the right elbow. The pose also gives hand points `17+i` and `19+i`; they set which way the hand and blade point. No separate finger tracker is used.
3. **Move the bat.** In [stance.ts](src/cricket/stance.ts#L130), look for this line:

   ```ts
   this.grip.copy(right.palm).add(this.hip)
   ```

   Read it left to right: copy the right palm's position relative to the hips, then add the hips' position on the pitch. If your hips are 1 metre high and your palm is 0.3 metres above them, the grip is **1.3 metres high**. Step sideways and the grip travels with you.
4. **Draw it.** [scene.ts](src/cricket/scene.ts#L107) calls `player.trackedCricket(...)` to move the suit and `this.bat.track(...)` to move the bat and gloves. Both read the same pose. Three.js turns those 3D positions into the picture you see.

## Try predicting the result

**What if you lift your hand another 20 cm while crouching 10 cm?** Starting from 1.3 m, the grip ends up at **1.4 m**: `1.3 + 0.2 - 0.1`. The game adds movement of your hand relative to your body and movement of your body relative to the pitch.

**What if you bring your left hand toward the bat?** [stance.ts](src/cricket/stance.ts#L116) measures the distance between the two wrists. In two-hand mode, when they stay close enough, `this.paired` becomes true and the left hand joins the handle. Separate them and the left hand lets go; the right hand still maps the bat.

**What if you want to put the bat down?** Press **G** or click the bat button in camera setup. [grip.ts](src/cricket/grip.ts#L68) toggles `holding`; the bat then falls and rests on the pitch. No fist or open-palm gesture is guessed. A missing wrist pauses bat mapping without dropping the bat.

**What if you swing quickly?** [bat.ts](src/cricket/bat.ts) compares measured wrist positions relative to your shoulder. The avatar can predict ahead to keep the bat moving smoothly. Scoring uses the actual camera measurements and their capture times. With slow tracking, the game estimates when the swing began between frames and allows time for the result to arrive. [session.ts](src/cricket/session.ts#L104) passes the swing to the current delivery. [game.ts](src/cricket/game.ts#L147) applies the same 205 ms timing window at every camera speed.

**Why does the bat start on the left?** The camera view now flips the whole batter, including the bat. Press **H** to switch sides. The same right wrist still drives the grip. The game flips the sideways part of your aim too.

**Can a fielder reach the ball?** [game.ts](src/cricket/game.ts#L223) finds the closest point on the shot line to each fielder. Time determines how far they can move. Reaching the ball before its first bounce earns a catch and zero runs. After a bounce a stop can limit the runs. The [field map](src/cricket/map.ts) reads the same positions as the 3D scene.

**Why doesn't a replay add another six?** The score is recorded once. The replay samples the same flight at 55% speed while the [camera](src/cricket/camera.ts) changes angles. Press **Space** or tap to skip it.

## See the numbers change

Open [Cricket with stats](http://127.0.0.1:4173/?stats#cricket), enable tracking, and keep your right wrist in view. In the browser press **F12**, choose **Console**, and type this expression:

```js
kinetik.cricket.bat.pose.grip.y
```

That's the grip height in metres while you're holding the bat. Raise your hand, then press **↑** and **Enter** in the Console to measure again. Try `kinetik.cricket.bat.pose.hip.y` while crouching. These expressions just read numbers.

## One small experiment in VS Code

Find `export const WINDOW = .205` in [game.ts](src/cricket/game.ts#L29). It's the allowed timing error in seconds: **205 milliseconds early or late**. Predict what changing `.205` to `.30` would do. A wider window gives you more time to hit the ball.

To experiment, open **Terminal → New Terminal** in this folder and run `npm run dev`. Use the local address it prints, select Cricket, and try the change. **Ctrl+Z** and save to undo it. The regular game on port 4173 uses a separate built copy.

The same reading trick works for Boxing. [Footwork](src/motion/footwork.ts) measures steps, and [poses.ts](src/motion/poses.ts) recognizes gestures. Start in [main.ts](src/main.ts) at `gameFrame`, follow `this.combat.step(...)` into [combat.ts](src/combat.ts), then see how [rig.ts](src/art/rig.ts) draws the fighter. Pick one action, like a punch, and follow just that action.

## Running: dodge a chicken

Choose **Running → Camera setup**. Stand still and upright with your head and feet visible. Try a hop during the countdown. When your shoulders cross the green line and your hips rise, the preview says **Jump detected!** Press **T** to measure again if you change position. Step into the left or right third to dodge chickens. Jump over yellow hurdles and duck under blue gates. With the camera off, use arrow keys or swipe.

Follow [the frame loop](src/main.ts) into [Run.track](src/running/game.ts). `cameraLane` keeps the previous lane near a divider so a small wobble won't change lanes. [JumpZone](src/running/zone.ts) sets the line 2.3% of your estimated height above your shoulders. When both shoulders and hips rise, the runner's height follows their average lift. Small hops are amplified to clear the hurdle. Landing ends the animation immediately, with 110 milliseconds of leeway for hurdle collisions. Keyboard and swipe jumps keep their timed arc.

[Farm.render](src/running/scene.ts) draws each stride and tucks the runner's knees in the air. [The valley](src/running/valley.ts) supplies the sky and track, [the fields](src/running/fields.ts) add crops, orchards and windmills, and [the obstacles](src/running/obstacles.ts) draw the chickens, hurdles and gates. The game still decides which lane is safe and when each obstacle reaches you.

## Try a team chase

Click **1 over · No target** to choose 1–20 overs and a run target. Open **LAN co-op → Host a match** and share the invite with a second device on the same Wi-Fi. Your teammate joins and presses **Ready up**. You start the chase. You bat on odd balls, your teammate on even balls. Both scores count. [session.ts](src/cricket/session.ts#L94) uses the batter's timing on both screens. Each device starts with the same seed, so the delivery is the same.

**Settings → Show running scenes** saves your preference on this device. Press **Space** or tap **Skip run** to skip just one. In LAN play, both screens keep the same clock, so your partner can watch the run.

Use **Face** to fit a photo before playing. The [walk-in and running camera](src/cricket/scene.ts#L147) uses the same avatar as the match. Sharing a fitted still with a teammate is optional in the room menu.

## Chatpati commentary

**Settings → Cricket commentary** controls calls and captions. The regular launcher uses built-in lines unless `GEMINI_API_KEY` is set on the host. For optional generated lines, run **Start-Commentary.cmd**, enter a fresh key at the hidden prompt and open [the commentary server](http://127.0.0.1:4174/#cricket). Close the window when finished. Never paste a key into chat, source files or browser code.

[The host](server/commentary.mjs) requests one batch of Hinglish lines and up to ten Gemini 3.1 Flash TTS Preview clips using the Fenrir voice per server session. These requests can incur charges. No footage, names or scores go to Gemini. [The game](src/cricket/commentary.ts) plays cached speech as events happen. While audio loads or if a request fails, the browser can read the captions aloud using its own voice.
