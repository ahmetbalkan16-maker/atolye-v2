/**
 * AYAS / Brain Core — command-center view (Sprint 186).
 *
 * Pure presentational. Renders the living orb, the AYAS status line, the
 * Stage 11 Brain Control Center (owner attention, domain tiles, recent
 * activity), the execution-gate badge, and the command-center panel (chat /
 * tasks / memory / autonomous / development / research / Atölye / system /
 * learning / safety). Interaction handlers + the voice/autonomous view are
 * optional so `renderToStaticMarkup` can render it with data alone.
 *
 * Never fabricates data: a panel or card with no backing state renders an
 * honest "Not connected" / empty state.
 */

import { AyasHomepage } from "../homepage/AyasHomepage";
import {
  BRAIN_PANELS,
  describeBrainCoreState,
  deriveAyasPresence,
  findBrainPanel,
  mapTaskStatusToDisplay,
  type AyasConnectivity,
  type AyasPresenceRow,
  type AyasReplyFallbackKind,
  type BrainChatMessage,
  type BrainCoreState,
  type BrainPanelId,
} from "./brainCore";
import {
  describeAyasVoiceState,
  type AyasMicPermissionState,
  type AyasVoiceCapability,
  type AyasVoiceReadiness,
  type AyasVoiceState,
} from "./ayasVoice";
import { BrainSelfHealingPanel, type BrainReportPanelHandlers } from "./BrainSelfHealingPanel";
import { AyasDevelopmentCenter } from "./AyasDevelopmentCenter";
import { AtolyeBrainsPanel } from "./AtolyeBrainsPanel";
import { NicheReportPanel } from "./NicheReportPanel";
import type { AtolyeBrainsView } from "@/lib/v3/council/BrainsReport";
import type { BrainConsoleSnapshot } from "@/lib/brain/ui/BrainConsoleSnapshot";
import type { AyasAutonomousView } from "@/lib/brain/autonomy/AyasAutonomousView";
import type { AyasApprovalInboxView } from "@/lib/brain/autonomy/AyasApprovalInboxView";
import type { AyasMicroBatchDevelopmentView } from "@/lib/brain/autonomy/AyasMicroBatchDevelopmentView";
import type { AyasOwnerPendingExecutionEntry, AyasOwnerRecommendation } from "@/lib/brain/autonomy/AyasOwnerRecommendationsView";
import type { AyasApprovalBindingSnapshot } from "@/lib/brain/autonomy/AyasApprovalBinding";
import type { AyasGoalDevelopmentView } from "@/lib/brain/autonomy/AyasGoalDevelopmentView";
import type { AyasResearchEngineStatusView } from "@/lib/brain/autonomy/AyasResearchEngineStatusView";
import { AyasGoalResearchPanel, AyasUpdateRadarPointer } from "./AyasGoalResearchPanel";
import { SecurityWatchPanel } from "./SecurityWatchPanel";
import {
  AyasAtolyePanel,
  AyasDomainTiles,
  AyasExperimentsSection,
  AyasHealthSection,
  AyasMemoryStatsSection,
  AyasOwnerAttention,
  AyasRepositorySection,
  AyasSystemPanel,
  type AyasControlCenterInputs,
  type AyasControlCenterSources,
} from "./AyasControlCenter";
import type { BrainSelfHealSnapshot } from "@/lib/brain/selfheal/BrainSelfHealSnapshot";
import type { BrainReportCenterView } from "@/lib/brain/selfheal/BrainReportCenter";

export interface BrainConsoleVoiceView {
  readonly state: AyasVoiceState;
  readonly capability: AyasVoiceCapability;
  /** Voice INPUT (wake word) mode is on. */
  readonly listening: boolean;
  /** `"single-shot"` on iOS/WebKit — the mic tap captures one utterance. */
  readonly recognitionMode?: "continuous" | "single-shot" | "wake-engine";
  /** Voice OUTPUT (auto-speech) is muted. */
  readonly muted: boolean;
  readonly disclosureAccepted: boolean;
  readonly errorMessage?: string | null;
  readonly pendingSpeech?: string | null;
  readonly voiceName?: string | null;
  readonly voiceTier?: string | null;
  /** `true` while the on-device wake pipeline is re-acquiring the mic / context. */
  readonly recovering?: boolean;
  /** `true` from the mic tap until the wake pipeline is armed — "AYAS" cannot be heard yet. */
  readonly starting?: boolean;
  /** `true` when a working wake session was interrupted and is recovering (tap resumes). */
  readonly paused?: boolean;
  /**
   * `true` between an "AYAS" wake and the idle timeout — follow-up commands skip
   * the wake word (Conversation Session Mode).
   */
  readonly conversationActive?: boolean;
  /** Why the last conversation session closed — shown as a small diagnostic note. */
  readonly conversationClosedReason?: string | null;
  /**
   * Mobile Voice Regression sprint — `true` until the voice platform has
   * attached at least once. Never treated as "unsupported" while this holds.
   */
  readonly initializing?: boolean;
  readonly readiness?: AyasVoiceReadiness;
  /** Best-effort; `"unknown"` on Safari/WebKit, which cannot be queried at all. */
  readonly micPermission?: AyasMicPermissionState;
  /** Mic button — enable / recapture (single-shot) / toggle off (continuous); a barge-in while AYAS is speaking. */
  readonly onToggleListening?: () => void;
  /** Barge-in — stop the reply being read aloud and listen. Audio only; shown only while AYAS is speaking. */
  readonly onInterruptSpeech?: () => void;
  /** Explicit "turn voice off" — the "dinlemeyi kapat" link. */
  readonly onStopListening?: () => void;
  readonly onToggleMute?: () => void;
  readonly onAcceptDisclosure?: () => void;
  readonly onReplayPendingSpeech?: () => void;
}

