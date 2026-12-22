# Architecture — and where the progress-scoping fix landed

A map of the codebase: how the three process layers talk, which store owns what, what
actually persists, and the seam where quiz / vault / chest progress was leaking between
walkthroughs (fixed in `194fa85`).

---

## 1. The shape of the repo

Standard `electron-vite` three-target layout. Each top-level folder under `src/` is a
separate build target with its own tsconfig — they cannot import each other freely, which
is why `shared/` exists. ◂ marks the files the progress-scoping fix touched.

```
src/
├── main/                       Node side. Full fs/git/network access.
│   ├── agent/
│   │   ├── agent.ts            the deepagents run loop: overview, section, chat, review
│   │   ├── model.ts            provider factory, driven by the PROVIDERS table in shared/types.ts
│   │   ├── catalog.ts          "Load models", and whether a local server (Ollama, Splash, LM Studio) is up
│   │   ├── opencode.ts         which protocol the OpenCode gateways serve a model on
│   │   ├── language.ts         which language lessons are written in
│   │   ├── tutor.ts            Glint: one streamed model call per question (§9)
│   │   ├── tutor-prompt.ts     what Glint may and may not say — pure, so it's tested
│   │   ├── schema.ts           zod contract the model fills via submit_* tools
│   │   └── tools.ts            repo_ls / repo_grep / repo_read / repo_diff + makeSubmitTool
│   ├── git/
│   │   ├── diff.ts             branch list, diff computation, SHA resolution
│   │   └── worktree.ts         isolated checkout so the agent reads the feature branch safely
│   ├── store/
│   │   ├── cache.ts            walkthrough JSON on disk, filename = sha1(sessionKey)
│   │   └── settings.ts         config.json — provider, model, API key
│   ├── index.ts                BrowserWindow, Sentry, worktree cleanup
│   ├── ipc.ts                  ~20 ipcMain.handle channels, each Sentry-wrapped
│   └── updater.ts              electron-updater against GitHub Releases; on mac, gated on the signature
├── preload/
│   └── index.ts                contextBridge → window.glassbox. The only door between the two worlds.
├── renderer/                   React 18 + zustand + tailwind + framer-motion. Sandboxed.
│   ├── components/             Walkthrough, LearnPath, SectionCard, Quiz, MiniGame…
│   │   ├── lesson/             LessonPlayer + exercise screens (the Learn loop, §8), Tutor + Glint (§9)
│   │   └── Walkthrough.tsx     ◂ touched — one dialog string
│   ├── game/
│   │   ├── store.ts            ◂ touched — the fix itself
│   │   ├── cosmetics.ts        shop items
│   │   ├── powerups.ts         timed boosts
│   │   └── sfx.ts              sound packs
│   ├── lib/                    lessons.ts (exercise builder), learner.ts (level model), tutor.ts, files.ts, highlight.ts (shiki), threeStage.ts
│   ├── App.tsx                 two screens: Onboarding | Walkthrough
│   └── store.ts                ◂ touched — journey lifecycle wiring
└── shared/
    ├── types.ts                the contract both processes compile against
    └── sentry-config.ts
```

---

## 2. How the three layers talk

The renderer never touches git, the filesystem or the model. It asks `window.glassbox`, the
preload bridge forwards to an `ipcMain` channel, and the main process does the work. Agent
progress flows back as streamed events.

```mermaid
flowchart LR
  subgraph MAIN["MAIN PROCESS · node"]
    direction TB
    IPC["ipc.ts<br/>~20 channels"]
    AGENT["agent/<br/>deepagents + zod"]
    GIT["git/<br/>diff · worktree"]
    DISK["store/cache.ts<br/>sessions/*.json"]
    CFG["store/settings.ts<br/>config.json"]
    IPC --> AGENT
    IPC --> GIT
    IPC --> DISK
    AGENT --> CFG
    AGENT --> GIT
  end

  subgraph BRIDGE["PRELOAD"]
    direction TB
    API["window.glassbox<br/>contextBridge"]
  end

  subgraph REND["RENDERER · react, sandboxed"]
    direction TB
    APP["App.tsx"]
    USTORE["store.ts<br/>journey state"]
    GSTORE["game/store.ts<br/>coins · flags"]
    COMP["components/"]
    APP --> COMP
    COMP --> USTORE
    COMP --> GSTORE
    USTORE -. "setScope(sessionKey)" .-> GSTORE
  end

  LS[("localStorage<br/>glassbox.profile.v1")]

  USTORE -->|"invoke"| API
  API -->|"ipcRenderer"| IPC
  IPC -.->|"agent events"| API
  GSTORE --> LS
```

