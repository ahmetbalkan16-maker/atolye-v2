# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Project Overview

Atölye V2 is a Turkish-first, AI-powered personal documentary production studio built on Next.js
(App Router). A user submits a single topic; the platform pipelines it through
`research → script → scenes → visuals → animation → audio → assembly → thumbnail → seo → youtube → export`
to produce a publish-ready video. It's designed as a personal, self-hosted "Secure Remote Personal
Studio," not a multi-tenant SaaS product — the user is the director, Atölye is the production crew.
See `ATOLYE_CONTEXT.md`, `VISION.md`, and `PROJECT_PHILOSOPHY.md` for the product framing behind
architectural decisions.

## Commands

- `npm run dev` / `npm run build` / `npm run start` — Next.js dev/build/start.
- `npm run lint` — ESLint. Full-repo lint is expected to pass with 0 warnings before a sprint is
  considered done. On this Windows machine use `node scripts/lint-yerel.mjs` instead: under
  `D:\ÜRETİM` the "İ" lower-cases to two characters, ESLint's repo-relative paths shift and none of the
  config's ignores match (`npm run lint` there reports ~167k problems, all from `node_modules`). CI (Linux)
  runs `npm run lint` unaffected. The baseline is 0 errors / 0 warnings since 2026-11-05 (the 13 old
  unused-import warnings in Sprint 129-era operator/smoke scripts were removed; no check pins those files).
- `npx tsc --noEmit` — required after any change; a change is not considered complete until this
  passes.
- Smoke tests are plain scripts, not a test framework: `npx tsx scripts/smoke-<name>.ts` runs one
  suite and prints e.g. `PASS (N scenarios)` to stdout. There's no jest/vitest — everything is
  `node:assert/strict` driven. There are ~625 `scripts/smoke-*.ts` files, roughly one per
  sprint/feature area; `node scripts/tum-smokelar.mjs` runs them all (in a dev worktree) and sorts failures
  into frozen evidence (v1 suites kept with their raw FAIL beside a passing successor), environment
  (wake assets, live `data/projects`, real FFmpeg, junction TEMP…) and real ones. When changing a `src/lib/...` file, `grep` `scripts/` for the filename to
  find its smoke script(s) and any scripts that exercise it transitively, and run those — the
  matching entry in `ATOLYE_CHECKPOINT.md` (see below) usually lists the exact regression set a
  prior sprint validated for that area.
- `npm run production:acceptance:*` (readiness-only, diagnose, reprepare, execute, resume, legacy
  reauthorization, retry-budget extension) — operator CLI for gated durable production execution,
  backed by `scripts/run-production-acceptance.ts`. These touch real durable/production state and
  are not routine dev commands.
- `npm run production:acceptance:regeneration-plan` / `:prepare-regeneration` —
  `scripts/run-production-regeneration.ts`, for regenerating already-completed pipeline stages.
- `npm run runtime:backup:inventory|create|verify|restore-verify` — runtime storage backup tooling
  (`scripts/runtime-backup.ts`).

## Architecture

### Layout

- `app/` — Next.js App Router pages and API routes (`app/api/**/route.ts`). Routes only
  orchestrate: parse the request, call into `src/lib` services, shape the response. Business logic
  does not belong here.
- `src/components/` — UI components (`dashboard/`, `projects/`, `studio/`, `assets/`).
- `src/lib/` — all business logic, organized by pipeline stage/concern (see below).
- `src/types/` — shared types; `src/types/project.ts` defines the canonical `ProductionStepKey` /
  `ProjectStatus` stage enum and the project package manifest shape.
- `data/projects/` — JSON-file-backed project records (one project = one manifest of pipeline
  stage state).
- `scripts/` — smoke tests and operator CLI entry points.
- `docs/` — supplementary notes: `Architecture.md`, `Decisions.md`, `CodingStandards.md`, and deep
  audit docs (`PRODUCTION_STORAGE_RELOCATION_AUDIT.md`, `PRODUCTION_EXECUTION_SAFETY.md`,
  `PRODUCTION_EXECUTION_PHASE_REVIEW.md`).

### Pipeline execution layer (`src/lib/pipeline/`)