export interface BrainConsoleViewProps {
  readonly homepage?: boolean;
  readonly snapshot: BrainConsoleSnapshot;
  readonly coreState: BrainCoreState;
  readonly activePanel: BrainPanelId;
  readonly messages: readonly BrainChatMessage[];
  readonly draft?: string;
  readonly refreshing?: boolean;
  /** `true` while a chat reply is in flight. */
  readonly chatPending?: boolean;
  /**
   * The read-only tool the turn in flight is running, as the chat stream reported it (`""` = running, id not
   * given). `null`/omitted = the stream has not said a tool is running, and the view does not say so either.
   */
  readonly turnTool?: string | null;
  /** Whether the local model backend is configured (drops the "not connected" note). */
  readonly modelConfigured?: boolean;
  /** Where the last chat reply came from. */
  readonly lastReplySource?: "llm" | "fallback";
  /** Why the last reply was a fallback; omitted = unknown, shown as unreachable. */
  readonly lastReplyFallbackKind?: AyasReplyFallbackKind;
  readonly autonomous?: AyasAutonomousView;
  readonly approvalInbox?: AyasApprovalInboxView;
  /** M18 — the Lane A (MICRO_SAFE) accumulating batch, for the "Küçük Geliştirme Paketi" section. */
  readonly microBatch?: AyasMicroBatchDevelopmentView;
  /** M22.14 — read-only goals + external-research state, for the "Hedefler ve Araştırma" section. */
  readonly goalDevelopment?: AyasGoalDevelopmentView;
  /** AYAS CONTINUOUS EXTERNAL INTELLIGENCE sprint — read-only research scheduler + source registry status, for the "Araştırma Motoru" section. */
  readonly researchEngineStatus?: AyasResearchEngineStatusView;
  readonly approvalPendingId?: string | null;
  readonly onApprovalDecision?: (input: { proposalId: string; decision: "APPROVE" | "REJECT" | "LATER" }) => void;
  readonly executionPendingId?: string | null;
  readonly executionError?: { readonly proposalId: string; readonly code: string } | null;
  readonly onExecuteProposal?: (input: { proposalId: string; ownerPreview?: import("@/lib/brain/autonomy/AyasOwnerExactPreviewContract").AyasOwnerExactPreviewBinding }) => void;
  /** M18.1 — "BATCH ONAYLA VE UYGULA": one click authorizes Package C execution, Graphify verification, and Git publication together for the exact reviewed batch. */
  readonly batchOnaylaPending?: boolean;
  readonly batchOnaylaError?: { readonly batchId: string; readonly code: string } | null;
  readonly onBatchOnaylaVeUygula?: (input: { batchId: string; batchHash: string }) => void;
  /** M20.7 — "ONAYLA VE UYGULA": the individual-proposal equivalent, one click authorizes decide + Package C execution + Graphify verification + Git publication for the exact reviewed proposal. */
  readonly proposalOnaylaPendingId?: string | null;
  readonly proposalOnaylaError?: { readonly proposalId: string; readonly code: string } | null;
  readonly onProposalOnaylaVeUygula?: (input: { proposalId: string; proposalHash: string }) => void;
  /** Owner-approval model — plain-language recommendations AYAS has already internally filtered to RECOMMEND_FOR_APPROVAL + executable. */
  readonly ownerRecommendations?: readonly AyasOwnerRecommendation[];
  readonly ownerDecisionPendingId?: string | null;
  readonly ownerDecisionError?: { readonly proposalId: string; readonly code: string } | null;
  readonly onOwnerApprovalDecision?: (input: { binding: AyasApprovalBindingSnapshot; decision: "APPROVE" | "REJECT" }) => void;
  /** Durable one-click correction — proposals the owner already durably APPROVED while live execution was off, read entirely from server state (never client memory). */
  readonly ownerApprovalPendingExecution?: readonly AyasOwnerPendingExecutionEntry[];
  /** Read-only self-healing state (incidents / repairs / learning). `null` ⇒ store empty. */
  readonly selfHeal?: (BrainSelfHealSnapshot & { readonly error?: string | null }) | null;
  /** The AYAS Report Center view (§7–§15) for the panel + the home status card. */
  readonly reportCenter?: BrainReportCenterView | null;
  /** Report Center filter / expand / decision handlers (owned by `BrainCoreConsole`). */
  readonly reportHandlers?: BrainReportPanelHandlers;
  readonly voice?: BrainConsoleVoiceView;
  /** Coarse client reachability for the AYAS presence card. Default `"online"`. */
  readonly connectivity?: AyasConnectivity;
  /** `true` when served over HTTPS (mic + phone use). Default `true` (SSR-safe). */
  readonly secureContext?: boolean;
  /** A reload (iOS eviction / SW update) interrupted an active voice session. */
  readonly voiceSessionInterrupted?: boolean;
  readonly onSelectPanel?: (id: BrainPanelId) => void;
  /** Stage 11 — select a panel AND scroll the command center into view (mobile). Navigation only. */
  readonly onOpenPanel?: (id: BrainPanelId) => void;
  /** Stage 11 — the server read model: the page's streamed facts and/or a refreshed value. */
  readonly controlCenter?: AyasControlCenterSources;
  /** Atölye V3's brains in the Gelişim Merkezi tab: their council, lessons, idle loop and code proposals. */
  readonly atolyeBrains?: AtolyeBrainsView;
  readonly refreshAtolyeBrains?: () => Promise<AtolyeBrainsView>;
  readonly decideAtolyeProposal?: (input: { id: string; decision: "onaylandi" | "reddedildi" }) => Promise<{ readonly ok: boolean; readonly code?: string; readonly view: AtolyeBrainsView }>;
  /**
   * The "🧠 AYAS Raporları" home card. On mobile the command-center panel stacks
   * far below the fold, so a plain panel switch looks like nothing happened —
   * this handler selects the panel AND scrolls it into view.
   */
  readonly onDraftChange?: (value: string) => void;
  readonly onSend?: () => void;
  /** ChatGPT-style stop control — present only while a reply is actually streaming (`chatPending`). */
  readonly onStopGenerating?: () => void;
  readonly onRefresh?: () => void;
  /** CTA on the AYAS presence card — focus chat and (if available) start voice. */
  readonly onStartConversation?: () => void;
}