That dotted `setScope` arrow is the entire structural addition: the journey store now tells
the game store *which* walkthrough is on screen.

---

## 3. Two stores, two lifetimes

Both are plain zustand stores in the renderer, and the split between them is the heart of
the bug. `useStore` is the walkthrough you are looking at — it resets whenever you pick
different branches. `useGame` is your account — coins, level, achievements — and is meant to
outlive every walkthrough. One-shot play flags were filed in the second store while
semantically belonging to the first.

```mermaid
classDiagram
  direction LR

  class useStore {
    +DiffSummary diff
    +Overview overview
    +SectionMap sections
    +StringArray walked
    +ViewMode viewMode
    +enterJourney(diff) void
    +regenerate() void
    +backToOnboarding() void
  }

  class useGame {
    +number coins
    +number xp
    +StringArray achievements
    +FlagMap globalRewarded
    +ScopeMap progress
    +string scope
    +FlagMap rewarded
    +setScope(scope) void
    +clearScope(scope) void
    +rewardOnce(key, coins) number
    +mark(key) void
    +countPrefix(prefix) number
  }

  class Progress {
    +bool quizsolved_secId_qId
    +bool vault_secId
    +bool chest_secId
    +bool challenge_secId
    +bool story_file_chunkId
  }

  useStore --> useGame : sets the scope
  useGame "1" *-- "0..n" Progress : one bucket per scope

  note for useStore "Journey state. Reset every time you pick different branches."
  note for useGame "Profile. Outlives every walkthrough."
  note for Progress "One walkthrough's play state. New in this fix."
```

`rewarded` kept its name and its shape, so all 43 components read it exactly as before. It
is now a derived view — `globalRewarded` merged under `progress[scope]` — which is why the
fix is 3 files instead of 18.

---

## 4. What actually persists

Two independent stores of record, keyed differently — and that mismatch *is* the bug. The
walkthrough cache on disk is keyed by repo, branches and both commit SHAs. The game profile
in localStorage was keyed by nothing at all.

```mermaid
erDiagram
  SESSION_KEY ||--|| PERSISTED_SESSION : "sha1() names the file"
  SESSION_KEY ||--o| WALKTHROUGH_PROGRESS : "scope"
  PERSISTED_SESSION ||--o{ WALKTHROUGH_SECTION : sections
  WALKTHROUGH_SECTION ||--o{ QUIZ_QUESTION : quiz
  WALKTHROUGH_SECTION ||--o| CODING_CHALLENGE : codingChallenge
  GAME_PROFILE ||--o{ WALKTHROUGH_PROGRESS : "progress[scope]"
  GAME_PROFILE ||--o{ GLOBAL_FLAG : globalRewarded

  SESSION_KEY {
    string repoPath
    string base
    string feature
    string baseSha
    string featureSha
    string topic "topic journeys only"
  }
  PERSISTED_SESSION {
    string key PK
    Overview overview
    string_array walked
    UserFinding_array findings
    number updatedAt
    note location "userData/sessions/ sha1 .json"
  }
  WALKTHROUGH_SECTION {
    string id "sec-auth — recycled across repos"
    WalkChunk_array chunks
    string_array insights
  }
  QUIZ_QUESTION {
    string id "q1 — recycled across repos"
    number correctIndex
  }
  CODING_CHALLENGE {
    string id
    string starterCode
  }
  GAME_PROFILE {
    number coins
    number xp
    string_array achievements
    number streak
    note location "localStorage glassbox.profile.v1"
  }
  WALKTHROUGH_PROGRESS {
    bool quizsolved_sectionId_quizId
    bool vault_sectionId
    bool chest_sectionId
    bool challenge_sectionId
    bool story_file_chunkId
  }
  GLOBAL_FLAG {
    bool quest_questId "lifetime — never repeats"
  }
```