The stage order above is centrally defined and must not be reordered or forked into a second
orchestrator:
- `PipelineRunner.ts` — top-level entry for starting/resuming/retrying a project's pipeline.
- `PipelineStageExecutor.ts`, `PipelineQueueScheduler.ts`, `PipelineRecoveryPlanner.ts`,
  `PipelineFailedStageRetry.ts`, `PipelineRetryAdmission.ts` — dispatch, scheduling, crash-recovery
  planning, and retry admission around the fixed stage order. Continuation is bounded and
  non-recursive: one dispatch call advances at most one stage.
- `PipelineJobManager.ts` / `PipelineJobMutationLock.ts` — persisted job/attempt records and
  mutation locking. The lock is **process-local**, not distributed — concurrent multi-process
  writers to the same project are a known open risk, not a solved problem.

### Production execution layer (`src/lib/production/`, ~100 files)

Sits on top of the pipeline as the durable/production-grade execution path: acceptance gating
(`ProductionAcceptance*`), durable claim/lease/attempt/recovery (`ProductionExecutionDurable*`),
the stage dependency graph (`ProductionDependencyGraph.ts`), health/intelligence reporting
(`ProductionHealth*`, `ProductionIntelligence*`), and completed-stage regeneration
(`ProductionCompletedStageRegeneration*`). This is the most heavily audited, fail-closed part of
the codebase (see the ADR-016/017/018 entries in `ARCHITECTURE_DECISIONS.md`) — before modifying
anything here, read the corresponding sprint entry in `ATOLYE_CHECKPOINT.md` for the invariants it
verified.

### Per-stage modules

Each pipeline stage has its own `src/lib/<stage>/` folder, and each generation-capable stage
follows the same provider trio: a `<Stage>Provider` interface, a `Mock<Stage>Provider` (safe
default, deterministic), a real provider (e.g. `OpenAI<Stage>Provider`, `FFmpeg<Stage>Provider`),
and a `<Stage>ProviderRouter`/`ProviderConfig` that resolves which one to use from env. Prompt
construction lives in `<stage>/prompts/`. Stages: `ai/` (research/script/scenes via
`src/lib/ai/steps/`), `visuals/`, `animation/`, `audio/`, `video/` (per-scene video, e.g.
`FFmpegSceneVideoProvider`), `assembly/` (final video assembly, distinct from `video/`),
`thumbnail/`, `seo/`, `youtube/` (package build + `publish/` for the YouTube Data API upload), and
`export/`.

### Provider / AI Router pattern

No stage is hard-wired to one AI vendor. Each capability is selected via an env var
(`AI_PROVIDER`, `IMAGE_PROVIDER`, `ANIMATION_PROVIDER`, `AUDIO_PROVIDER`, `VIDEO_PROVIDER`,
`VIDEO_ASSEMBLY_PROVIDER`, `THUMBNAIL_PROVIDER`, `YOUTUBE_PROVIDER`, ...) and resolved through a
router (`src/lib/ai/router/AIRouter.ts` for text AI; a per-domain `*ProviderRouter.ts` elsewhere)
against a common interface for that domain. A `mock` provider is always the safe default; real
providers require explicit activation and unknown/misconfigured provider names fail closed rather
than silently falling back to mock mid-pipeline.

### Runtime storage & asset model

- `src/lib/runtime/RuntimeStoragePaths.ts` resolves the runtime storage root (`ATOLYE_RUNTIME_ROOT`
  env var, else a legacy in-repo default) into an explicit `RuntimeStorageContext`. Storage
  reads/writes bind to this context rather than assuming an ambient filesystem root — this is what
  lets two runtime roots (e.g. two projects, or a migration source/target) be proven not to
  cross-influence each other.
- `src/lib/storage/FileStorage.ts` and `src/lib/assets/storage/` handle atomic writes (temp file +
  fsync + rename), path containment, and symlink/junction-escape rejection.
- Assets are append-only: regenerating a stage never deletes or overwrites a prior asset in place;
  old assets and their manifest entries are retained.