export function BrainConsoleView(props: BrainConsoleViewProps) {
  const { snapshot, coreState, activePanel } = props;

  if (props.homepage) {
    return <AyasHomepage {...props} inputs={controlCenterInputs(props)}>
      {activePanel === "tasks" ? <TasksPanel snapshot={snapshot} /> : <ChatPanel {...props} />}
    </AyasHomepage>;
  }

  return (
    <div className="bc-shell">
      <div className="aw-console">
        <header className="aw-page-heading">
          <div><h1 className="bc-brand__title">AYAS</h1><p>Kontrol Merkezi · {findBrainPanel(activePanel).label}</p></div>
          <span className="bc-gate" title="AYAS has no production / GPU / model-execution authority.">⛨ Yürütme kapısı: {snapshot.executionGate}</span>
        </header>
        <div className="aw-console-layout">
          <section className="bc-panel" id="bc-command-center" aria-label="AYAS command center">
            <nav className="bc-tabs" role="tablist" aria-label="AYAS panels" onKeyDown={(event) => {
              const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
              if (!keys.includes(event.key)) return;
              event.preventDefault();
              const index = BRAIN_PANELS.findIndex(panel => panel.id === activePanel);
              const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? BRAIN_PANELS.length - 1 :
                (index + (event.key === "ArrowRight" ? 1 : -1) + BRAIN_PANELS.length) % BRAIN_PANELS.length;
              props.onSelectPanel?.(BRAIN_PANELS[nextIndex].id);
              event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
            }}>
              {BRAIN_PANELS.map(panel => <button key={panel.id} type="button" role="tab"
                id={`ayas-panel-${panel.id}`} aria-controls="ayas-panel-content" tabIndex={panel.id === activePanel ? 0 : -1}
                aria-selected={panel.id === activePanel} className="bc-tab" onClick={() => props.onSelectPanel?.(panel.id)} data-testid={`bc-tab-${panel.id}`}>
                <span className="bc-tab__icon" aria-hidden="true">{panel.icon}</span>{panel.label}
                {panel.connected ? null : <span className="bc-tab__off">off</span>}
              </button>)}
            </nav>
            <div className="bc-tabpanel" role="tabpanel" id="ayas-panel-content" aria-labelledby={`ayas-panel-${activePanel}`} data-panel={activePanel}><PanelBody {...props} /></div>
          </section>
          <aside className="aw-console-status" aria-label="AYAS canlı durum">
            <AyasOwnerAttention sources={props.controlCenter} inputs={controlCenterInputs(props)} onOpenPanel={openPanelHandler(props)} />
            <section className="aw-card">
              <span className="aw-state" role="img" aria-label={`AYAS — ${stateTr(coreState)}`} data-state={coreState} data-hue={describeBrainCoreState(coreState).hue}>
                <span className={`bc-online bc-online--${coreState}`} aria-hidden="true" />{stateTr(coreState)}
              </span>
              <p className="aw-muted">{onlineLabel(coreState)} · <span className="bc-stateline__label">{stateLabel(coreState)}</span></p>
              <p className="aw-muted">{stateCharacter(coreState)}</p>
              <button type="button" className="bc-btn bc-btn--ghost" onClick={props.onRefresh} disabled={props.refreshing} data-testid="bc-refresh">{props.refreshing ? "Yenileniyor…" : "Durumu yenile"}</button>
            </section>
            <AyasPresenceCard {...props} />
            {snapshot.errors.length > 0 && <div className="bc-alert" role="alert">{snapshot.errors.map((error,index) => <div key={index}>⚠ {error}</div>)}</div>}
            <AyasDomainTiles sources={props.controlCenter} inputs={controlCenterInputs(props)} onOpenPanel={openPanelHandler(props)} />
          </aside>
        </div>
      </div>
      <footer className="bc-labs" data-testid="bc-labs">
        <span className="bc-labs__title">Operatör tanılama</span>
        <a className="bc-labs__link" href="/brain/voice-lab/wake" data-testid="bc-labs-wake">AYAS Voice Lab</a>
        <a className="bc-labs__link" href="/brain/voice-lab" data-testid="bc-labs-audio">Audio Lab</a>
        <a className="bc-labs__link" href="/brain/voice-lab/phone-llm">Yerel Model Lab</a>
        <a className="bc-labs__link" href="/brain/briefing">Brifing</a>
        <a className="bc-labs__link" href="/brain/safe-mode">Güvenli Mod</a>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------- state helpers --- */

function onlineLabel(state: BrainCoreState): string {
  if (state === "offline") return "OFFLINE";
  if (state === "error") return "DEGRADED";
  if (state === "warning") return "ATTENTION";
  if (state === "autonomous") return "AUTONOMOUS";
  if (state === "listening") return "LISTENING";
  if (state === "speaking") return "SPEAKING";
  return "ONLINE";
}
function stateLabel(state: BrainCoreState): string {
  return {
    idle: "Idle", active: "Active", thinking: "Thinking", tool: "Tool action", learning: "Learning",
    working: "Working", warning: "Warning", error: "Error",
    listening: "Listening", speaking: "Speaking", autonomous: "Autonomous",
    offline: "Offline",
  }[state];
}
function stateTr(state: BrainCoreState): string {
  return {
    idle: "Hazır", active: "Etkin", thinking: "Düşünüyor", tool: "Araç çalışıyor", learning: "Öğreniyor",
    working: "Çalışıyor", warning: "Uyarı", error: "Hata",
    listening: "Dinliyor", speaking: "Konuşuyor", autonomous: "Otonom",
    offline: "Çevrim Dışı",
  }[state];
}
function stateCharacter(state: BrainCoreState): string {
  return {
    idle: "Sakin nefes alan çekirdek — beklemede.",
    active: "Girdini alıyor — enerji canlanıyor.",
    thinking: "Halkalar dönüyor, tarama sürüyor — güvenli analiz.",
    tool: "Salt-okunur bir araç çalışıyor — sonucu bekleniyor.",
    learning: "Bilgi akışı yoğunlaşıyor — deneyim taranıyor.",
    working: "Güçlü ama kontrollü aktivite — worker cycle işliyor.",
    warning: "Dikkat gerekiyor — onay veya inceleme bekleyen bir durum var.",
    error: "Bir okuma başarısız — ayrıntıları kontrol et.",
    listening: "\"UYAN\" (\"AYAS\") duyuldu — sesli komut alınıyor.",
    speaking: "AYAS yanıtını sesli okuyor (yerel).",
    autonomous: "Otonom döngü gözlemliyor ve öneri taslağı hazırlıyor — yürütme yok.",
    offline: "Bağlantı yok — çekirdek düşük enerjide, sakin bekliyor.",
  }[state];
}

/* ------------------------------------------------------- AYAS presence --- */

/**
 * One-glance "is AYAS here, can I talk to it, is it reachable from my phone,
 * is the link safe" — the mobile + voice status made a native part of the home
 * page. Pure: everything comes from {@link deriveAyasPresence}. The CTA drops
 * into the EXISTING chat/voice experience (`onStartConversation`), never a new
 * parallel one. The transport is never named here.
 */
function presenceFromProps(props: BrainConsoleViewProps) {
  return deriveAyasPresence({
    connectivity: props.connectivity ?? "online",
    secureContext: props.secureContext ?? true,
    executionGate: props.snapshot.executionGate,
    voice: props.voice
      ? {
          sttAvailable: props.voice.capability.stt,
          ttsAvailable: props.voice.capability.tts,
          listening: props.voice.listening,
          state: props.voice.state,
          mode: props.voice.recognitionMode,
          recovering: props.voice.recovering,
          starting: props.voice.starting,
          paused: props.voice.paused,
          conversationActive: props.voice.conversationActive,
          initializing: props.voice.initializing,
          micPermission: props.voice.micPermission,
          readiness: props.voice.readiness,
        }
      : undefined,
  });
}

function AyasPresenceCard(props: BrainConsoleViewProps) {
  const presence = presenceFromProps(props);

  const rows: AyasPresenceRow[] = [presence.voice, presence.mobile, presence.security];
  const interrupted = props.voiceSessionInterrupted === true && !props.voice?.listening;
  const ctaLabel = interrupted ? "Sesli oturuma devam et" : presence.cta.label;
  const ctaKind = interrupted && presence.cta.kind !== "disabled" ? "voice" : presence.cta.kind;

  return (
    <section
      className={`bc-presence bc-presence--${interrupted ? "warn" : presence.statusTone}`}
      data-testid="bc-presence"
      data-online={presence.online ? "true" : "false"}
      data-interrupted={interrupted ? "true" : "false"}
      aria-label="AYAS bağlantı durumu"
    >
      <div className="bc-presence__head">
        <span className="bc-presence__name">AYAS</span>
        <span className={`bc-presence__status bc-presence__status--${presence.statusTone}`}>
          <span className="bc-online" aria-hidden="true" />
          {presence.statusTr}
        </span>
      </div>

      {interrupted ? (
        <p className="bc-presence__notice" data-testid="bc-presence-interrupted">
          Önceki sesli oturum kesildi. Sürdürmek için aşağıdaki düğmeye dokun.
        </p>
      ) : null}

      <dl className="bc-presence__rows">
        {rows.map((row) => (
          <div key={row.label} className={`bc-presence__row bc-presence__row--${row.tone}`}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>

      <p className="bc-presence__reach" data-testid="bc-presence-reach">
        <span aria-hidden="true">iPhone → güvenli bağlantı → Atölye → AYAS</span>
        <span className="bc-presence__reach-note">{presence.reachHint}</span>
      </p>

      <button
        type="button"
        className="bc-btn bc-presence__cta"
        onClick={props.onStartConversation}
        disabled={presence.cta.kind === "disabled" || !props.onStartConversation}
        data-testid="bc-presence-cta"
        data-cta-kind={ctaKind}
      >
        {ctaLabel}
      </button>
    </section>
  );
}

/* ------------------------------------------------- control center --- */

/**
 * Stage 11 — the views this console already holds, handed to the Control
 * Center model as-is (never re-read), so every domain keeps one source.
 */
function controlCenterInputs(props: BrainConsoleViewProps): AyasControlCenterInputs {
  return {
    approvalInbox: props.approvalInbox,
    microBatch: props.microBatch,
    ownerRecommendations: props.ownerRecommendations
      ? { connected: true, recommendations: props.ownerRecommendations, pendingExecution: props.ownerApprovalPendingExecution ?? [] }
      : undefined,
    researchEngineStatus: props.researchEngineStatus,
    goalDevelopment: props.goalDevelopment,
    reportCenter: props.reportCenter ?? null,
    autonomous: props.autonomous,
  };
}

/** Navigation only: select a panel (and, via the console, scroll it into view). */
function openPanelHandler(props: BrainConsoleViewProps): ((panel: BrainPanelId) => void) | undefined {
  return props.onOpenPanel ?? props.onSelectPanel;
}

/* ---------------------------------------------------------------- panels --- */

function PanelBody(props: BrainConsoleViewProps) {
  const { snapshot, activePanel } = props;
  const panel = findBrainPanel(activePanel);

  if (!panel.connected) {
    return (
      <div className="bc-empty" data-testid="bc-not-connected">
        <strong>Not connected</strong>
        <p style={{ margin: "6px 0 0" }}>{panel.placeholder}</p>
      </div>
    );
  }

  switch (activePanel) {
    case "chat":
      return <ChatPanel {...props} />;
    case "tasks":
      return <TasksPanel snapshot={snapshot} />;
    case "memory":
      return (
        <>
          <AyasMemoryStatsSection sources={props.controlCenter} />
          <p className="bc-panel__title" style={{ margin: "18px 0 8px" }}>Beyin deneyim deposu</p>
          <MemoryPanel snapshot={snapshot} />
        </>
      );
    case "autonomous":
      return (
        <>
          <AyasHealthSection sources={props.controlCenter} />
          <p className="bc-panel__title" style={{ margin: "18px 0 8px" }}>Otonom döngü kontrol noktası</p>
          <AutonomousPanel autonomous={props.autonomous} />
        </>
      );
    case "development":
      return (
        <>
          <AyasRepositorySection sources={props.controlCenter} />
          <AyasUpdateRadarPointer status={props.researchEngineStatus} />
          <AyasDevelopmentCenter inbox={props.approvalInbox ?? { connected: true, pending: [], today: [], history: [] }} microBatch={props.microBatch ?? { connected: true, active: null, history: [] }} pendingId={props.approvalPendingId} onDecision={props.onApprovalDecision} executingId={props.executionPendingId} executionError={props.executionError} onExecute={props.onExecuteProposal} batchOnaylaPending={props.batchOnaylaPending} batchOnaylaError={props.batchOnaylaError} onBatchOnaylaVeUygula={props.onBatchOnaylaVeUygula} proposalOnaylaPendingId={props.proposalOnaylaPendingId} proposalOnaylaError={props.proposalOnaylaError} onProposalOnaylaVeUygula={props.onProposalOnaylaVeUygula} ownerRecommendations={props.ownerRecommendations} ownerDecisionPendingId={props.ownerDecisionPendingId} ownerDecisionError={props.ownerDecisionError} onOwnerApprovalDecision={props.onOwnerApprovalDecision} ownerApprovalPendingExecution={props.ownerApprovalPendingExecution} beforeToday={<AtolyeBrainsPanel initial={props.atolyeBrains} refresh={props.refreshAtolyeBrains} decide={props.decideAtolyeProposal} />} />
        </>
      );
    case "research":
      return (
        <>
          <AyasGoalResearchPanel view={props.goalDevelopment ?? { connected: true, goals: [], research: [] }} researchEngineStatus={props.researchEngineStatus ?? { connected: true, consecutiveFailures: 0, sources: [], digest: { sourcesRegistered: 0, sourcesChangedLast24h: 0, sourcesFailingNow: 0, findingsLast24h: 0 } }} />
          <AyasExperimentsSection sources={props.controlCenter} approvalInbox={props.approvalInbox} />
        </>
      );
    case "production":
      return <><NicheReportPanel /><AyasAtolyePanel sources={props.controlCenter} /></>;
    case "system":
      return <AyasSystemPanel sources={props.controlCenter} />;
    case "selfheal":
      return (
        <BrainSelfHealingPanel
          snapshot={props.selfHeal ?? null}
          reportCenter={props.reportCenter ?? null}
          executionGate={snapshot.executionGate}
          {...(props.reportHandlers ?? {})}
        />
      );
    case "learning":
      return <LearningPanel snapshot={snapshot} />;
    case "safety":
      return <SafetyPanel snapshot={snapshot} />;
    default:
      return <div className="bc-empty">—</div>;
  }
}

function ChatPanel(props: BrainConsoleViewProps) {
  const { messages, voice } = props;
  const voiceInfo = voice ? describeAyasVoiceState(voice.state) : undefined;
  const voiceReadiness: AyasVoiceReadiness | undefined = voice?.readiness;
  const voicePresence = presenceFromProps(props).voice;
  const needsDisclosure =
    voice && voice.capability.stt && voice.capability.sttCloudBacked && !voice.disclosureAccepted;
  const llmLive = props.modelConfigured && props.lastReplySource !== "fallback";
  // A tool is shown as running only for a turn in flight whose stream said so.
  const toolRunning = Boolean(props.chatPending) && props.turnTool !== null && props.turnTool !== undefined;

  return (
    <div className="bc-chat">
      <div className="bc-chat__log" data-testid="bc-chat-log">
        {messages.length === 0 ? (
          <p className="bc-msg bc-msg--system">Henüz mesaj yok.</p>
        ) : (
          messages.map((message) => (
            <p key={message.id} className={`bc-msg bc-msg--${message.role}`}>
              {message.text}
            </p>
          ))
        )}
        {props.chatPending ? (
          <p className="bc-msg bc-msg--brain bc-msg--typing" data-turn-state={toolRunning ? "tool-action" : "thinking"} data-testid="bc-turn-state">
            {toolRunning ? `AYAS salt-okunur bir araç çalıştırıyor${props.turnTool ? ` (${props.turnTool})` : ""}…` : "AYAS düşünüyor…"}
            {props.onStopGenerating ? (
              <button
                type="button"
                className="bc-link"
                onClick={props.onStopGenerating}
                data-testid="bc-stop"
                style={{ marginLeft: "10px" }}
              >
                ⏹ Durdur
              </button>
            ) : null}
          </p>
        ) : null}
      </div>

      {voice && voiceInfo ? (
        <p className="bc-voice" data-voice={voice.state} data-testid="bc-voice">
          <span className="bc-voice__dot" aria-hidden="true" />
          Ses: {voicePresence.value}
          {voice.conversationActive ? (
            <span className="bc-voice__session" data-testid="bc-voice-session">
              Konuşma aktif
            </span>
          ) : voice.conversationClosedReason ? (
            <span className="bc-voice__hint" data-testid="bc-voice-session-closed">
              son oturum: {voice.conversationClosedReason}
            </span>
          ) : null}
          {voice.capability.stt && !voice.listening && !needsDisclosure && voiceReadiness !== "initializing" ? (
            <button
              type="button"
              className="bc-link"
              onClick={voice.onToggleListening}
              data-testid="bc-voice-toggle"
            >
              {voiceReadiness === "permission-needed" ? "Mikrofonu Etkinleştir" : "dinlemeyi aç"}
            </button>
          ) : null}
          {voice.listening ? (
            <button
              type="button"
              className="bc-link"
              onClick={voice.onStopListening ?? voice.onToggleListening}
              data-testid="bc-voice-toggle"
            >
              dinlemeyi kapat
            </button>
          ) : null}
          {voice.state === "speaking" && voice.onInterruptSpeech ? (
            <button
              type="button"
              className="bc-link"
              onClick={voice.onInterruptSpeech}
              data-testid="bc-voice-interrupt"
            >
              sözünü kes
            </button>
          ) : null}
          {voice.listening && voice.recognitionMode === "single-shot" ? (
            <span className="bc-voice__hint" data-testid="bc-voice-hint">
              iPhone: mikrofona dokun, tek nefeste “UYAN, …” de.
            </span>
          ) : null}
          {voice.capability.tts ? (
            <button
              type="button"
              className="bc-link"
              onClick={voice.onToggleMute}
              aria-pressed={voice.muted ? "true" : "false"}
              data-testid="bc-voice-mute"
            >
              {voice.muted ? "sesli yanıtı aç" : "sesli yanıtı sustur"}
            </button>
          ) : null}
        </p>
      ) : null}

      {voice?.errorMessage ? (
        <p className="bc-voice bc-voice--err" data-testid="bc-voice-error" role="status">
          <span className="bc-voice__dot" aria-hidden="true" />
          {voice.errorMessage}
        </p>
      ) : null}

      {voice?.pendingSpeech ? (
        <button
          type="button"
          className="bc-btn bc-btn--ghost"
          onClick={voice.onReplayPendingSpeech}
          data-testid="bc-voice-replay"
        >
          ▶ Sesli yanıtı başlat
        </button>
      ) : null}

      {needsDisclosure ? (
        <div className="bc-empty" data-testid="bc-voice-disclosure">
          <strong>Sesli mod — bilgilendirme</strong>
          <p style={{ margin: "6px 0 8px" }}>
            Tarayıcının konuşma tanıma motoru (Chromium&apos;da webkitSpeechRecognition) sesi
            işlemek için ses verisini tarayıcı sağlayıcısının bulut servisine gönderir. Bunu
            etkinleştirmek tamamen senin seçimin. Metin sohbeti ve AYAS&apos;ın sesli yanıtı
            (yerel) bundan bağımsız çalışır.
          </p>
          <button type="button" className="bc-btn" onClick={voice?.onAcceptDisclosure} data-testid="bc-voice-accept">
            Anladım, sesli modu aç
          </button>
        </div>
      ) : null}

      <div className="bc-composer">
        <button
          className={`bc-mic${voice?.listening ? " bc-mic--live" : ""}`}
          type="button"
          onClick={voice?.capability.stt && !needsDisclosure ? voice.onToggleListening : undefined}
          aria-disabled={voice?.capability.stt && !needsDisclosure ? undefined : "true"}
          aria-pressed={voice?.listening ? "true" : "false"}
          title={
            needsDisclosure
              ? "Sesli modu açmadan önce bilgilendirmeyi kabul et"
              : voice?.capability.stt && voice.state === "speaking"
              ? "AYAS konuşuyor — sözünü kesip konuşmak için dokun"
              : voice?.capability.stt
              ? // Hands-free (wake-engine) is the on-device openWakeWord AUDIO
                // model, trained only on "AYAS" — every other mode goes through
                // the text alias resolver, where "UYAN" (primary) genuinely works.
                voice.recognitionMode === "wake-engine"
                ? "Sesli mod: \"AYAS\" diyerek seslen"
                : "Sesli mod: \"UYAN\" diyerek seslen"
              : "Bu tarayıcıda konuşma tanıma yok — metin sohbeti çalışır"
          }
          data-testid="bc-mic"
        >
          🎙
        </button>
        <input
          type="text"
          placeholder="AYAS'a yaz…"
          value={props.draft ?? ""}
          onChange={(event) => props.onDraftChange?.(event.target.value)}
          aria-label="AYAS'a mesaj"
          data-testid="bc-input"
        />
        <button type="button" className="bc-btn" onClick={props.onSend} data-testid="bc-send" disabled={props.chatPending}>
          Gönder
        </button>
      </div>

      <p className="bc-note" data-testid="bc-chat-note">
        {llmLive
          ? "AYAS yerel model (Ollama) üzerinden yanıtlıyor. Modele ulaşılamazsa deterministik özet devreye girer."
          : props.lastReplySource === "fallback"
            ? props.lastReplyFallbackKind === "guarded"
              ? "Yerel model yanıt verdi; yanıt kalite/güvenlik denetiminden geçmediği için güvenli kısa yanıt verildi."
              : props.lastReplyFallbackKind === "deterministic"
                ? "Bu yanıt modelden değil, AYAS'ın kural/rapor katmanından (deterministik) geldi."
                : "Yerel modele ulaşılamadı — şu an deterministik özet yanıt veriliyor."
            : "AYAS yerel model (Ollama) üzerinden yanıtlar; yapılandırılmamış/ulaşılamazsa deterministik özet kullanılır."}
        {voice?.capability.tts
          ? " Yanıtlar tarayıcının yerel sesiyle otomatik seslendirilir."
          : ""}
      </p>
    </div>
  );
}

function AutonomousPanel({ autonomous }: { autonomous?: AyasAutonomousView }) {
  if (!autonomous || !autonomous.connected) {
    return (
      <div className="bc-empty" data-testid="bc-autonomous-empty">
        AYAS otonom döngüsü henüz başlatılmadı. Döngü yalnızca gözlemler ve öneri taslağı
        hazırlar — hiçbir şey yürütmez (yürütme kapısı KAPALI). Başlatıcı:{" "}
        <code>npx tsx scripts/ayas-autonomous-loop.ts</code>
      </div>
    );
  }
  return (
    <div data-testid="bc-autonomous">
      <dl className="bc-kv">
        <dt>Yürütme kapısı</dt>
        <dd>{autonomous.executionGate}</dd>
        <dt>Faz</dt>
        <dd>{autonomous.phase}</dd>
        <dt>Döngü / heartbeat</dt>
        <dd>
          {autonomous.cycleCount} / {autonomous.heartbeatCount}
        </dd>
        <dt>Bekleyen / tamamlanan öneri</dt>
        <dd>
          {autonomous.pendingCount} / {autonomous.completedCount}
        </dd>
        <dt>Onay bekleyen</dt>
        <dd>{autonomous.awaitingApprovalCount}</dd>
        <dt>Sıradaki adım</dt>
        <dd>{autonomous.nextSingleStep}</dd>
      </dl>
      {autonomous.error ? (
        <p className="bc-alert" role="alert" style={{ marginTop: 12 }}>
          ⚠ {autonomous.error}
        </p>
      ) : null}
      {autonomous.gaps.length ? (
        <>
          <p className="bc-panel__title" style={{ margin: "14px 0 6px" }}>Son gözlem — eksikler</p>
          <ul className="bc-reasons">
            {autonomous.gaps.map((gap, index) => (
              <li key={index}>{gap}</li>
            ))}
          </ul>
        </>
      ) : null}
      {autonomous.pending.length ? (
        <>
          <p className="bc-panel__title" style={{ margin: "14px 0 6px" }}>Bekleyen öneriler</p>
          <div className="bc-list">
            {autonomous.pending.map((improvement) => (
              <div key={improvement.id} className="bc-row">
                <span>{improvement.title}</span>
                <span className="bc-badge bc-badge--warn">{improvement.status}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

function TasksPanel({ snapshot }: { snapshot: BrainConsoleSnapshot }) {
  if (!snapshot.connected.tasks) {
    return (
      <div className="bc-empty" data-testid="bc-tasks-empty">
        Kuyruk store&apos;u boş — henüz görev yok (<code>data/brain/queue/tasks.json</code>).
      </div>
    );
  }
  return (
    <div className="bc-list" data-testid="bc-tasks">
      <p className="bc-row__meta">
        {snapshot.tasks.total} görev · {snapshot.tasks.pendingApproval} onay bekliyor ·{" "}
        {snapshot.tasks.skippedUnsafe} güvensiz atlandı
      </p>
      {snapshot.tasks.items.length === 0 ? (
        <div className="bc-empty">Kuyrukta görev yok.</div>
      ) : (
        snapshot.tasks.items.map((task) => {
          const display = mapTaskStatusToDisplay(task.status);
          return (
            <div key={task.taskId} className="bc-row">
              <span>
                {task.title}
                <span className="bc-row__meta">
                  {" "}· {task.kind} · {task.priority}
                </span>
              </span>
              <span className={`bc-badge bc-badge--${display.tone}`}>{display.label}</span>
            </div>
          );
        })
      )}
    </div>
  );
}

function MemoryPanel({ snapshot }: { snapshot: BrainConsoleSnapshot }) {
  return (
    <dl className="bc-kv" data-testid="bc-memory">
      <dt>Experience kayıtları</dt>
      <dd>{snapshot.connected.experience ? snapshot.experience.total : "Not connected"}</dd>
      <dt>Son konu</dt>
      <dd>{snapshot.experience.lastTopic ?? "—"}</dd>
      <dt>Son kayıt</dt>
      <dd>{snapshot.experience.lastCompletedAt ?? "—"}</dd>
      <dt>Worker cycle kayıtları</dt>
      <dd>{snapshot.cyclesRecorded}</dd>
    </dl>
  );
}

function LearningPanel({ snapshot }: { snapshot: BrainConsoleSnapshot }) {
  if (!snapshot.lastCycle) {
    return (
      <div className="bc-empty" data-testid="bc-learning-empty">
        Henüz bir worker cycle kaydı yok. Cycle çalıştırma ayrı onay gerektirir —
        yürütme kapısı kapalı.
      </div>
    );
  }
  const cycle = snapshot.lastCycle;
  return (
    <dl className="bc-kv" data-testid="bc-learning">
      <dt>Son cycle</dt>
      <dd>{cycle.cycleId}</dd>
      <dt>Pencere</dt>
      <dd>
        {cycle.startedAt} → {cycle.finishedAt}
      </dd>
      <dt>Değerlendirilen / işlenen</dt>
      <dd>
        {cycle.tasksConsidered} / {cycle.tasksRun}
      </dd>
      <dt>Sorun / onay bekleyen</dt>
      <dd>
        {cycle.problemsFound} / {cycle.awaitingApproval}
      </dd>
      <dt>Sıradaki adım</dt>
      <dd>{cycle.nextSingleStep}</dd>
    </dl>
  );
}

function SafetyPanel({ snapshot }: { snapshot: BrainConsoleSnapshot }) {
  return (
    <div data-testid="bc-safety">
      <SecurityWatchPanel />
      <dl className="bc-kv">
        <dt>Karar</dt>
        <dd>{snapshot.safety.decision}</dd>
        <dt>Snapshot</dt>
        <dd>{snapshot.safety.snapshotSource} (probe yok — muhafazakâr)</dd>
        <dt>Donanım profili</dt>
        <dd>{snapshot.safety.hardwareProfileId}</dd>
        <dt>Yürütme kapısı</dt>
        <dd>{snapshot.executionGate}</dd>
      </dl>
      <ul className="bc-reasons">
        {snapshot.safety.reasons.map((reason, index) => (
          <li key={index}>{reason}</li>
        ))}
      </ul>
    </div>
  );
}

export default BrainConsoleView;
