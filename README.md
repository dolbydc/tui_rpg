# TUI RPG

A local-first text RPG in the terminal: a deterministic world engine owns the rules and state,
and a local LLM (Ollama) interprets free-text input and narrates what happens.

## Running

Needs Node 20+ and [Ollama](https://ollama.com) with the model pulled (`ollama pull gemma4:12b`).
Games are saved to a SQLite file, `data/tui_rpg.db`, created on first run.

`gemma4:12b` (~8 GB) fits entirely on a 12 GB GPU, at about 2 s a turn. `gemma4:26b` is a little
stronger but spills onto the CPU on such a card (7–14 s a turn). Smaller models such as `qwen3:8b`
are faster still but give away NPCs' secrets far more often; set `OLLAMA_MODEL` to try another.

```sh
npm install
npm run dev       # run from source
```

Or `npm run build && npm start`. `npm test` runs the tests (no Ollama needed),
`npm run typecheck` checks types.

**In a window.** `npm run electron` plays the same game in an [Electron](https://www.electronjs.org)
window. The picture of the place runs across the top when there is one (`image`, below, or drawn as
you go), with the story and the input line beneath it, the terminal UI drawn by
[xterm.js](https://xtermjs.org); without a picture the story has the whole height. Down the side, the
map, character (HP, level and experience, stats, time, actions and drive), who's here (with portraits
when there are some), inventory and quests are panels drawn from the game's view (`src/electron/page.ts`,
`electron/panels.js`) rather than by the terminal UI. The map is a grid map of tiles: each place you've
been is drawn as what it is (`terrain`, below), a walled room, module or cave sized to the place, a corridor
running to its ways out, or open ground (cobbles, grass, woods, water, sand) that runs into the open
ground beside it, with buildings standing on it. Passages join neighbouring places, with a door where one
goes through a wall (and a padlock on it when it's locked), and exits you haven't taken lead off into
the fog to a `?`. Click it to open the whole level full-size (a click or Esc closes it). Once you've said
how your character looks, their portrait (your avatar) is drawn in the campaign's style and shown at the
bottom right of the picture, framed in gold, and beside your name in the character panel. Under WSL, `npm run electron` starts Electron on
Wayland (`src/electron/launch.ts`): on WSLg's X11 the mouse pointer goes missing over the window.
`TUI_RPG_OZONE=x11` keeps X11. The first run downloads Electron
(`install-electron`). The engine runs in a Node.js process of its own, started with the `node` on the
`PATH` (`TUI_RPG_NODE` picks another): its SQLite module is built for Node, not Electron. Under WSL the
window opens through WSLg; if it doesn't, try `npm run electron -- --ozone-platform=wayland`.

Whoever you're talking with stands large over the picture of the place, the picture dimmed behind them:
the one you're in conversation with, and anyone else you've spoken with in the last three actions, so
talking with two or three people shows them side by side, the one who just replied to the fore. Everyone
else here keeps a small portrait in the corner. Each portrait is cut out of its background
(`src/art/cutout.ts`), so it's them standing wherever they are now, not wherever they were drawn: a
background-removal model ([BiRefNet](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) lite, run on
the CPU with transformers.js; downloaded the first time, about 220 MB) cuts each one once, about ten
seconds each in the background, and keeps it as `data/art/<campaign>/people/<npc>.cutout.png` (made again
if the portrait is redrawn). Until it's ready, the portrait is shown as drawn. Portraits are drawn against a
plain grey background, so nothing of a place comes with them.

The window has its own icon (`electron/icon.svg`, drawn to `electron/icon.png` with `npm run icon`). Under
WSL, WSLg shows a window's icon only from a desktop entry in `/usr/share/applications` named after the
window's app id (`tui-rpg`), and a penguin otherwise: `sudo bash scripts/install-desktop.sh` installs one
(and puts "TUI RPG" in the Windows Start menu). Restart WSL once (`wsl --shutdown`) if it doesn't show.

**Minds, behind the scenes.** The "Minds" panel opens a window of its own (`electron/minds.html`),
beside the game's, to watch while you play; it starts with what's happened lately. It shows the game's agents round the
language model they think with: you (what you meant is read from what you typed), the narrator, and
every NPC by name, with their portrait, where they are, and whether they're with you. Lines join those
who've had to do with each other, thicker the more they have. As it happens, each call to the model runs
out along that agent's spoke, with what they're thinking about ("deciding what to do next"), and its
answer runs back; something said (gold), told as gossip (green) or seen (blue) runs from one agent to
the other, and is listed beside the graph with what it was. The panel says what the model's doing even
while the window's closed. It shows what the player doesn't know (names, where everyone is), so it's for
watching the machinery; only the window gets it (`createGame`'s `minds` option), never the terminal.

**Pictures drawn as you go.** With a [ComfyUI](https://www.comfy.org) server to draw them
(`TUI_RPG_COMFY_URL`), the window shows a picture of each place the first time you arrive there, and a
portrait of each person the first time you see them, if the campaign hasn't one of its own. A portrait
is drawn from how they look (`appearance`) alone, never their persona, knowledge or name, and is shown
over the picture and in the "Here" panel; it's kept in `data/art/<campaign>/people/<npc>.png`. Places
are drawn before portraits. For a place: the language model turns the place's description into a prompt
(what can be seen, its light and mood, no people and no lettering), ComfyUI draws it in the campaign's
`art_style`, and it appears beside the game when it's ready, without holding up play (a "drawing…"
frame waits in its place). Each place is drawn once, one at a time with the newest first, and kept in
`data/art/<campaign>/<location>.png` with the prompt beside it; delete both to have it drawn again. If
ComfyUI can't be reached the player is told once and the game carries on without pictures. The
terminal game never draws.

ComfyUI Desktop comes with MOSS-Image, which the default workflow uses (about 30 s a picture on a
12 GB card while the language model stays loaded); `TUI_RPG_COMFY_MODEL=zimage` uses Z-Image-Turbo
instead, which has to be downloaded into ComfyUI (`z_image_turbo_int8_convrot`, `qwen_3_4b_fp8_mixed`
and `ae`, from its Z-Image-Turbo template). Under WSL, ComfyUI on Windows listens only on Windows'
own localhost; start it with `--listen 127.0.0.1,<the WSL adapter's address> --port 8188` (the address
is the default route from inside WSL, `ip route | grep default`) and set
`TUI_RPG_COMFY_URL=http://<that address>:8188`.

**Start menu.** The game opens on a menu: carry on a saved game, or start a new game of any campaign
in `content/` (↑↓ or a number to choose, Enter to start, Esc to quit). Each campaign has its own save,
so starting one doesn't touch another's; starting a new game of a campaign you've saved replaces that
save, and the menu says so. Three campaigns come with it: **The Hollow Lantern** (a missing lantern in a
village at the edge of an old wood), **Those Dark Places** (industrial space horror on a Combine
mining platform, where a deep bore broke into something and the crew were sealed in with it) and
**Mars Awakening** (a near-future thriller on a small Mars research base: something has come up out of
the lava tubes, and you must get as many of the crew as you can onto the ascent vehicle without letting
it, or anyone carrying it, come too; it can be won or lost, in several ways). `/new` in game goes back to the menu.

In game, type anything to act, or use `/look`, `/search [where]`, `/go <exit>`, `/take <item>`,
`/drop <item>`, `/give <item> to <name>`, `/talk <name> <message>`, `/unlock <exit>`, `/lock <exit>`, `/wait`, `/new`, `/help`, `/quit` (Esc also quits).
↑/↓ and PgUp/PgDn scroll back through the story (the mouse wheel too, in the window); taking a turn returns to
the newest.
Progress autosaves after every action and resumes on the next launch. `/memories <name>` shows what an
NPC remembers (a debug aid).

Each turn the player has **3 actions**. Talking, taking, giving and anything else
(attacking, searching…) cost one; looking around is free; `/wait` (or "I wait") spends what's
left. Leaving a place spends what's left too, so you arrive somewhere with a fresh turn's actions
to spend there; travelling several places along known paths takes a whole turn for each step after
the first. When the actions run out the turn ends: NPCs move on along their routines and may talk among
themselves. The sidebar shows the turn and the actions left (`●●○`).

**Rolls.** Risky attempts are settled by rolling 2d6, keeping the best die, and adding a stat bonus. The interpreter flags an action as
risky (lying, persuading against someone's interests, intimidating, attacking, sneaking, picking a
pocket, climbing, forcing a lock, keeping your nerve) and picks the stat: might (force, fighting),
wits (noticing, knowing, nerve), grace (agility, stealth, aim) or charisma (deceiving, persuading,
intimidating). A place can also demand a roll on first arrival (`arrival_check`, below).

| Stat | 1 | 2 | 3–4 | 5–6 | 7+ |
|---|---|---|---|---|---|
| Bonus | −1 | 0 | +1 | +2 | +3 |

| Best die + bonus | 2 or less | 3–4 | 5–6 | 7+ |
|---|---|---|---|---|
| Outcome | failure (and worse off) | partial failure (no harm, maybe a clue) | partial success | success |

**Drive.** The player has 2 drive, restored to 2 whenever a new quest starts. Pushing an attempt
(`/push <what you do>`, or saying you give it everything) spends one to roll 3d6 instead, still
keeping the best die. Pushing something that needs no roll spends nothing.

Odds (failure / partial failure / partial success / success):

| Stat | 2d6 | 3d6 (pushed) |
|---|---|---|
| 1 | 25 / 44 / 31 / 0 % | 13 / 45 / 42 / 0 % |
| 2 | 11 / 33 / 56 / 0 % | 4 / 26 / 70 / 0 % |
| 3–4 | 3 / 22 / 44 / 31 % | 0 / 12 / 45 / 42 % |
| 5–6 | 0 / 11 / 33 / 56 % | 0 / 4 / 26 / 70 % |
| 7+ | 0 / 3 / 22 / 75 % | 0 / 0 / 12 / 88 % |

The world engine rolls; the narrator (or the NPC on the receiving end) is told only the outcome and
never mentions dice, and the player never sees the roll (it's kept in the turn record). A **partial
success** looks exactly like a success, but leaves a hidden complication that surfaces 2–5 turns
later: an NPC who was lied to, pushed or tricked works out what really happened and remembers it
(and may gossip about it); anything else goes wrong in front of the player next time they're at
that place, and the place stays changed ("Changed: …" in its description). Rules are in
`src/world/checks.ts`.

**New characters.** A new game asks for a name, pronouns, how they look (a sentence or two, for
their portrait, or `skip`), and a share of 10 points among the stats (each 1–6, named by the
campaign), then begins. `/cancel` backs out, to the game you were playing or to the menu.
`/appearance <description>` changes how your character looks at any time (it costs no action, and
their portrait is drawn again); `/appearance` alone shows it, and `/appearance none` clears it.
Portraits of the player are kept per description in `data/art/<campaign>/players/`.

Completing a quest (its `done` conditions, below) pays its **reward**: items and experience.
Experience is spent with `/levelup <stat>`: reaching level n+1 costs 100 × n XP and raises that stat
by 1 and max HP by 2 (it costs no action). The sidebar shows level and XP, and flags when a level
is affordable.

**Time.** The campaign starts at `start_time` (`world.md`; Brackenford begins at 20:00). A turn
takes 10 minutes, or 6 seconds when it's spent in a conversation or confronting someone (any roll
aimed at a person: attacking, intimidating, deceiving). NPC routines move on with the clock (a step
every 10 minutes), not the turn count, so a long conversation doesn't send everyone wandering.
`/sleep` (or "I sleep") ends the turn, passes the time until 07:00, and restores HP. The narrator
and NPCs are always told the day, the part of the day and the time; the sidebar shows it.
Complications from partial successes come due 20–50 in-game minutes later.

**Reading aloud.** Narration and dialogue are spoken with [Kokoro](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX)
(`kokoro-js`), a local text-to-speech model run on the CPU in a worker thread. It runs on macOS
(Intel and Apple Silicon), Linux and Windows (x64 and ARM64): the ONNX runtime ships for each, and
the phonemizer is WebAssembly. The model (~330 MB, fp32) downloads on first use. Audio plays through
what the system already has (`src/voice/players.ts`):

| System | Player |
| --- | --- |
| macOS | `afplay` (built in) |
| Windows (native) | PowerShell's `SoundPlayer` (built in); one PowerShell is kept started ahead so lines don't wait on it |
| Linux, WSL | the first installed of `paplay` (PulseAudio, or PipeWire's PulseAudio service; under WSL, WSLg routes it to Windows), `pw-play` (PipeWire), `aplay` (ALSA) |

`TUI_RPG_PLAYER` picks one outright. The same checkout can't be shared between WSL and native
Windows: `better-sqlite3` is built for the system that ran `npm install`, so install on each.
The narrator has one voice (`narrator_voice` in `world.md`); each NPC speaks in theirs (`voice` in
their file, else one picked from their pronouns), and their `*actions*` are read by the narrator.
Your own input and system notes aren't read. Speech starts about 1.5 s after a reply appears; Tab
skips it, a new action cuts it off, and `/voice` toggles it. Voices: `af_heart`, `af_bella`,
`af_nicole`, `af_river`, `af_sarah`, `am_adam`, `am_michael`, `am_fenrir`, … (American) and
`bf_emma`, `bf_isabella`, `bf_alice`, `bf_lily`, `bm_george`, `bm_lewis`, `bm_daniel`, `bm_fable`
(British). Kokoro's other voices speak English in their own accent: `ef_dora`, `em_alex`,
`em_santa` (Spanish), `ff_siwis` (French), `if_sara`, `im_nicola` (Italian), `pf_dora`, `pm_alex`,
`pm_santa` (Brazilian Portuguese), `hf_alpha`, `hm_omega` (Hindi), `jf_alpha`, `jf_gongitsune`, `jf_nezumi`, `jf_tebukuro`, `jm_kumo`
(Japanese), `zf_xiaobei`, `zm_yunjian` (Mandarin), …

**Music.** Each campaign can set mood music (`music` in `world.md`), and any location can set its
own instead, or `music: none` for silence there. It loops quietly under the voice through the same
system players (`src/voice/music.ts`), carries on while you stay put, and changes as you move;
`/music` toggles it. WAV plays everywhere; MP3 plays on macOS and Windows, and on Linux through
paplay or pw-play with a recent libsndfile; Ogg and FLAC play on Linux and (FLAC) macOS. In the
Electron window the page plays it instead (`electron/soundtrack.js`), looping without a gap and
cross-fading from one place's track to the next as you move. Mars Awakening's ambient tracks are
synthesised from scratch by `npm run ambient` (`scripts/ambient.mjs`): drones, filtered noise,
drips and beeps, each a seamless 24-second loop.

**Endings.** A campaign can be won or lost. Its `endings` (in `world.md`) are tried after every
action, and the first whose conditions all hold ends it: the epilogue is told, the verdict
(★ Victory or ✗ Defeat) follows, the quest panel shows it, and the Electron window lays it across the
picture (a click folds it to a banner). After that no more turns are played; `/new` begins again.

**Travel.** Going to a place you've already been (`/go cellar`, "head back to the Thornwood")
walks the shortest path through places you've visited, one action per step, carrying on into the
next turn if it needs to; exits you haven't taken stay unknown. NPCs along the way notice you pass,
as they would step by step.

**Sneaking.** Trying not to be seen ("I creep past the old man into the inn") is a grace roll marked
as stealth. A success or partial success goes unwitnessed: nobody notices you come, go or do
anything that action (a partial success's catch comes later, as usual). A partial failure is noticed
as normal, but not as sneaking. A failure is noticed, and everyone who sees it remembers catching
you sneaking, which colours how they treat you and can spread as gossip.

The **map** in the sidebar shows only the places the player has visited (fog of war), centred on
the player. Each place is a small box with its label, who's there (`@` you; a known person's
initial, or `?` for someone you haven't been introduced to; shown only where you are) and a `•`
per item lying about. Exits join neighbouring boxes; an exit somewhere you haven't been yet is a
stub leading off the box. The map shows one level at a time, the one you're on: going down into
the inn's cellar replaces the street with just the cellar ("Map · 1 below ground"). A `▲` or `▼` on
a box's border marks stairs up or down.

| Variable | Default | |
|---|---|---|
| `TUI_RPG_LLM` | `ollama` | `mock` runs without a model |
| `OLLAMA_URL` / `OLLAMA_MODEL` | `http://localhost:11434` / `gemma4:12b` | |
| `OLLAMA_NUM_CTX` | `16384` | The model's context window, in tokens. Ollama's own default, 4096, is smaller than an NPC's dialogue prompt and silently drops much of it: they forget who they are and loop, or are cut off mid-sentence. Lower it only to save GPU memory |
| `TUI_RPG_STORAGE` | `sqlite` | `memory` saves nothing |
| `TUI_RPG_DB` | `data/tui_rpg.db` | the SQLite file |
| `TUI_RPG_CONTENT_DIR` | `content` | the folder of campaigns the menu offers, one folder each |
| `TUI_RPG_VOICE` | `on` | `off` starts with reading aloud off (`/voice on` turns it on) |
| `TUI_RPG_PLAYER` | per system | `paplay`, `pw-play`, `aplay`, `afplay` or `powershell`: what plays the audio |
| `TUI_RPG_MUSIC` | `on` | `off` starts with the music off (`/music on` turns it on) |
| `TUI_RPG_MUSIC_VOLUME` | `0.4` | music volume, 0–1 (`aplay` plays at full volume) |
| `TUI_RPG_NODE` | `node` | the Node.js the Electron window runs the engine with |
| `TUI_RPG_OZONE` | (Wayland under WSL) | `x11` runs the Electron window on X11 under WSL |
| `TUI_RPG_COMFY_URL` | (none) | a ComfyUI server to draw pictures of places with, e.g. `http://127.0.0.1:8188` |
| `TUI_RPG_COMFY_MODEL` | `moss` | `zimage` draws with Z-Image-Turbo |
| `TUI_RPG_ART_DIR` | `data/art` | where drawn pictures are kept |
| `TUI_RPG_CUTOUT_MODEL` | `onnx-community/BiRefNet_lite-ONNX` | the background-removal model portraits are cut out with, or `off` |
| `TUI_RPG_NPC_AGENTS` | `on` | `off`: NPCs only follow their routines, instead of deciding each turn what to do |
| `TUI_RPG_NPC_DECISIONS` | `2` | how many NPCs decide what to do each turn, at most (those near you first, then whoever has waited longest); the rest keep to their routines. Lower it to spare a slow machine, raise it for a livelier world |

## Architecture

The game engine and its frontends meet at one contract, `Game` in `src/engine/api.ts`: list the
campaigns and saves, open one, and submit what the player types; each answer carries a `GameView` of
what the player can see (never what's hidden from them: NPCs' names they haven't learned, personas,
knowledge, hidden quests). It's all plain data, so a frontend can run the engine in its own process
(`LocalGame`) or talk to it in another (`RemoteGame`) over the engine host's stdin and stdout, one JSON
message a line (`src/engine/protocol.ts`; `npm run engine` starts one). Between answers the engine can
speak up of its own accord (`Game.subscribe()`, events over the protocol): a fresh view when a picture
has been drawn, or a notice for the player. Frontends import from `engine/api.ts` only, never the
engine's internals.

```
index.tsx     The terminal game: the engine in-process (engine/create.ts), drawn in this terminal
electron/     The window (src/electron, page in electron/): the engine in a child process
  │           (engine/spawn.ts → engine/host.ts); the picture over the story (the terminal UI without its
  │           sidebar, drawn by xterm.js); HTML panels for the map, character, people, inventory, quests
  │
tui/          Terminal UI over a Game: start menu; dialogue log, map, character sheet and turn, inventory,
  │           quest log, input. Draws in this process's terminal, or any other (tui/terminal.ts)
voice/        Speaker interface: Kokoro text-to-speech; turns log lines into who says what (by the Cast
  │           the engine gives); mood music. Frontends own audio: /voice and /music just ask them
  │
engine/       The contract (api.ts); LocalGame over the session; the host, its protocol and RemoteGame
  │
art/          Illustrator: pictures of places, prompted by the language model and drawn by ComfyUI
  │
game/         Campaign library (what's in content/, and its saves); session controller: commands, the
  │           turn pipeline, save/load
  │
  ├── world/      World engine: loads campaign markdown; resolves intents and applies events;
  │               what NPCs perceive and what they're allowed to share (no LLM)
  ├── narrative/  Narrative engine: free text → intent, outcomes → prose and NPC dialogue
  │     │
  │   llm/        LlmProvider interface: Ollama, plus a mock for tests
  └── storage/    CampaignStore interface: SQLite, plus in-memory

domain/       Shared types; depends on nothing
```

`engine/create.ts` is the only place that picks the engine's implementations (storage, model), and
`voice/audio.ts` the frontends' audio.

Each player action runs the same explicit pipeline in `SessionController`:

1. **Interpret**: slash commands map straight to an intent; free text goes to the narrative engine.
2. **Resolve**: the world engine checks the intent against the rules and returns world events, or a reason it's impossible.
3. **Apply**: the events produce the next `GameState` and the action's cost is spent; spending the last
   action ends the turn. Only world events change state.
   - **NPCs act** as the turn ends: what each decided (below) is carried out, if it's still possible.
4. **Narrate**: the narrative engine describes the authoritative outcome (plain commands get deterministic text).
   Back somewhere they've been, the player is told only what's changed since (see "Places remembered").
5. **Observe**: NPCs who were present remember what they noticed, depending on their perception.
6. **NPC exchange**: as a new turn starts, two NPCs who meet may pass on what they know (at most one
   conversation a turn; a pair where the player is goes first, a companion's before others).
7. **Persist**: the new state, the action's record and new NPC memories are saved in one transaction,
   with the place as the player leaves it. When a turn ends, the NPCs start deciding what to do with the
   next one, in the background.

**Places remembered.** The game keeps how each place was when the player last left it: what lay there,
who was there, its lasting changes. Coming back, the narrator is told the player knows the place and not
to describe it again: only what's different (a fire, a smashed console, things gone or new, who's come
or gone, night fallen since), or that nothing has changed. `/go` prints the same: the place's name, what's
changed, who and what's here, and the way out.

**NPCs with minds of their own.** With `TUI_RPG_NPC_AGENTS` on (the default, with Ollama), NPCs
decide what to do next by the language model, a couple each turn (`TUI_RPG_NPC_DECISIONS`): from their persona, goals, knowledge and
memories, where they are, who's there and where their routine would have them (`src/world/agency.ts`,
`agentMessages` in `src/narrative/prompts.ts`). They can stay and go about their business, go somewhere
(up to three places a turn), go looking for the player, seek out someone where they are to talk (that
pair's exchange goes first), or change their place for good: barricade a door, start a fire, smash a
console. A companion can choose to leave the player. Everyone else at the place with perception 3 or
more sees what they do and remembers it, so it spreads as gossip; the player sees it if they're there,
and finds what's changed when they're next at the place. Someone who goes elsewhere leaves their routine
until they choose to go back. Those near the player decide first, then whoever has gone longest without; the rest
keep to their routines that turn. The decisions are made in the background, one at a time, and only while
the player isn't waiting on the model (`src/llm/gate.ts`): a player's action that needs the model cancels
an NPC's call under way, which is tried again once the player has their answer. The turn never waits for
them: whoever has decided when it ends acts, and anyone still thinking carries on as they were. The person the
player is talking with doesn't decide anything while they talk.

The world engine is pure and deterministic, so it's tested directly. The narrative engine is tested
through `MockProvider`, which scripts model replies and records prompts.

### Campaign content

A campaign is a directory under `content/` of markdown files with YAML frontmatter; see
`content/hollow-lantern`. Any folder there with a `world.md` is offered at the start menu; its folder
name is its id, and its save's. (Saves from before the menu, under the id `default`, are moved to
`hollow-lantern` on launch.)

- `world.md`: title, `tagline` (one line for the menu), starting location, character (name, pronouns, hp, stats, inventory, and
  optionally level and xp), `music` (an audio file's path from the campaign folder, e.g.
  `music: music/hum.mp3`; optional), `art_style` (how drawn pictures of its places should look, e.g.
  `"Painterly dark-fantasy concept art: moody, soft volumetric light"`; optional), `art_detail` (`simple` for pictures of a
  few bold shapes with little fine detail, or `detailed`, the default; optional), `known_npcs` (who the player knows by
  name from the start: `all` or a list of NPC ids; optional, by default nobody), `known_to_npcs` (the other way
  round: which NPCs know the player's name from the start, in the same form; Mars Awakening's crew all do), quests
  and endings; the body is the intro. Each quest has a definition of done
  (`done`) the world engine checks after every action, and a `reward`:

  ```yaml
  quests:
    - id: missing-lantern
      title: The Missing Lantern
      description: ...
      done:                      # complete as soon as all of these hold
        - visited: forest-depths-1
        - gave: { item: lantern-key, to: marta }
      reward:
        xp: 100
        items: [5 silver pennies]
  ```

  Conditions: `have: <item>` (carrying it), `gave: {item, to: <npc>}`, `at: <location>`,
  `visited: <location>`, `knows: <npc>` (has learned their name), `completed: <quest>`,
  `with: <npc>` (they're where the player is), `npc_at: {npc, at: <location>}`, `present: <item>`
  (carried, lying where the player is, or hidden there), `after: "day 2 06:00"`, and to combine
  them, `not: <condition>`, `any: [<conditions>]` and `at_least: {count: 3, of: [<conditions>]}`. A quest
  with `starts:` (same conditions) stays hidden until they hold, then begins and restores the
  player's drive; without it, a quest is active from the start. Item names ignore case, articles
  and plurals. Unknown locations and NPCs are rejected at load.

  `endings` say how the campaign is won or lost, tried in order after every action; the first whose
  `when` all holds ends it (see `content/mars-awakening/world.md`):

  ```yaml
  endings:
    - id: it-rides-home
      title: It Rides Home
      outcome: defeat            # or victory
      when:
        - at: homeward
        - any: [{ with: okonkwo }, { present: specimen canister }]
      text: >-
        The epilogue, told when it ends.
  ```
- `rules.md`: tone and rules for the narrator.
- `locations/<id>.md`: name, exits (`name: location-id`) and items; the body is the description.
  An item written with a count (`12 crates`) is a pile: "take a crate" takes one and leaves
  `11 crates`, "take the crates" takes the lot, and piles of the same thing merge in the inventory
  and wherever things are put down.
  Optional `locks` put a lock on a door, by the exit it's on; it bars the way back from the other
  side too. The engine doesn't care what a lock is, so each campaign writes its own: an old iron lock
  and key in The Hollow Lantern, a Combine maglock in Those Dark Places, a magnetic seal on Mars, and a
  far-future campaign could use a force field:

  ```yaml
  locks:
    down:
      describe: a heavy oak trapdoor shut with an old iron lock   # how it's told, in the world's style
      locked: true               # at the start (the default)
      key: iron cellar key       # carrying it opens and shuts it from either side, and walking through opens it
      check: { stat: might, why: wrench the old iron lock off }   # optional: forcing, picking or hacking it
      holders: [marta]           # NPCs who can open it themselves
  ```

  A lock without a `key` works freely from its own side (a bolt, a door panel) and never from the
  other, unless it has a `check`: that's how Ares Gate's quarantine cell holds whoever is sealed in it.
  `/unlock <exit>` and `/lock <exit>` (or saying so) work them; a locked way shows in the scene's exits
  and as a padlock on the Electron map. NPCs go round doors locked to them, unless they hold the lock
  or have been given its key; companions come through with the player.
  Optional `carries: [launch]` names exits that take everyone and everything along: going through
  one, the NPCs there (not only companions) and every item lying or hidden there go too, as aboard a
  ship that launches. NPCs never take those exits by themselves.
  Optional `arrival_check: {stat: wits, why: keep their nerve among the hanged men}` makes the
  player roll on first arriving (`why` reads after "trying to").
  Optional `music` plays here instead of the world's (`music: none` is silence). A music file
  that isn't there stops the campaign loading.
  Optional `image` (e.g. `image: art/square.png`, from the campaign folder) is a picture of the place,
  shown beside the game in the Electron window while the player is there; the terminal ignores it. An
  NPC's file can have one too, shown while they're with the player. Like music, a missing file stops
  the campaign loading.
  A description, the intro or an ending's text can name the player: `{name}` is their full name and
  `{surname}` the last word of it, and `{NAME}`/`{SURNAME}` in capitals (Mars Awakening's whiteboard says
  `{SURNAME} TO JOIN`). Pictures are drawn once for everyone, so they see "someone" instead.
  Optional `art` says what a drawn picture of the place must show (e.g. `art: "a ground-based habitat
  module on Mars, square-cornered doors, a window onto the red plain"`): it goes into the image prompt as
  written, at the front where it weighs most, and only there; the narrator never sees it. Say what should be there,
  not what shouldn't: image models tend to draw whatever a prompt names, even after "no".
  `hidden_items` are items not visible until the player searches (`/search [where]`, or "I look
  behind the crates", "I dig…"); searching costs an action, and a found item lies in plain sight to
  be taken. Each is a name, or:

  ```yaml
  hidden_items:
    - item: ledger book
      hidden: fallen behind a few of the crates   # where/how it's hidden
      found: what the player notices on finding it
      check: {stat: wits, why: spot it}           # optional: a roll to find it
      needs: seeing stone                         # optional: only findable while carrying this
  ```

  A search aimed somewhere (`where`) finds only what's hidden there, matched by words in the
  item's name and `hidden`; a search that matches nothing in particular covers the whole place.
  The narrator never sees a hidden item until it's found (a partly failed roll gives it a hint
  that something's there), so keep them out of the location's description, which it always sees.
  Places are laid out on the map from the start location along the exits: a compass exit
  (`east`, `north`…) puts its destination one cell that way, `up`/`down` (or `upstairs`/`downstairs`)
  directly above or below it on the next level, and any other exit (`inn`, `out`) in the first free
  cell next to it on the same level (north, east, south, west). Optional `map: {x: 0, y: -1, z: -1}`
  pins a place (x grows east, y south, z is the level: 0 the ground, negative below), and `label` (8 characters at most) names it on the map; by default it's
  the name, shortened.
  Optional `terrain` says what the place is like on the Electron grid map: walled `room`, `corridor`,
  `metal` (a module, deck or ship) or `rock` (a cave or tunnel), or open `street`, `grass`, `forest`,
  `water` or `sand`. `size` (`small`, `medium` or `large`) is how much of its square of the grid a walled
  place fills. Without them they're guessed from the name and description ("a muddy square" is a large
  street; "a cramped cabin", a small room); the campaigns here all say.
- `npcs/<id>.md`: name, location and the traits below; the body is the persona the NPC is played from.

### NPCs: memory and gossip

```yaml
name: Old Pell
epithet: the old man            # what the player calls them before learning the name
appearance: a hunched old man in a sodden wool coat
pronouns: he/him                # used by the model so narration and actions agree; default they/them
speech: >-                      # how they talk; optional. Quoted example lines set the sound
  Short, simple words, bad grammar ("I seen it", "ain't"), drops letters ("nothin'").
location: village-square        # where they are without a routine
routine: [village-square, village-square, village-square, hollow-lantern-inn, hollow-lantern-inn]
perception: 3                   # 1-5, default 2
discretion: open                # open | guarded | secretive, default guarded
goals: [Be believed about what he saw]
knowledge:
  - id: small-figure
    fact: Old Pell saw a small figure carry a light into the Thornwood.
    share: public               # public | trusted | secret, default public
trusts: [marta]                 # NPCs they tell "trusted" things to
```

- **Routine**: one location per turn, cycling (turn n is `routine[n % length]`), so NPCs meet.
  An NPC the player is talking with pauses their routine: talking to or giving them something
  keeps them where they are, and they carry on from where they paused once the conversation ends
  (the player leaves, or spends more than one action not addressing them). Mid-conversation, a line
  with no clear addressee is taken as said to them.
- **Companions**: anyone can be asked along ("come with me", "I help Teo up and take him with me",
  or `/bring <name>`). Someone who'd be reluctant is talked into it with a roll, and stays put if it
  goes badly. A companion goes wherever the player goes, whatever their routine, and is listed as
  "(with you)" in the place (and in the window's "Here" panel). They meet whoever is there like anyone
  else, so they pass on what they know and pick up gossip. Told to wait ("wait here", `/part <name>`),
  they stay where they're left; sent somewhere ("go to your sister in the medbay", `/part <name> to
  <place>`), they go there and stay. Either way they don't go back to their routine.
- **Perception** decides what an NPC remembers of the player's turns (`NOTICE` in
  `src/world/perception.ts`): 2 notices the player coming and going, 3 which way they went, what
  they picked up and what they did, 4 overhears their conversations. Whoever the player talks to
  always remembers the conversation.
- **Discretion** sets how far an NPC passes on what they witness or hear: open → anyone,
  guarded → only NPCs they trust, secretive → no one. Relayed information is never handled more
  loosely than the teller handled it.
- **Exchange**: when two NPCs share a location and haven't talked in 3 turns, the world engine
  works out what each is *allowed* to tell the other that they don't already know; the LLM picks
  what each actually says, based on both sets of goals. Picks outside the allowed set are dropped,
  so secrets can't leak through the model. If the player is there, they see the two talk.
- When the player talks to an NPC, the NPC draws on their goals, knowledge, what the player has given
  them and their memories, in three groups with their own allowances (`RECALL` in
  `src/world/memory.ts`), so a busy evening of comings and goings can't push out what was said:
  their last 20 exchanges with the player (both sides, word for word), the last 12 things they saw
  or overheard, and the last 15 things they heard from others.
- **No repeating**: the NPC is told not to say again what they've already told the player, and to
  move the conversation on. Their reply is also checked against everything they've said to the
  player (`src/narrative/repetition.ts`). If it repeats a sentence, a run of 8 or more words, or
  enough shorter phrases (a quarter of it), they're asked once more, with the repeated words quoted,
  and the second reply stands. Actions in *asterisks* and short lines ("Aye.") don't count.
- **Speech**: `speech` describes how an NPC talks (vocabulary, grammar, habits), and every line they
  say follows it. Example lines quoted in it set the sound, and saying one counts as repeating.
- **The player's name** has to be learned: memories call the player "the stranger" until the player
  says their name to an NPC (or within earshot of one). That gives the NPC the fact "The stranger's
  name is …", which spreads through gossip like any other.
- NPCs whose routine takes them into or out of the player's location are announced
  ("Old Pell follows you from Brackenford Square.").
- **NPC names** work the same way in reverse: the player sees an NPC by `appearance` ("a hunched old
  man in a sodden wool coat") and `epithet` ("the old man") until they hear the name spoken aloud,
  whether the NPC introduces themselves or someone mentions them ("Ask Marta at the inn"). Names in
  narration or in NPCs' *actions* don't count, and are replaced with the epithet until learned. The
  NPCs the player knows are saved as `knownNpcs` in the game state.

### Storage

`campaigns` holds each campaign's current state as JSON; `turns` holds the record of every player
action (turn number, input, intent, world events and output) as the event history; `npc_memories` holds one row per
memory per NPC (what they witnessed, talked about or heard, who from, and how far they'll share
it). The schema is created when the file is opened. JSON is stored as text, timestamps as ISO 8601
text, and `seq` (insertion order) is the integer primary key. The file uses a rollback journal
rather than WAL, which needs shared memory that a Windows drive under WSL doesn't reliably provide.
