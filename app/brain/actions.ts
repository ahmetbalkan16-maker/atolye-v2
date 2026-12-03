"use server";

/**
 * Atölye Brain Core — server actions (Sprint 186).
 *
 * `refreshBrainConsole` re-reads the Brain's durable state (read-only).
 *
 * `askAyas` wires the chat panel to the same governed `streamAyasChat` pipeline
 * used by the streaming route. That pipeline uses the AYAS model profile and
 * never resolves from `AI_PROVIDER`, so a stray `AI_PROVIDER=openai` cannot
 * route AYAS chat to a paid API. The optional `AYAS_OLLAMA_MODEL` override still
 * applies only to AYAS chat (spec §3).
 *
 * It deliberately does NOT go through `runObservedAIRequest`: that path writes
 * `data/projects/<slug>/ai-usage.json` (`unknown` slug when context-less — a
 * file the operator asked us not to touch), and its cost guard is a no-op for
 * the free `ollama` provider anyway. `askAyas` writes no telemetry.
 *
 * The execution gate stays CLOSED: chat is prompt → text. It enqueues nothing,
 * runs no task/pipeline/GPU, approves nothing.
 */

import { loadAyasOwnerPreviewInboxView } from "@/lib/brain/autonomy/AyasOwnerExactPreviewInbox";
import { execFileSync } from "node:child_process";

import { cookies } from "next/headers";

import {
  loadBrainConsoleSnapshot,
  type BrainConsoleSnapshot,
} from "@/lib/brain/ui/BrainConsoleSnapshot";
import {
  loadBrainSelfHealSnapshot,
  type BrainSelfHealConsoleSnapshot,
} from "@/lib/brain/ui/BrainSelfHealConsoleSnapshot";
import { loadAyasStudioContext } from "@/lib/ayas/AyasStudioContext";
import { resolveAyasChatModelProfile, AYAS_MODEL_ENV } from "@/lib/ayas/AyasModelProfile";
import { loadAyasProductBrainContext } from "@/lib/ayas/AyasProductBrain";
import { streamAyasChat, type AyasChatStreamEvent } from "@/lib/ayas/AyasChatStream";
import { createBrainSelfHealStore } from "@/lib/brain/selfheal/BrainSelfHealStore";
import { createAyasApprovalInboxStore, type AyasInboxDecision } from "@/lib/brain/autonomy/AyasApprovalInboxStore";
import { type AyasApprovalInboxView } from "@/lib/brain/autonomy/AyasApprovalInboxView";
import { loadAyasGoalDevelopmentView } from "@/lib/brain/autonomy/AyasGoalDevelopmentView";
import { loadAyasResearchEngineStatusView, type AyasResearchEngineStatusView } from "@/lib/brain/autonomy/AyasResearchEngineStatusView";
import { AyasUpdateApprovalError, createAyasUpdateApprovalStore, decideAyasUpdateApply, decideAyasUpdateApproval, type AyasUpdateApprovalDecision } from "@/lib/brain/autonomy/AyasUpdateApprovalStore";
import { createAyasUpdateTrialStore } from "@/lib/brain/autonomy/AyasUpdateTrialStore";
import { AyasModelOperationError, createAyasModelOperationStore, decideAyasModelSwitch, decideAyasModelTrial } from "@/lib/brain/autonomy/AyasModelOperationStore";
import { createAyasModelWatchStore } from "@/lib/brain/autonomy/AyasModelWatch";
import { AyasSafeModeBlockedError } from "@/lib/ayas/safety/AyasSafeModeReader";
import { scheduleAyasGoalResearch, createAndScheduleAyasGoalResearch, controlAyasGoalResearchJob } from "@/lib/brain/autonomy/AyasGoalResearchSchedule";
import { resolveAyasResearchGateRoot } from "@/lib/brain/autonomy/AyasResearchScheduler";
import type { AyasGoalResearchCatchUpPolicy } from "@/lib/brain/autonomy/AyasResearchSchedulerStateStore";
import { detectAyasResearchStatusIntent, buildAyasResearchStatusSpokenAnswer } from "@/lib/brain/autonomy/AyasResearchStatusIntent";
import { resolveAyasPreReasoningIntentWithOrders } from "@/lib/ayas/AyasIntentRouting";
import { answerAyasVideoIntent } from "@/lib/ayas/AyasVideoOrder";
import { answerAyasLiveInfo } from "@/lib/ayas/liveinfo/AyasLiveInfoLookup";
import { executeAyasApprovedProposalWith, defaultAyasProposalExecutionDeps, AyasProposalExecutionError } from "@/lib/brain/autonomy/AyasProposalExecutionService";
import { AyasMicroBatchApprovalError } from "@/lib/brain/autonomy/AyasMicroBatchApprovalService";
import { defaultAyasProposalApprovalDeps, AyasProposalApprovalError } from "@/lib/brain/autonomy/AyasProposalApprovalService";
import { decideAyasOwnerApproval, type AyasOwnerDecision } from "@/lib/brain/autonomy/AyasAutonomousExecutionGate";
import { runAyasOwnerPublicationInWorker } from "@/lib/brain/autonomy/AyasOwnerPublicationWorker";
import { withAyasOwnerPublicationExclusive } from "@/lib/brain/autonomy/AyasOwnerPublicationQueue";
import type { AyasApprovalBindingSnapshot } from "@/lib/brain/autonomy/AyasApprovalBinding";
import { loadAyasOwnerRecommendationsView, type AyasOwnerRecommendationsView } from "@/lib/brain/autonomy/AyasOwnerRecommendationsView";
import { loadAyasMicroBatchDevelopmentView, type AyasMicroBatchDevelopmentView } from "@/lib/brain/autonomy/AyasMicroBatchDevelopmentView";
import { reconcileAyasStaleProposals } from "@/lib/brain/autonomy/AyasProposalStaleness";
import {
  AyasOwnerAdmissionError,
  admitAyasOwnerApproval,
  isAyasApprovalDecisionOwnerAdmitted,
  isAyasReservedDecisionReason,
  type AyasOwnerAdmission,
  type AyasOwnerAdmissionAction,
  type AyasOwnerAdmissionSubject,
} from "@/lib/brain/autonomy/AyasOwnerApprovalAdmission";
import { buildSelfHealDecision, type BrainSelfHealDecisionKind } from "@/lib/brain/selfheal/BrainSelfHealDecision";
import { classifyPatchSet } from "@/lib/brain/selfheal/BrainPatchSafety";
import {
  buildAyasReportSpokenAnswer,
  detectAyasReportIntent,
} from "@/lib/brain/selfheal/BrainReportCenter";
import { AYAS_SESSION_COOKIE, resolveAccessGate, verifySession } from "@/lib/auth/accessGate";
import { type AtolyeBrainsView, loadAtolyeBrainsView } from "@/lib/v3/council/BrainsReport";
import { AyasCodeChangeError, createAyasCodeChangeStore, decideAyasCodeChangeApply } from "@/lib/brain/autonomy/AyasCodeChangeStore";
import { createAyasGraceStore, isAyasGraceSubject, loadAyasGraceView, type AyasGraceSubject, type AyasGraceView } from "@/lib/brain/autonomy/AyasGraceAutoApproval";
import { codeBuildOf } from "@/lib/v3/council/DevQueue";
import { decideProposal, listProposals, recordCodeApply, rejectBuild, requestDevelopment } from "@/lib/v3/council/SelfImprovement";
import { resolveV3Paths } from "@/lib/v3/V3Paths";
import { liftLoginLock, loadSecurityWatchView, type SecurityWatchView } from "@/lib/brain/security/SecurityWatchStore";
import {
  ayasReplyMessage,
  type AyasReplyOutcome,
  type BrainChatMessage,
} from "@/components/brain/brainCore";