Note the two `id` fields flagged *recycled*. The agent picks section ids like `sec-auth` and
quiz ids like `q1` for every repo it has ever been pointed at. Those ids were the only thing
the play flags were keyed by.

---

## 5. The bug, as a picture

**Before** — one flat map. Write `quizsolved:sec-auth:q1` in repo A, read it back in repo B:

- quiz renders with the answer pre-highlighted
- vault reads *"cracked ✓ — replay for fun"*
- chest reads *"opened ✓"*
- chunk stories already revealed, insight slots already pulled

**After** — same key, filed under the active `scope`; quest claims still go to the flat map:

- new branches → clean slate
- same branches, same SHAs → resumes
- `regenerate` → drops that scope
- lifetime counts unchanged: they sum every scope

```mermaid
flowchart TB
  K["mark('vault:sec-auth')"] --> Q{"isGlobalKey?<br/>starts with quest:"}
  Q -->|yes| G["globalRewarded<br/>lifetime, one claim ever"]
  Q -->|no| P["progress[scope]<br/>this walkthrough only"]
  G --> V["rewarded = merged view<br/>components read this, unchanged"]
  P --> V
  V --> UI["Quiz · MiniGame · LootChest<br/>CodingChallenge · LessonPlayer"]

  C["countPrefix('quizsolved:')"] --> SUM["sums globalRewarded<br/>+ every scope"]
  SUM --> STATS["Arcade quests & stats<br/>stay lifetime"]
```

---

## 6. The three files, and why each one

| File | Role | Δ |
| --- | --- | --- |
| `src/renderer/game/store.ts` | the fix | +100 / −6 |
| `src/renderer/store.ts` | lifecycle | +10 / −0 |
| `src/renderer/components/Walkthrough.tsx` | copy | +1 / −1 |

**`game/store.ts`** owns the profile, so it owns the bug. Split the one flat `rewarded` map
into `globalRewarded` (quest claims) plus `progress` keyed by scope, and made `rewarded` a
derived merge of the two. `mark` and `rewardOnce` route by key prefix; `countPrefix` sums
across every bucket so quests and the stats tab keep meaning "ever". Added `setScope` /
`clearScope`, plus a one-time migration that parks pre-existing flags in a legacy bucket —
they still count for stats, they just no longer pre-solve anything.

**`store.ts`** is the only place that knows which walkthrough is current — it already
computes the session key for the disk cache. Three call sites: `enterJourney` points the
scope at that key, `backToOnboarding` clears it, and `regenerate` drops the old scope
because the sections it described no longer exist.

**`Walkthrough.tsx`** — the regenerate dialog promised "your coins and progress stay". Half
of that is no longer true: coins, XP and achievements stay, but this walkthrough's quizzes,
vaults and chests now reset with the sections.

### Key routing reference

| Key | Written by | Bucket |
| --- | --- | --- |
| `quest:<id>` | `Arcade.tsx` | lifetime |
| `quizsolved:<sec>:<q>` | `Quiz.tsx` | per walkthrough |
| `vault:<sec>` | `MiniGame.tsx` | per walkthrough |
| `chest:<sec>` | `LootChest.tsx` | per walkthrough |
| `challenge:<sec>` | `CodingChallenge.tsx` | per walkthrough |
| `story:<file>:<chunk>` | `SectionCard` · `LessonPlayer` | per walkthrough |
| `path:done:<lesson>` · `path:perfect:<lesson>` | `LessonPlayer` | per walkthrough |
| `path:miss:<item>` · `path:fixed:<item>` | `LessonPlayer` (Practice) | per walkthrough |
| `insight:<sec>:<i>` | `Insights.tsx` | per walkthrough |
| `selfcheck:<sec>` | `SelfCheck.tsx` | per walkthrough |
| `hunt:*` | `BugHunt.tsx` | per walkthrough |
| `lesson:*` · `poke:*` · `trace:*` | `LessonMode` · `PokeableCode` | per walkthrough |