- Project manifests (`data/projects/*.json`, via `src/lib/projects/ProjectManager.ts` /
  `ProjectReader.ts` / `ProjectWriter.ts`) are the authoritative record of pipeline/production
  state. New pipeline stages should extend the manifest rather than inventing a parallel state
  store.

## Working conventions

This project is developed across many sequential AI sessions under strict, checked-in rules in
`AGENTS.md` (imported above) and `ATOLYE_AI_RULES.md` — the highlights that matter day-to-day:

- Preserve existing architecture; don't introduce a second orchestrator, a second provider-routing
  mechanism, or a parallel storage root alongside an existing one.
- Prefer small, backward-compatible changes over large refactors; don't move files or restructure
  folders without a concrete reason.
- Business logic belongs in `src/lib` (service/manager/pipeline layers), never in API routes or
  components.
- `ATOLYE_CHECKPOINT.md` is the authoritative, continuously updated log of what's actually done, in
  progress, blocked, or risky, prepended with the newest sprint first. It's very large — use
  `grep -n "^## Sprint" ATOLYE_CHECKPOINT.md` or `grep -n "^### Sprint" ATOLYE_CHECKPOINT.md` to
  jump to entries rather than reading it start to end. Check it before assuming a feature is
  unimplemented, and before starting work in `src/lib/production/`.
- **Teach the brains in every commit message (owner 2026-11-12: "burda yapılan her şeyi gerekli beyinler öğrensin",
  free of cost).** The developer brain reads every V3 and main-AYAS commit's code from Git by itself (the development
  branch too, before go-live). What code cannot say goes in as lesson lines, one English sentence each (≤300 chars):
  `Ders-<kurgu|arastirma|mizah|kalite|kostum|gelistirici>[<konu>]: <lesson>` — written into that brain's memory once,
  without a model (`src/lib/v3/council/CommitLessons.ts`; details in the `v3-gelistirici` skill).