export async function refreshBrainConsole(): Promise<BrainConsoleSnapshot> {
  return loadBrainConsoleSnapshot();
}

export interface AskAyasInput {
  readonly text: string;
  readonly history: readonly { readonly role: BrainChatMessage["role"]; readonly text: string }[];
  readonly seq: number;
}

export async function askAyas(input: AskAyasInput): Promise<AyasReplyOutcome> {
  // "AYAS, rapor ver" / "onay bekleyen ne" (§11) — answered deterministically
  // from the Report Center snapshot BEFORE any model call. Runs nothing.
  const reportIntent = detectAyasReportIntent(input.text ?? "");
  if (reportIntent) {
    const rc = loadBrainSelfHealSnapshot().reportCenter;
    return {
      message: ayasReplyMessage(buildAyasReportSpokenAnswer(rc, reportIntent), input.seq),
      source: "fallback",
    };
  }

  // AYAS CONTINUOUS EXTERNAL INTELLIGENCE sprint — "Son internette ne
  // araştırdın?" / "Sonraki araştırma ne zaman?" / "CapCut tarafında yeni ne
  // buldun?" — same deterministic, pre-model-call posture as the report
  // intent above: answered directly from the real durable goal/research and
  // scheduler state, never invented, never a model call.
  const researchStatusIntent = detectAyasResearchStatusIntent(input.text ?? "");
  if (researchStatusIntent) {
    const [goalDevelopment, researchEngineStatus] = [loadAyasGoalDevelopmentView(), loadAyasResearchEngineStatusView()];
    return {
      message: ayasReplyMessage(buildAyasResearchStatusSpokenAnswer(goalDevelopment, researchEngineStatus, researchStatusIntent), input.seq),
      source: "fallback",
    };
  }

  // "Bursa'da hava nasıl?" / "Gazze hakkındaki son haberler" — the streaming
  // route's live answer, with the route's precedence (development status and
  // repair symptoms first): fixed public sources, no model call.
  const preReasoningIntent = await resolveAyasPreReasoningIntentWithOrders(input.text ?? "", input.history ?? []);
  if (preReasoningIntent.kind === "video") {
    return {
      message: ayasReplyMessage(await answerAyasVideoIntent(preReasoningIntent.video).catch((e: Error) => `Video siparişi yazılamadı: ${e.message.slice(0, 160)}`), input.seq),
      source: "fallback",
    };
  }
  if (preReasoningIntent.kind === "live-info") {
    return {
      message: ayasReplyMessage(await answerAyasLiveInfo(preReasoningIntent.liveInfo, { history: input.history ?? [] }), input.seq),
      source: "fallback",
    };
  }

  const [snapshot, studio] = await Promise.all([
    loadBrainConsoleSnapshot(),
    // Read-only: the active runtime authority path + real project inventory,
    // so AYAS answers "kaç proje var" / "runtime authority neresi" from fact.
    loadAyasStudioContext(),
  ]);
  // Streaming transport is optional for the UI, but Phase 2 context/memory
  // semantics are not. The Server Action fallback therefore consumes the
  // SAME governed stream pipeline to its terminal event instead of retaining
  // a second, older chat implementation with divergent memory behavior.
  const productBrain = await loadAyasProductBrainContext(snapshot);
  let terminal: Extract<AyasChatStreamEvent, { type: "done" }> | undefined;
  for await (const event of streamAyasChat({
    text: input.text,
    snapshot,
    studio,
    productBrainLines: productBrain.lines,
    history: input.history ?? [],
    seq: input.seq,
  })) {
    if (event.type === "done") terminal = event;
  }
  const text = terminal?.text ?? "AYAS şu an yanıt veremiyor; metin sohbeti çalışıyor.";
  return {
    message: ayasReplyMessage(text, input.seq),
    source: terminal?.source ?? "fallback",
    ...(terminal ? (terminal.reason !== undefined ? { reason: terminal.reason } : {}) : { reason: "no-terminal-event" }),
  };
}