---

## 7. Deliberately left alone

- **The agent, the schema, the prompts.** Generation was verified healthy first: a fresh run
  returned 3 quiz questions, a coding challenge, insights and traces, and the payload passed
  `sectionSchema`. Nothing was missing — it was arriving and rendering as already-played.
- **The 43 components.** Keeping `rewarded` as a same-shaped derived view meant zero
  call-site churn.
- **Coins, XP, level, streak, achievements, cosmetics, SRS deck, speedrun bests.**
  Account-level by design. The deck's schedules are filed per walkthrough, though: card ids like
  `sec-auth:q1` repeat from one course to the next.
- **Per-user profiles.** Still one profile per machine — the scope added here is per
  walkthrough, not per person. That remains open.

---

## 8. Learn mode — the lesson loop

The default view is a Duolingo-style path rather than one long stream. Each node is a lesson;
each lesson is a short queue of screens built by `lib/lessons.ts` from the agent's section
payload — so cached sessions get lessons too, and nothing here calls the model except the
optional "explain it in your own words" grader.

```
LearnPath ── warm-up (arch recon) ── lesson per section ── verdict
   │
   └─ LessonPlayer(queue)            Check → green / red sheet → Continue
        idea       the section in plain words + analogy + glossary (no grading)
        diagram    section.diagram, stepped through hop by hop      (no grading)
        tapnode    the same picture: where does it go next?
        walk       chunk.read, a few lines lit at a time            (no grading)
        trace      follow one value through the code                (no grading)
        whatif     section.whatIf: switch input, watch lines run    (no grading)
        mini       a simplified 3-8 line version of the next block (no grading)
        learn      the block's story, short insights                (no grading)
        choice     predict a block (chunk.check), quiz, guess a value
        tapline    find the line where a trace step happens
        match      the primer's words ↔ their meaning (else names ↔ what they are)
        order      put a trace (or the arch flow) in order
        blank      fill a code symbol into an insight
        explain    free text, AI-scored, ungraded
```

- **Teach before you test.** A lesson opens with `section.primer` — the idea in jargon-free
  words, an everyday analogy and 2-4 terms — and each block is introduced by `chunk.mini`, a
  simplified snippet, before its real code. Both are agent-written schema fields, and both are
  optional in the renderer, so sessions cached before they existed fall back to the plain
  summary and skip the mini screen.
- **A lesson is sittable.** `CAPS` in `lessons.ts` limits blocks, questions and exercises per
  level; a test keeps every level under 20 screens.
- **One payload, three lessons.** The agent writes every layer up front (`diagram`, `whatIf`,
  `chunk.read` with notation notes, `mini`) and `buildSectionLesson(…, level)` picks. Changing
  level therefore never costs a model call. The renderer checks what the model wrote
  (`validDiagram`, `validRead`, `validWhatIf`) and drops what doesn't hold up, e.g. an arrow to a
  box that isn't there, rather than showing it.
- **The level is inferred, from zero.** `learner.ts` keeps a 0–100 rating, Elo-style: each graded
  first attempt at an item of known difficulty moves it. Three snippets in the first warm-up move
  it fast. Thresholds overlap so one answer can't flip the level back and forth. Retries, replays
  and Practice don't count — they measure memory. It lives in the profile, not the walkthrough.
- **Whole-codebase courses** are topic journeys with a fixed topic (`CODEBASE_TOPIC`).
- **One language, chosen once.** `Settings.language` (`auto | en | de`) picks the `Strings`
  table in `lib/i18n.ts` — a typed interface, so a language that forgets a string fails to
  compile — and is spelled out to the agent by `languageBrief()`, appended to every mission.
  The start screen, settings and header use `useSay()` with both languages side by side.
  The Arcade, shop and side games use `tr('English text')`, looked up in `lib/chrome-de.ts`; a test
  fails when an entry is missing. A cached lesson keeps the
  language it was generated in until it is regenerated.