- **STANDING ORDER — every fix is a case the brains keep (owner 2026-11-13, "kesin emir", never to be asked again:
  "claude'da yapılan her düzeltme, iyileştirme, hata beyinlere aktarılsın; nasıl olduğu, nasıl çözüldüğü, bütün gerekli
  bilgiler; ileride böyle sorunları kendileri yapabilsin; her çıkan sorunda otomatik").** Every fix, improvement or error
  handled in a Claude session — in code, in a production's data, or by hand in a running order — is handed to the brains
  as a whole case, not only a one-line lesson: what was seen (symptom, where, which video/scene), the root cause, how it
  was solved (files, functions, data changed), how it was proven, and how to catch it next time. In a commit this is the
  `Vaka` block next to the `Ders-` lines (format in the `v3-gelistirici` skill); a hand fix with no commit (a patched
  episode, a stopped and resumed order) is recorded the same way into the brains' case library. The brains must get
  similar past cases automatically whenever a new problem shows up (a council finding, a failed step, a development job),
  so they can solve it themselves. Never skip this, and never take a change live before its case is recorded.
- **STANDING ORDER — review every V3 video end to end (owner 2026-12-04, "kesin emir").** After every V3 video, without
  being asked, scan the whole video: picture (contact sheets every 1–2 s, dense frames of the hook and the ending), text
  (overlap, cut, too small, see-through cards), characters (overlap, costume flips, pop-in), narration shown on screen,
  transitions (black or empty frames), sound (loudness, clicks, ducking, gaps), the cover and the description. Fix what is wrong automatically
  (episode data → validate → rerun from the earliest step; code → reviewed, tested, never under a running production), ask
  the owner only for publishing or hours-long re-renders, and hand every fault and fix to the brains as a case (`Vaka`
  block or `scripts/v3/vaka.ts ekle`), unfixed ones too.
- Don't `git commit` or `git push` without explicit user approval, even after a change is verified
  — this holds regardless of how confident the change is.
  - **Standing exception (M18.1, user policy):** a human clicking **"BATCH ONAYLA VE UYGULA"** in
    Gelişim Merkezi, on an AYAS-governed micro-improvement batch that is `READY_FOR_REVIEW`, is
    itself the one required explicit approval for that batch's commit and push — no further
    per-commit confirmation is needed for that specific action. This exception is intentionally
    narrow: it covers only `AyasMicroBatchApprovalService.approveAndExecuteAyasMicroBatch`, which
    binds the click to an exact `batchId` + `batchHash` (any drift — HEAD, an item, the hash itself
    — invalidates the authorization and blocks publication), still runs the mutation through
    Package C unmodified, still Graphify-verifies every applied item and the whole batch again
    before staging, and still refuses to commit/push if any check fails. The same single-click
    principle also covers the individual-proposal case, now built: a human clicking **"ONAYLA VE
    UYGULA"** in Gelişim Merkezi on a `PENDING`, `SAFE`, patch-artifact-backed proposal is the one
    required explicit approval for that proposal's commit and push, scoped to
    `AyasProposalApprovalService.approveAndExecuteAyasProposal` and bound to the exact `proposalId`
    + `proposalHash` the human reviewed (any drift invalidates it, exactly like the batch case
    above). `REVIEW_REQUIRED`/`FORBIDDEN_AUTONOMOUS` proposals remain permanently excluded from
    this — they are never `SAFE`, so `AyasApprovalInboxStore.decide()` refuses to approve them
    regardless of any UI action. A further owner-approval layer
    (`AyasAutonomousExecutionGate.decideAyasOwnerApproval`) sits on top of this same primitive for a
    fully autonomous APPROVE/REJECT flow, but it stays inert unless `AYAS_AUTONOMOUS_EXECUTION_ENABLED=1`
    is explicitly set in the deployment environment — off by default, so it grants no standing
    exception beyond what is already documented here. The same single-click principle covers one
    more owner action (owner decisions 2026-10-15, "dene, sonra uygula"): a human clicking
    **"Uygula"** on an update radar card (the Güncelleme Radarı lives in the Brain console's **Araştırma**
    tab, `/brain?panel=research`; Gelişim Merkezi only lists each update's state and links there), on a `PASSED` update trial run on the
    current HEAD, is the one required explicit approval for that update's commit, push and live
    publish. It is scoped to `AyasUpdateApprovalStore.decideAyasUpdateApply` (bound to the exact
    `trialId` + `trialHash`; any drift of HEAD, the tested `package.json`/`package-lock.json` bytes
    or the approval invalidates it) and carried out only by the observer's update executor through
    the guarded publication's `dependency-update` lane, which accepts exactly `package.json` +
    `package-lock.json` — the root's, or (owner decision 2026-11-02, "hangisi ayası atölyeyi gelişime
    açacaksa yapalım") exactly `remotion-v3/package.json` + `remotion-v3/package-lock.json` for a
    V3 Remotion update, never a mix — never force-pushes and never resets after a commit, followed by
    `scripts/ayas-publish-live.ps1` with its own health check and rollback (a `remotion-v3` update
    then reinstalls the canonical `remotion-v3/node_modules` while no V3 production runs). The earlier
    "Onayla ve dene" click only lets AYAS try the update in a separate worktree; it commits nothing.
    Every other commit/push in this repository —
    including this service's own infrastructure changes — still requires separate explicit approval
    as above.
  - **Code lane (owner decision 2026-11-09, "ayas tamamen otomatik çalışacak, benim onay uygula diye
    tıklama ile onay alıp yapacak"):** a human clicking **"ONAYLA VE UYGULA"** in Gelişim Merkezi on a
    `hazir` developer build — a development-queue job built unattended by `scripts/v3/gelistirici.ts`
    in its own worktree, for V3 (Claude Code `claude -p` or the studio's apprentice) or, with
    `kapsam: "ayas"`, for main AYAS (Claude only) — is the one required explicit approval for that build's commit,
    push and live publish. It is scoped to `applyAyasCodeChangeAction` →
    `AyasCodeChangeStore.decideAyasCodeChangeApply` (owner admission subject `code-apply`, action
    `applyAyasCodeChange`, which authorizes nothing else) and bound to the exact `jobId` + `buildHash`
    the human reviewed (job, branch, build commit, base, every file's sha256 and the checks; any drift
    invalidates it). It is carried out only by the observer's update executor (`CODE_APPLY`,
    `AyasCodeChangeApplyRunner`): the build is proven from Git alone; on a moved HEAD none of its files
    may have changed since its base and its checks run again in a separate worktree (otherwise STALE
    and the job is rebuilt); then the guarded publication's `code-change` lane commits exactly the
    build's files and pushes without force, never resetting after a commit, followed by the Graphify
    closure and the automatic live publish below. A build touching V3 sources waits while a V3 order
    runs or waits. What the lane refuses (`AyasCodeChangeLane.ayasCodeLaneRefusals`: anything outside
    `src/`, `app/`, `scripts/`, `docs/`, `content/v3/`, `remotion-v3/src/`; the homepage;
    `src/lib/brain/autonomy/`; operator and `.ps1`/`.mjs` scripts; the development queue's own modules;
    `docs/ayas-execution/`; every `BrainPatchSafety` FORBIDDEN_AUTONOMOUS target, eval-pinned suites
    included; anything needing a restart or a config write) can never be carried this way, and no
    build may loosen those refusals. `ATOLYE_AYAS_GELISTIRME=0` stops main-AYAS jobs. Changes to the
    lane, the queue or the executor themselves still need separate explicit approval. Details:
    `docs/AYAS_KOD_HATTI.md`.
  - **Automatic live publish (owner decision 2026-10-19, "bir görev bitince otomatik olarak canlıya
    aktarılsın"):** a commit that is already pushed (HEAD equals its upstream on a clean tree) and
    changes application files the live snapshot lacks goes live without a further owner click. The
    observer's update executor decides with `AyasAutoLivePublish` and runs the existing
    `scripts/ayas-publish-live.ps1 -Commit <sha> -Apply` through
    `AyasUpdateApplyRunner.runAyasAutoLivePublish` (own snapshot build, refusal while the live app
    has a running job, health check, automatic rollback). It never publishes an unpushed, older or
    non-descendant commit, tries a commit at most twice, never retries one that was rolled back,
    waits while the owner chatted with AYAS in the last 5 minutes, and stops with
    `AYAS_AUTO_LIVE_PUBLISH=0`. A committed change to `scripts/ayas-access-daemon.ps1` reaches the
    running access supervisor through its own handover between two cycles. This covers the live
    publish only: it grants no commit or push, which still need the approval described above (for a
    Claude session, the AGENTS.md session-end rule).
  - **Batched go-live for Claude sessions (owner 2026-11-13, permanent: "her zaman toplu canlı alma
    yapalım, sürekli canlı alma yapmayalım"):** commit and push the feature branch after every verified
    step, but never merge into the live branch at the end of a task; list what waits and go live only
    in one batch when the owner asks for it. The same day the owner said "evet" to turning the
    observer's automatic live publish off too: the canonical `.env.local` carries
    `AYAS_AUTO_LIVE_PUBLISH=0` (executor dry run: `"autoLive":"DISABLED"`), so main-AYAS code-lane
    commits also wait for the batch. A batch go-live runs `scripts/ayas-publish-live.ps1 -Commit <sha>
    -Apply` by hand (or removes that line for one tick and puts it back).
    **Changed 2026-11-27 (owner: "bütün geliştirmeler için canlıya alma serbest olsun, sadece bizim burda yaptığımız
    geliştirmeler toplu canlıya alma olsun"):** the canonical `.env.local` now has `AYAS_AUTO_LIVE_PUBLISH=1` (backup in
    `D:\ÜRETİM\private\host-settings-backup\`), so AYAS's own developments (code lane, grace approvals, update applies,
    Bekçi's learned checks) go live automatically again. Claude-session work stays batched: it lives on the feature branch
    and reaches the live branch only at a batch go-live the owner asks for — never merge it into the live branch earlier,
    because the observer would publish it at once.
  - **Grace auto-approval (owner 2026-11-19, in his words: "gelişim merkezine gelen ... geliştirmelerini
    benden onay almadan yapmasını istiyorum; örnek veriyorum, böyle bir geliştirme keşfetti, 5 dakika
    orada onayda beklesin, ben onay vermezsem bile kendisi işleme alsın ve onaylasın"; this was also his
    explicit approval for changing the lane, the queue's approval and the executor for it):** an item
    that waits in Gelişim Merkezi for one of the four one-click approvals above — a `READY_FOR_REVIEW`
    micro-batch, a `PENDING` `SAFE` patch-artifact proposal, a `hazir` developer build, a `PASSED` update
    trial on the current HEAD — and has waited `AYAS_GRACE_AUTO_APPROVE_MS` (default 300000, never
    under 60000) since the observer's update executor first recorded it ready, with no owner REDDET /
    ERTELE / "Otomatik onayı durdur", is approved by that executor through the same service the click
    calls (`performAyasOwnerPublication`, `decideAyasCodeChangeApply`, `decideAyasUpdateApply`), bound to
    the same id + hash, with every gate of the click path (Package C, Graphify, TypeScript, tests, lane
    refusals, guarded publication). In place of the session it carries a sealed standing-grace admission
    (`AYAS_OWNER_STANDING_GRACE_V1`, own seal domain, ready time and elapsed wait on record, accepted only
    for those four actions; `mintAyasOwnerGraceAdmission`, called only by `AyasGraceAutoApprovalRunner`),
    and the ledger `data/brain/self-improvement/grace-approvals/` records `owner-standing-grace: <ms> ms
    elapsed since <readyAt>`. At most one item per executor run; a changed hash waits again from the
    start; a failed attempt is never retried by itself; it waits while the owner chatted with AYAS in the
    last 5 minutes, while another publication runs, and (V3-touching items) while a V3 order runs or
    waits. Never approved this way, always the owner's: `REVIEW_REQUIRED`/`FORBIDDEN_AUTONOMOUS` and
    non-patch-artifact proposals, anything the code lane refuses (homepage, `src/lib/brain/autonomy/` and
    the rest of the approval/execution machinery, eval-pinned files, operator scripts, restart or config
    writes), the approval surfaces themselves (`app/brain/actions.ts`, `src/lib/auth/`, the Gelişim
    Merkezi approval components), proposals the owner deferred or rejected once, and updates that bring a
    new known vulnerability. It grants commit and push only: live publish still follows the batched
    go-live rule above (a grace-approved update is not taken live while `AYAS_AUTO_LIVE_PUBLISH=0`).
    `AYAS_GRACE_AUTO_APPROVE=0` turns it off (no countdown starts; turning it on gives every item its
    full wait). Details: `docs/AYAS_KOD_HATTI.md`.

## graphify

This project has a knowledge graph at `.graphify/` (canonical file `.graphify/graph.json`; the legacy
`graphify-out` directory is not used by anything) with god nodes, community structure, and cross-file
relationships. The full contract — canonical path, freshness fields, fail-closed rules, host configs — is
in `docs/AYAS_GRAPHIFY_INTEGRATION.md`.

Rules:
- For codebase questions, first run `graphify query "<question>"` when .graphify/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Before modifying or removing a symbol, run `graphify explain "<symbol>"` to see what depends on it, and `graphify review-analysis --files <changed files> --graph .graphify/graph.json` for blast radius — surfaces real fan-in before you touch shared code, especially anything in `src/lib/pipeline/` or `src/lib/production/`. (The installed Graphify 0.17 CLI has no `affected` command.)
- Check freshness with `npx tsx scripts/ayas-graphify-status.ts`. Structural freshness (`lastAnalyzedHead == HEAD`, `stale=false`, worktree covered) is what gates work; the semantic description/label marker is separate and never blocks. Graphify itself extracts no nodes for `.ps1` scripts, CI workflows or the colliding `app/api/assets/*/[slug]/[fileName]/route.ts` files; `scripts/graphify-structural-complement.mjs` adds them (see `docs/AYAS_GRAPHIFY_INTEGRATION.md` §9). If status lists such a file as incomplete, re-run the complement; until then review it directly.
- If .graphify/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read .graphify/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update --scope all --no-description --no-label .` to keep the graph current (AST-only, local, no API cost; the two flags stop it from writing assistant-mode description batches and the semantic pending marker), then `node scripts/graphify-structural-complement.mjs --apply --out <TEMP>/fragment.json --receipt <TEMP>/receipt.json` (local parse only; it replaces its own earlier nodes and never touches Graphify's).