/* --------------------------------------------- AYAS Report Center (§7–§15) --- */

async function requireBrainSession(): Promise<void> {
  const gate = resolveAccessGate(process.env);
  if (gate.mode === "disabled-dev") return;
  if (gate.mode !== "enforced") {
    throw new Error("brain_report_decision_unavailable");
  }
  const token = (await cookies()).get(AYAS_SESSION_COOKIE)?.value;
  if (!await verifySession(token, gate.key as string)) {
    throw new Error("authentication_required");
  }
}

/**
 * Owner provenance for an approval-capable action (owner decision 3, 2026-10-08).
 * Runs after `requireBrainSession` on the same cookie and fails closed: no
 * enforced access gate (local dev included) or no verified session means no
 * decision. The admission is derived on the server from the verified cookie
 * and server-side proposal/batch state; nothing the client sends names the owner.
 */
async function requireOwnerApprovalAdmission(action: AyasOwnerAdmissionAction, subject: AyasOwnerAdmissionSubject): Promise<AyasOwnerAdmission> {
  const token = (await cookies()).get(AYAS_SESSION_COOKIE)?.value;
  return admitAyasOwnerApproval({ gate: resolveAccessGate(process.env), token, action, subject });
}

/** Owner-requested, read-only external research from up to three registered official feeds. */
export async function scheduleAyasGoalResearchAction(input: {
  readonly goalId: string;
  readonly sourceIds: readonly string[];
  readonly scheduledFor: string;
  readonly catchUpPolicy: AyasGoalResearchCatchUpPolicy;
  readonly maxLatenessMs?: number;
}): Promise<{ readonly jobId: string; readonly status: string }> {
  await requireBrainSession();
  const job = await scheduleAyasGoalResearch(input, { gateRoot: resolveAyasResearchGateRoot() });
  return { jobId: job.jobId, status: job.status };
}

export async function createAndScheduleAyasGoalResearchAction(input: {
  readonly userIntent: string;
  readonly sourceIds: readonly string[];
  readonly scheduledFor: string;
  readonly catchUpPolicy: AyasGoalResearchCatchUpPolicy;
  readonly maxLatenessMs?: number;
}): Promise<{ readonly goalId: string; readonly jobId: string; readonly status: string }> {
  await requireBrainSession();
  const { goal, job } = await createAndScheduleAyasGoalResearch(input, { gateRoot: resolveAyasResearchGateRoot() });
  return { goalId: goal.goalId, jobId: job.jobId, status: job.status };
}

export async function controlAyasGoalResearchAction(jobId: string, action: "CONFIRM" | "CANCEL" | "SKIP"): Promise<{ readonly jobId: string; readonly status: string }> {
  await requireBrainSession();
  const job = await controlAyasGoalResearchJob(jobId, action, { gateRoot: resolveAyasResearchGateRoot() });
  return { jobId: job.jobId, status: job.status };
}

export interface AyasUpdateRadarDecisionResult {
  readonly ok: boolean;
  /** Present only when `ok` is false: a short, non-secret code (see AyasUpdateApprovalStore / owner admission / safe mode). */
  readonly code?: string;
  readonly status: AyasResearchEngineStatusView;
}

/**
 * Owner approval on one update radar item (2026-10-15, option A). Records consent only: nothing is installed,
 * committed or published by this action. The radar is rebuilt on the server and the client's item hash must match it.
 * Returns a result object, like `executeAyasApprovedProposal`, so the real refusal code survives the action boundary.
 */
export async function decideAyasUpdateRadarAction(input: { sourceId: string; itemHash: string; decision: AyasUpdateApprovalDecision }): Promise<AyasUpdateRadarDecisionResult> {
  await requireBrainSession();
  try {
    const radar = loadAyasResearchEngineStatusView().updateRadar;
    if (!radar) return { ok: false, code: "UPDATE_APPROVAL_RADAR_UNAVAILABLE", status: loadAyasResearchEngineStatusView() };
    await decideAyasUpdateApproval(input, {
      radar, store: createAyasUpdateApprovalStore(),
      admit: (subject) => requireOwnerApprovalAdmission("decideAyasUpdateRadar", subject),
    });
    return { ok: true, status: loadAyasResearchEngineStatusView() };
  } catch (error) {
    const code = error instanceof AyasUpdateApprovalError || error instanceof AyasOwnerAdmissionError || error instanceof AyasSafeModeBlockedError ? error.code : "UPDATE_APPROVAL_FAILED";
    return { ok: false, code, status: loadAyasResearchEngineStatusView() };
  }
}

/**
 * The owner's "Uygula" on one passed update trial (owner decisions 2026-10-15; CLAUDE.md standing exception for this
 * click). Records the decision only, bound to the exact trialId + trialHash; the observer's executor carries out the
 * commit, push and live publish through the guarded dependency-update lane.
 */
export async function applyAyasUpdateTrialAction(input: { trialId: string; trialHash: string }): Promise<AyasUpdateRadarDecisionResult> {
  await requireBrainSession();
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: process.cwd(), encoding: "utf8", windowsHide: true }).trim();
    await decideAyasUpdateApply(input, {
      approvals: createAyasUpdateApprovalStore(), trials: createAyasUpdateTrialStore(), head,
      admit: (subject) => requireOwnerApprovalAdmission("applyAyasUpdate", subject),
    });
    return { ok: true, status: loadAyasResearchEngineStatusView() };
  } catch (error) {
    const code = error instanceof AyasUpdateApprovalError || error instanceof AyasOwnerAdmissionError || error instanceof AyasSafeModeBlockedError ? error.code : "UPDATE_APPLY_FAILED";
    return { ok: false, code, status: loadAyasResearchEngineStatusView() };
  }
}