- **Predict before you read.** Every block is asked about first (`chunk.check`, a new optional
  schema field; older sessions fall back to "which gist fits this code"), then explained.
- **Mistakes come back, twice.** A wrong answer re-queues the item at the end of the lesson and
  records `path:miss:<item>`. After `MAX_RETRIES` the lesson lets it go so it can always be finished; the rail's Practice lesson replays open misses until `path:fixed:<item>`.
  Warm-up items are guesses (`guess: true`) and are never re-queued.
- **Calm rewards.** Lessons pay out once, on the results screen, through
  `useGame.completeLesson` — no crits, combos or screen shake mid-lesson. That call also feeds
  the daily goal (`DAILY_GOAL_XP`) and extends the streak, which now counts days with a finished
  lesson rather than days the app was opened.
- **Read mode keeps working.** Items still record the old one-shot keys (`story:`,
  `quizsolved:`, `insight:`, `selfcheck:`, `trace:`), so mastery rings, chests and the review
  deck in the Read/Slides views reflect what was learned in lessons.

## 9. Glint — the tutor

`askTutor` is deliberately not the agent: one direct, streamed model call without tools, so help
arrives in seconds instead of minutes. The renderer describes the current screen (`screenOf` in
`lib/tutor.ts`), the main process adds the code around it from the reviewed commit, and tokens come
back as agent events on scope `tutor:<id>`.

- **Hints until you've answered.** The prompt carries the right answer marked "for you only" plus a
  hard no-spoiler rule while `screen.answered` is false. It's a prompt, not a guarantee.
- **Repository text is data.** Code goes in fenced and labelled as such, and is capped in size.
- **Nothing outlives the lesson.** The conversation belongs to the player, not the panel: close the
  panel or go to the next screen and the reply keeps arriving. Stop, leaving the lesson and a 90 s
  timeout cancel the call. Errors are translated by `explainError` and can be retried.
- **"Look in the repo"** hands the question to the slow path, the full agent (`askWhy`).

## 10. Tests

`npm test` runs vitest over the pure parts: level model, lesson building per level, validation of
model output, grading, tutor prompt rules, streak dates. CI runs it before building, and the release
job won't build without it. Components and real model output are not covered.

`npm run smoke` starts the built app and passes once the first screen is drawn. CI and the release run
it on macOS, Windows and Linux, because a dependency that cannot load in Electron passes every other
check and then crashes on launch.

`npm run test:lesson` then plays the warm-up and the first lesson of a saved course (`test/sample`)
through to the results, on the same three systems. It needs no API key, so the tutor and lesson
generation are not part of it.

## 11. Shipping it — signing, and why mac updates hang off that

`.github/workflows/release.yml` builds all three platforms on every push to `main`,
versions them `0.1.<run_number>` so each one is strictly newer, and publishes the
installers plus the `latest*.yml` feeds to a GitHub Release. `src/main/updater.ts`
reads that feed, downloads in the background, and installs on quit.

macOS splits off from the other two. Squirrel.Mac — the mechanism that lets an app
replace itself in place — only proceeds if the running bundle carries a valid
Developer ID signature, and it finds that out *after* downloading the archive. So
`setupAutoUpdater` shells out to `codesign -d --verbose=2` first (≈30 ms, reads the
signature rather than hashing the bundle) and looks for an
`Authority=Developer ID Application` line. A notarized release updates itself; an
unsigned local build never checks, instead of burning a download it cannot apply.

The signing itself is entirely configuration — `build.mac` in `package.json`
(Hardened Runtime, `build/entitlements.mac.plist`, `notarize: true`, and
`identity` pinned to `"Developer ID Application"` so electron-builder cannot fall
back to a certificate of the wrong kind) plus five `CSC_*`/`APPLE_*` env vars in
the release job. Both degrade on purpose: no
certificate means electron-builder skips signing, no Apple credentials mean it
skips notarization, and the run still produces a working unsigned DMG with a
warning in the summary. [docs/signing.md](signing.md) is the one-time Apple setup.