const modelOperationCode = (error: unknown, fallback: string): string =>
  error instanceof AyasModelOperationError || error instanceof AyasOwnerAdmissionError || error instanceof AyasSafeModeBlockedError ? error.code : fallback;

/**
 * "İndir ve ölç" on one watched model, or its withdrawal (owner decisions 2026-10-15 item 4, design approved
 * 2026-10-16). Records the sealed decision only, bound to the registry digest on the owner's card; the observer's
 * executor downloads the model and measures it with the frozen benchmark. Configuration is not changed.
 */
export async function decideAyasModelTrialAction(input: { tag: string; registryDigest: string; decision: "APPROVE" | "WITHDRAW" }): Promise<AyasUpdateRadarDecisionResult> {
  await requireBrainSession();
  try {
    await decideAyasModelTrial(input, {
      store: createAyasModelOperationStore(), watch: createAyasModelWatchStore().read(), incumbentModel: resolveAyasChatModelProfile().model,
      admit: (subject) => requireOwnerApprovalAdmission("decideAyasModelTrial", subject),
    });
    return { ok: true, status: loadAyasResearchEngineStatusView() };
  } catch (error) {
    return { ok: false, code: modelOperationCode(error, "MODEL_OPERATION_FAILED"), status: loadAyasResearchEngineStatusView() };
  }
}

/**
 * "Bu modele geç": the one approval for switching AYAS chat to a model measured better, bound to both measurements.
 * Records the decision only; the observer's executor sets AYAS_OLLAMA_MODEL, restarts the live app, checks a few
 * frozen questions and rolls back on any failure.
 */
export async function switchAyasModelAction(input: { tag: string; switchHash: string }): Promise<AyasUpdateRadarDecisionResult> {
  await requireBrainSession();
  try {
    await decideAyasModelSwitch(input, {
      store: createAyasModelOperationStore(), watch: createAyasModelWatchStore().read(), incumbentModel: resolveAyasChatModelProfile().model,
      admit: (subject) => requireOwnerApprovalAdmission("switchAyasModel", subject),
    });
    return { ok: true, status: loadAyasResearchEngineStatusView() };
  } catch (error) {
    return { ok: false, code: modelOperationCode(error, "MODEL_OPERATION_FAILED"), status: loadAyasResearchEngineStatusView() };
  }
}

/** Re-read the self-heal / AYAS Report Center snapshot (read-only). */
export async function refreshBrainSelfHeal(): Promise<BrainSelfHealConsoleSnapshot> {
  return loadBrainSelfHealSnapshot();
}

// Stage 7A's read-only refresh (`refreshAyasApprovalInbox`) lives in
// `./observerActions.ts` instead — it must not depend on this file, which
// carries the Package B decision authority below.
export async function decideAyasApproval(input: { proposalId: string; decision: AyasInboxDecision; reason?: string }): Promise<AyasApprovalInboxView> {
  await requireBrainSession();
  if (input.decision !== "APPROVE" && input.decision !== "REJECT" && input.decision !== "LATER") throw new Error("invalid_decision");
  // "owner-approved:" is machine-matched by the resume worker; a typed reason
  // must never be able to pose as a server-written provenance marker.
  if (isAyasReservedDecisionReason(input.reason)) throw new Error("reserved_decision_reason");
  // Queued behind any running owner publication, which writes the same ledger.
  return withAyasOwnerPublicationExclusive(async () => {
    const store = createAyasApprovalInboxStore({ requireOwnerAdmission: true });
    // M16: reconcile staleness before honoring any decision — a PENDING or
    // APPROVED proposal whose baseHead no longer matches HEAD is durably
    // marked STALE here rather than being approved (or re-approved) into a
    // dead end. Read-only w.r.t. execution: never reserves, executes, or
    // opens a gate.
    const currentHead = execFileSync("git", ["rev-parse", "HEAD"], { cwd: process.cwd(), encoding: "utf8", windowsHide: true }).trim();
    reconcileAyasStaleProposals(store, currentHead, new Date().toISOString());
    const proposal = store.load().proposals.find((entry) => entry.proposalId === input.proposalId);
    if (!proposal) throw new Error("proposal_not_found");
    if (proposal.status === "STALE") throw new Error("proposal_stale");
    if (input.decision === "APPROVE" && proposal.safetyClassification !== "SAFE") throw new Error("forbidden_area_needs_human");
    const admission = await requireOwnerApprovalAdmission("decideAyasApproval", { kind: "proposal", proposalId: proposal.proposalId, proposalHash: proposal.proposalHash, decision: input.decision });
    store.decide(input.proposalId, input.decision, new Date().toISOString(), input.reason, admission);
    return loadAyasOwnerPreviewInboxView();
  });
}

export interface AyasExecuteProposalResult {
  readonly ok: boolean;
  /** Present only when `ok` is false — always one of this module's own short, non-secret codes (never a raw internal error message). */
  readonly code?: string;
  readonly inbox: AyasApprovalInboxView;
}

/**
 * The one real Package C execution entrypoint (M15). Accepts only a
 * proposalId — never a callback, filesystem path, gateRoot, or mutation
 * content from the client. This action is a thin, session-gated wrapper:
 * all the real logic (proposal lookup, re-derivation of hash/baseHead/
 * exactFiles, mutation resolution, and delegation to
 * `AyasAutonomyDaemon.executeApproved()`) lives in the fully testable
 * `AyasProposalExecutionService`, so it can be exercised against isolated
 * fixtures instead of real production state. This is a separate, explicit
 * action from `decideAyasApproval` above: approving a proposal never calls
 * this.
 *
 * Returns a result object rather than throwing across the Server Action
 * boundary: Next.js redacts a thrown error's message in production, so a
 * client-side `catch` would only ever see a generic, useless string — the
 * caller could never distinguish "proposal already executed" from "machine
 * health blocked" from an actual bug. Returning `{ ok: false, code }`
 * carries the real (already safe, non-secret) reason through intact.
 */
export async function executeAyasApprovedProposal(input: { proposalId: string; ownerPreview?: import("@/lib/brain/autonomy/AyasOwnerExactPreviewContract").AyasOwnerExactPreviewBinding }): Promise<AyasExecuteProposalResult> {
  await requireBrainSession();
  try {
    // Fail closed twice: this click needs a verified owner session, and the
    // APPROVE it executes must itself carry one for this exact proposal.
    const inboxState = createAyasApprovalInboxStore().load();
    const proposal = inboxState.proposals.find((entry) => entry.proposalId === input.proposalId);
    if (!proposal) throw new Error("proposal_not_found");
    const executionOwnerAdmission = await requireOwnerApprovalAdmission("executeAyasApprovedProposal", { kind: "proposal", proposalId: proposal.proposalId, proposalHash: proposal.proposalHash, decision: "EXECUTE" });
    const approval = [...inboxState.decisions].reverse().find((decision) => decision.proposalId === proposal.proposalId && decision.decision === "APPROVE");
    if (!isAyasApprovalDecisionOwnerAdmitted(approval, proposal)) throw new Error("OWNER_ADMISSION_REQUIRED");
    // Queued behind any running owner publication; the service re-reads every input inside.
    await withAyasOwnerPublicationExclusive(() => executeAyasApprovedProposalWith(input.proposalId, { ...defaultAyasProposalExecutionDeps(), executionOwnerAdmission, ownerPreview: input.ownerPreview }));
    return { ok: true, inbox: loadAyasOwnerPreviewInboxView() };
  } catch (error) {
    const code = error instanceof AyasProposalExecutionError ? error.code : error instanceof Error ? error.message : "EXECUTION_FAILED";
    return { ok: false, code, inbox: loadAyasOwnerPreviewInboxView() };
  }
}

export interface AyasBatchOnaylaVeUygulaResult {
  readonly ok: boolean;
  /** Present only when `ok` is false — one of `AyasMicroBatchApprovalService`'s own short, non-secret codes. */
  readonly code?: string;
  /** Present only when `ok` is true — the pushed commit's SHA. */
  readonly commitSha?: string;
  readonly microBatch: AyasMicroBatchDevelopmentView;
}

/**
 * "BATCH ONAYLA VE UYGULA" — the M18.1 single human authorization. Unlike
 * every other decision/execution action in this file, this ONE click
 * authorizes the exact reviewed batch to be decided, executed through
 * Package C, Graphify-verified per item and once more for the whole batch,
 * exact-staged, committed as ONE commit, and pushed — with no second
 * "YÜRÜT" and no second Git-publication approval. The real orchestration
 * (and every one of its fail-closed guards) lives in the fully testable
 * `AyasMicroBatchApprovalService`; this action is a thin, session-gated
 * wrapper that accepts only a `batchId` and the exact `batchHash` the human
 * reviewed — never a callback, filesystem path, gateRoot, or mutation
 * content from the client.
 */
export async function batchOnaylaVeUygula(input: { batchId: string; batchHash: string }): Promise<AyasBatchOnaylaVeUygulaResult> {
  await requireBrainSession();
  try {
    const ownerAdmission = await requireOwnerApprovalAdmission("batchOnaylaVeUygula", { kind: "micro-batch", batchId: input.batchId, batchHash: input.batchHash, decision: "APPROVE" });
    const executionOwnerAdmission = await requireOwnerApprovalAdmission("executeAyasApprovedMicroBatch", { kind: "micro-batch", batchId: input.batchId, batchHash: input.batchHash, decision: "EXECUTE" });
    // `approveAndExecuteAyasMicroBatch` with a strict-admission batch store, run in the worker so the server stays responsive.
    const result = await runAyasOwnerPublicationInWorker({ lane: "micro-batch", batchId: input.batchId, batchHash: input.batchHash, ownerAdmission, executionOwnerAdmission });
    return result.ok
      ? { ok: true, commitSha: result.commitSha, microBatch: loadAyasMicroBatchDevelopmentView() }
      : { ok: false, code: result.code, microBatch: loadAyasMicroBatchDevelopmentView() };
  } catch (error) {
    const code = error instanceof AyasMicroBatchApprovalError ? error.code : error instanceof Error ? error.message : "APPROVAL_FAILED";
    return { ok: false, code, microBatch: loadAyasMicroBatchDevelopmentView() };
  }
}

export interface AyasProposalOnaylaVeUygulaResult {
  readonly ok: boolean;
  /** Present only when `ok` is false — one of `AyasProposalApprovalService`'s own short, non-secret codes. */
  readonly code?: string;
  /** Present only when `ok` is true — the pushed commit's SHA. */
  readonly commitSha?: string;
  readonly inbox: AyasApprovalInboxView;
}

/**
 * "ONAYLA VE UYGULA" (M20.7) — the individual-proposal single human
 * authorization, mirroring `batchOnaylaVeUygula` above for the batch lane.
 * This ONE click authorizes the exact reviewed proposal to be decided,
 * executed through Package C, Graphify-verified, exact-staged, committed as
 * ONE commit, and pushed — with no second "YÜRÜT" and no second
 * Git-publication approval. The real orchestration lives in the fully
 * testable `AyasProposalApprovalService`; this action is a thin,
 * session-gated wrapper that accepts only a `proposalId` and the exact
 * `proposalHash` the human reviewed — never a callback, filesystem path,
 * gateRoot, or mutation content from the client. `decideAyasApproval` /
 * `executeAyasApprovedProposal` above remain unchanged for every other
 * proposal (REVIEW_REQUIRED, or a non-patch-artifact mutationKind).
 */
export async function proposalOnaylaVeUygula(input: { proposalId: string; proposalHash: string }): Promise<AyasProposalOnaylaVeUygulaResult> {
  await requireBrainSession();
  try {
    const ownerAdmission = await requireOwnerApprovalAdmission("proposalOnaylaVeUygula", { kind: "proposal", proposalId: input.proposalId, proposalHash: input.proposalHash, decision: "APPROVE" });
    const executionOwnerAdmission = await requireOwnerApprovalAdmission("executeAyasApprovedProposal", { kind: "proposal", proposalId: input.proposalId, proposalHash: input.proposalHash, decision: "EXECUTE" });
    // `approveAndExecuteAyasProposal` with a strict-admission inbox, run in the worker so the server stays responsive.
    const result = await runAyasOwnerPublicationInWorker({ lane: "proposal", proposalId: input.proposalId, proposalHash: input.proposalHash, ownerAdmission, executionOwnerAdmission });
    return result.ok
      ? { ok: true, commitSha: result.commitSha, inbox: loadAyasOwnerPreviewInboxView() }
      : { ok: false, code: result.code, inbox: loadAyasOwnerPreviewInboxView() };
  } catch (error) {
    const code = error instanceof AyasProposalApprovalError ? error.code : error instanceof Error ? error.message : "APPROVAL_FAILED";
    return { ok: false, code, inbox: loadAyasOwnerPreviewInboxView() };
  }
}

export interface AyasOwnerApprovalDecisionResult {
  readonly ok: boolean;
  /** Present only when `ok` is false — one of `AyasAutonomousExecutionGate`'s own short, non-secret reasons (e.g. `AUTONOMOUS_EXECUTION_DISABLED`, `BASE_HEAD_CHANGED`, `NOT_EXECUTABLE_CLASSIFICATION`), or `AyasProposalApprovalService`'s own code when execution itself failed. */
  readonly code?: string;
  /** Present only when `ok` is true — the pushed commit's SHA. */
  readonly commitSha?: string;
  readonly recommendations: AyasOwnerRecommendationsView;
}

/**
 * Owner-approval model — the ONE action an owner's APPROVE/REJECT click
 * calls. Accepts only the exact binding the owner was shown (never a raw
 * proposalId alone) so every field the owner saw — baseHead, scope, patch-
 * artifact identity, risk classification — gets re-validated fresh
 * (`AyasApprovalBinding.reevaluateAyasApprovalBinding`, inside the gate)
 * before anything else happens. REJECT durably records the decision with no
 * mutation. APPROVE is ALWAYS durably recorded (`AyasInboxProposalStatus =
 * "APPROVED"`) once valid — that's what makes it survive a hard reload or a
 * server restart, unlike a client-only "already approved" flag ever could.
 * If `AYAS_AUTONOMOUS_EXECUTION_ENABLED` is also set, this delegates to the
 * exact same canonical execution primitive `proposalOnaylaVeUygula` uses
 * (`AyasProposalApprovalService.approveAndExecuteAyasProposal`) — no
 * parallel mutation engine. If it is not set, nothing executes yet;
 * a fresh explicit manual owner action is required for any later resume. The live env var is read for real here (no
 * override), so this can never execute anything unless that flag is
 * explicitly set in the real deployment environment.
 */
export async function ayasOwnerApprovalDecision(input: { binding: AyasApprovalBindingSnapshot; decision: AyasOwnerDecision }): Promise<AyasOwnerApprovalDecisionResult> {
  await requireBrainSession();
  try {
    if (input.decision !== "APPROVE" && input.decision !== "REJECT") throw new Error("invalid_decision");
    const ownerAdmission = await requireOwnerApprovalAdmission("ayasOwnerApprovalDecision", { kind: "proposal", proposalId: input.binding?.proposalId ?? "", proposalHash: input.binding?.proposalHash ?? "", decision: input.decision });
    const executionOwnerAdmission = input.decision === "APPROVE" ? await requireOwnerApprovalAdmission("executeAyasApprovedProposal", { kind: "proposal", proposalId: input.binding.proposalId, proposalHash: input.binding.proposalHash, decision: "EXECUTE" }) : undefined;
    // An APPROVE can publish, so it runs in the worker; a REJECT only records the decision and stays here, in the same queue.
    const outcome = executionOwnerAdmission
      ? await runAyasOwnerPublicationInWorker({ lane: "owner-approve", binding: input.binding, ownerAdmission, executionOwnerAdmission })
      : await withAyasOwnerPublicationExclusive(() => decideAyasOwnerApproval(input.binding, input.decision, {
        ...defaultAyasProposalApprovalDeps(),
        inbox: createAyasApprovalInboxStore({ requireOwnerAdmission: true }),
        ownerAdmission,
      }));
    if (outcome.executed) {
      return { ok: true, commitSha: outcome.result.commitSha, recommendations: loadAyasOwnerRecommendationsView() };
    }
    // Neither of the next two is an error — both are an owner decision that
    // was accepted and durably recorded, with no mutation performed:
    //
    // - APPROVED_PENDING_EXECUTION: the APPROVE was valid and is now durable
    //   (`AyasInboxProposalStatus = "APPROVED"`); live execution is simply off
    //   right now. The card moves out of "AYAS'ın Önerileri" and into the
    //   durable "ONAYLANDI" list on this same refreshed view — no
    //   client-side flag involved.
    // - OWNER_REJECTED: recording a rejection is never a mutation, so it
    //   always succeeds regardless of the live-execution flag. Reporting it
    //   as `ok: false` would light up the caller's error surface for what is
    //   actually the owner getting exactly what they asked for.
    //
    // In both cases the refreshed view is what communicates the new state;
    // there is nothing for the caller to report as a failure.
    if (outcome.reason === "APPROVED_PENDING_EXECUTION" || outcome.reason === "OWNER_REJECTED") {
      return { ok: true, recommendations: loadAyasOwnerRecommendationsView() };
    }
    const code = outcome.reason === "EXECUTION_FAILED" ? outcome.result.code : outcome.reason;
    return { ok: false, code, recommendations: loadAyasOwnerRecommendationsView() };
  } catch (error) {
    // Same precedence as `proposalOnaylaVeUygula` above: prefer the service's
    // own stable, short error CODE over its English prose, so the owner-facing
    // label lookup in `AyasDevelopmentCenter` can actually match it instead of
    // falling through and rendering a raw internal message.
    const code = error instanceof AyasProposalApprovalError ? error.code : error instanceof Error ? error.message : "APPROVAL_FAILED";
    return { ok: false, code, recommendations: loadAyasOwnerRecommendationsView() };
  }
}

export interface RecordSelfHealDecisionInput {
  readonly incidentId: string;
  readonly decision: BrainSelfHealDecisionKind;
  readonly note?: string;
}

/**
 * Record an operator ÇÖZÜMÜ ONAYLA / REDDET / DAHA SONRA decision (§10 / §11).
 *
 * This writes a small decision record only. It NEVER runs git, stages a patch,
 * opens the execution gate, or touches production authority. The staged apply
 * still happens through the Node operator CLI (`npm run selfheal -- apply <id>`),
 * which reads this record and requires it to be an APPROVE.
 */
export async function recordSelfHealDecision(
  input: RecordSelfHealDecisionInput,
): Promise<BrainSelfHealConsoleSnapshot> {
  await requireBrainSession();

  const decision = input.decision;
  if (decision !== "APPROVE" && decision !== "REJECT" && decision !== "LATER") {
    throw new Error("invalid_decision");
  }

  const store = createBrainSelfHealStore();
  const incident = store.loadIncident(input.incidentId);
  if (!incident) throw new Error("incident_not_found");

  if (incident.status !== "VERIFIED" && incident.status !== "AWAITING_APPROVAL") {
    throw new Error(`incident_not_decidable:${incident.status}`);
  }
  if (incident.needsHumanReason) {
    throw new Error("incident_needs_human");
  }
  // A FORBIDDEN-area fix can never be approved through this button — a human
  // handles it directly.
  const forbidden =
    incident.patch?.safetyLevel === "FORBIDDEN_AUTONOMOUS" ||
    classifyPatchSet(incident.patch?.changedFiles ?? incident.hypotheses[0]?.suspectFiles ?? []).forbidden.length > 0;
  if (decision === "APPROVE" && forbidden) {
    throw new Error("forbidden_area_needs_human");
  }
  if (decision === "APPROVE" && !incident.patch) {
    throw new Error("no_patch_to_approve");
  }

  store.recordSelfHealDecision(
    buildSelfHealDecision({
      incidentId: incident.id,
      decision,
      note: input.note,
      now: new Date().toISOString(),
      incidentStatusAtDecision: incident.status,
    }),
  );

  return loadBrainSelfHealSnapshot();
}

/**
 * Whether the local model backend is *configured* (a cheap env check — no
 * network call). Lets the UI drop the "not connected" note when AYAS is
 * expected to answer via the model. A configured-but-unreachable model still
 * falls back gracefully per `askAyas`.
 */
export async function ayasModelConfigured(): Promise<boolean> {
  return Boolean(process.env.OLLAMA_HOST || process.env.OLLAMA_MODEL || process.env[AYAS_MODEL_ENV]);
}

/**
 * The model AYAS chat will use + whether `AYAS_OLLAMA_MODEL` overrode the
 * pipeline default (spec §3 — surfaced in the activation report, not the UI).
 */
export async function ayasChatModel(): Promise<{ model: string; overridden: boolean }> {
  const profile = resolveAyasChatModelProfile();
  return { model: profile.model, overridden: profile.overridden };
}

export interface AtolyeProposalDecisionResult {
  readonly ok: boolean;
  /** Present only when `ok` is false: a short, non-secret code. */
  readonly code?: string;
  readonly view: AtolyeBrainsView;
}

/**
 * The owner's decision on one of Atölye V3's code proposals in the Gelişim Merkezi (owner approval, 2 Nov 2026: "code
 * changes come only as proposals and are applied with your approval"). Records the decision only: nothing is built,
 * committed or published — an approved proposal waits for a development session. Behind the verified brain session.
 */
export async function decideAtolyeProposal(input: { id: string; decision: "onaylandi" | "reddedildi" }): Promise<AtolyeProposalDecisionResult> {
  const workRoot = resolveV3Paths().workRoot;
  try {
    await requireBrainSession();
    if (input.decision !== "onaylandi" && input.decision !== "reddedildi") throw new Error("V3_PROPOSAL_BAD_DECISION");
    await decideProposal(workRoot, String(input.id ?? ""), input.decision);
    return { ok: true, view: await loadAtolyeBrainsView(workRoot) };
  } catch (error) {
    const code = /^(V3_[A-Z_]+|authentication_required|brain_report_decision_unavailable)/.exec((error as Error).message)?.[1] ?? "V3_PROPOSAL_DECISION_FAILED";
    return { ok: false, code, view: await loadAtolyeBrainsView(workRoot) };
  }
}

const v3Code = (error: unknown, fallback: string): string =>
  error instanceof AyasCodeChangeError || error instanceof AyasOwnerAdmissionError || error instanceof AyasSafeModeBlockedError
    ? error.code
    : /^(V3_[A-Z_]+|authentication_required|brain_report_decision_unavailable)/.exec((error as Error)?.message ?? "")?.[1] ?? fallback;

/**
 * "ONAYLA VE UYGULA" on one developer build (owner decision 2026-11-09; CLAUDE.md standing exception for this click):
 * the one approval for that build's commit, push and live publish. Records the sealed decision only, bound to the
 * build's exact identity (job, branch, commit, base, every file's bytes); the observer's update executor carries it
 * out through the guarded code-change lane.
 */
export async function applyAyasCodeChangeAction(input: { id: string; buildHash: string }): Promise<AtolyeProposalDecisionResult> {
  const workRoot = resolveV3Paths().workRoot;
  try {
    await requireBrainSession();
    const id = String(input?.id ?? "");
    await decideAyasCodeChangeApply({ jobId: id, buildHash: String(input?.buildHash ?? "") }, {
      store: createAyasCodeChangeStore(),
      build: async () => {
        const job = (await listProposals(workRoot)).find((x) => x.proposal.id === id)?.proposal;
        return job ? codeBuildOf(job) : undefined;
      },
      admit: (subject) => requireOwnerApprovalAdmission("applyAyasCodeChange", subject),
    });
    await recordCodeApply(workRoot, id, { status: "QUEUED", reasons: [] }).catch(() => undefined);
    return { ok: true, view: await loadAtolyeBrainsView(workRoot) };
  } catch (error) {
    return { ok: false, code: v3Code(error, "CODE_APPLY_FAILED"), view: await loadAtolyeBrainsView(workRoot) };
  }
}

/**
 * The grace auto-approval ledger for Gelişim Merkezi's cards (owner instruction 2026-11-19): which item AYAS counts down,
 * which it never approves by itself, which it approved after the wait. Read-only, behind the verified brain session.
 */
export async function loadAyasGraceViewAction(): Promise<AyasGraceView> {
  await requireBrainSession();
  return loadAyasGraceView();
}

/**
 * "Otomatik onayı durdur" on one exact item (kind + id + hash): AYAS then never approves it by itself and it waits for
 * the owner like before. A hold only withholds authority, so the verified brain session is enough; it approves nothing.
 */
export async function holdAyasGraceAutoApprovalAction(input: AyasGraceSubject): Promise<{ readonly ok: boolean; readonly code?: string; readonly view: AyasGraceView }> {
  try {
    await requireBrainSession();
    const subject = { kind: input?.kind, id: String(input?.id ?? ""), hash: String(input?.hash ?? "") };
    if (!isAyasGraceSubject(subject)) return { ok: false, code: "AYAS_GRACE_INVALID_SUBJECT", view: loadAyasGraceView() };
    createAyasGraceStore().hold(subject, new Date().toISOString());
    return { ok: true, view: loadAyasGraceView() };
  } catch (error) {
    const code = /^(authentication_required|brain_report_decision_unavailable)$/.test((error as Error)?.message ?? "") ? (error as Error).message : "AYAS_GRACE_HOLD_FAILED";
    return { ok: false, code, view: loadAyasGraceView() };
  }
}

/** REDDET on a ready build: the job closes, nothing is applied (its branch stays). Behind the verified brain session. */
export async function rejectAyasCodeChangeAction(input: { id: string }): Promise<AtolyeProposalDecisionResult> {
  const workRoot = resolveV3Paths().workRoot;
  try {
    await requireBrainSession();
    await rejectBuild(workRoot, String(input?.id ?? ""));
    return { ok: true, view: await loadAtolyeBrainsView(workRoot) };
  } catch (error) {
    return { ok: false, code: v3Code(error, "V3_BUILD_REJECT_FAILED"), view: await loadAtolyeBrainsView(workRoot) };
  }
}

/**
 * The owner's own development request to AYAS (owner decision 2026-11-09): straight into the development queue as an
 * approved main-AYAS job. The developer builds it in its hours; the finished change still waits for "ONAYLA VE UYGULA".
 */
export async function requestAyasDevelopmentAction(input: { metin: string }): Promise<AtolyeProposalDecisionResult> {
  const workRoot = resolveV3Paths().workRoot;
  try {
    await requireBrainSession();
    await requestDevelopment(workRoot, String(input?.metin ?? "").slice(0, 4_000));
    return { ok: true, view: await loadAtolyeBrainsView(workRoot) };
  } catch (error) {
    return { ok: false, code: v3Code(error, "V3_REQUEST_FAILED"), view: await loadAtolyeBrainsView(workRoot) };
  }
}

/**
 * The security brain's panel (owner 2026-11-26): its latest report, newest cases and the login lock. Read-only.
 */
export async function readSecurityWatchAction(): Promise<SecurityWatchView> {
  await requireBrainSession();
  return loadSecurityWatchView(Date.now());
}

/**
 * The owner lifts the brute-force login lock (owner 2026-11-26: "kilit geri alınabilir olsun"). Only an already
 * signed-in owner can reach this, since the lock never ends existing sessions.
 */
export async function liftSecurityLoginLockAction(): Promise<{ readonly lifted: boolean }> {
  await requireBrainSession();
  return { lifted: liftLoginLock(Date.now()) };
}
