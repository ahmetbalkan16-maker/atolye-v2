"use client";

import { useEffect, useState } from "react";
import type { NicheView, NicheViewCategory, NicheViewReport } from "@/lib/v3/research/NicheView";
import type { NicheIdea, NicheVideo } from "@/lib/v3/research/NicheTypes";
import { orderNicheTopicAction, readNicheReportAction } from "../../../app/brain/nicheActions";

/**
 * Günlük Niş Raporu in the console's Atölye tab (owner, 4 Dec 2026: "güncel günlük rapor verecek, üstüne tıklayınca şu
 * anda en çok hangi videolar izleniyor, biz nasıl video yapalım, hangi konuda yapalım"). Collapsed it is one line per
 * category; open it shows each category's most watched videos, what the measured numbers say and the ideas, each with a
 * "Sipariş et" button: the owner's click is the order approval (the server re-checks the idea and the monetization gate).
 * Only what the report holds is shown; nothing is estimated here.
 */

type OrderState = { readonly status: "pending" } | { readonly status: "done"; readonly text: string } | { readonly status: "failed"; readonly text: string };

const NO_REPORT = "Henüz niş raporu yok; ilk rapor yarın sabah 07:00'den sonra gelir.";
// The console's stylesheet resets headings and lists, so the card styles its own (existing colour variables only).
const H4 = { margin: "16px 0 6px", color: "var(--bc-accent)", fontSize: 12, letterSpacing: ".1em", textTransform: "uppercase" } as const;
const OL = { margin: 0, paddingLeft: 22, listStyle: "decimal", display: "grid", gap: 10 } as const;
const UL = { margin: 0, paddingLeft: 20, listStyle: "disc", display: "grid", gap: 4 } as const;
const num = (n: number): string => Math.round(n).toLocaleString("tr-TR");
const ideaKey = (date: string, categoryId: string, idea: NicheIdea): string => `${date}|${categoryId}|${idea.format}|${idea.topic}`;

/** "1 sa 5 dk", "45 sn": a length in seconds in the owner's words. */
export function nicheDuration(s: number): string {
  const total = Math.max(0, Math.round(s));
  if (total < 60) return `${total} sn`;
  const m = Math.floor(total / 60);
  if (m < 60) return `${m} dk${total % 60 ? ` ${total % 60} sn` : ""}`;
  return `${Math.floor(m / 60)} sa ${m % 60} dk`;
}

/** How long before the report was made the video went public ("5 saat önce", "3 gün önce"). */
export function nicheAge(publishedAt: string, reportAt: string): string {
  const ms = Date.parse(reportAt) - Date.parse(publishedAt);
  if (!Number.isFinite(ms) || ms < 0) return "";
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return "az önce";
  if (hours < 48) return `${hours} saat önce`;
  const days = Math.floor(hours / 24);
  return days < 60 ? `${days} gün önce` : `${Math.floor(days / 30)} ay önce`;
}

/** The measured patterns of one category as plain Turkish lines; a fact the report does not hold is not shown. */
export function nichePatternLines(c: NicheViewCategory): string[] {
  const p = c.patterns;
  if (!p || p.sample <= 0) return [];
  const lines = [`${p.sample} videoya bakıldı: ${p.shorts} Short, ${p.longs} uzun video.`];
  lines.push(`Başlıkların ${p.questionTitles}/${p.sample} tanesi soruyla başlıyor (Why ${p.questionWords.why}, How ${p.questionWords.how}, What ${p.questionWords.what}).`);
  const durations = [p.medianShortDurationS !== undefined ? `Short ${nicheDuration(p.medianShortDurationS)}` : "", p.medianLongDurationS !== undefined ? `uzun video ${nicheDuration(p.medianLongDurationS)}` : ""].filter(Boolean);
  if (durations.length) lines.push(`Ortanca süre: ${durations.join(", ")}.`);
  lines.push(`Ortanca izlenme hızı: saatte ${num(p.medianViewsPerHour)}.`);
  if (p.numberTitles > 0) lines.push(`Başlıkların ${p.numberTitles} tanesinde sayı var${p.commonNumbers.length ? `; sık geçenler: ${p.commonNumbers.map((n) => `${n.value} (${n.count})`).join(", ")}` : ""}.`);
  if (p.commonWords.length) lines.push(`Sık geçen kelimeler: ${p.commonWords.map((w) => `${w.word} (${w.count})`).join(", ")}.`);
  return lines;
}

function VideoRow({ video, reportAt }: { readonly video: NicheVideo; readonly reportAt: string }) {
  const age = nicheAge(video.publishedAt, reportAt);
  return (
    <li style={{ overflowWrap: "anywhere" }}>
      <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`} target="_blank" rel="noreferrer"><b>{video.title}</b></a>
      {" — "}{video.channel}
      <br />
      <span className="bc-dev__outcome">{num(video.views)} izlenme · saatte {num(video.viewsPerHour)} · {video.isShort ? "Short" : "uzun video"} ({nicheDuration(video.durationS)}){age ? ` · ${age}` : ""}</span>
    </li>
  );
}

function CategoryDetail({ report, category, orders, onOrder }: {
  readonly report: NicheViewReport;
  readonly category: NicheViewCategory;
  readonly orders: Readonly<Record<string, OrderState>>;
  readonly onOrder: (category: NicheViewCategory, idea: NicheIdea) => void;
}) {
  const patterns = nichePatternLines(category);
  const anyPending = Object.values(orders).some((o) => o.status === "pending");
  return (
    <article className="bc-dev__proposal" data-testid={`niche-category-${category.categoryId}`}>
      <header className="bc-dev__proposal-head"><div><span className="bc-dev__status">{category.categoryId}</span><h3>{category.nameTr}</h3></div></header>

      <h4 style={H4}>Şu an en çok izlenenler</h4>
      {category.top.length ? <ol style={OL}>{category.top.map((v) => <VideoRow key={v.id} video={v} reportAt={report.generatedAt} />)}</ol> : <p className="bc-empty">Bu kategoride video bulunamadı.</p>}

      <h4 style={H4}>Ne tutuyor</h4>
      {patterns.length ? <ul style={UL}>{patterns.map((l) => <li key={l}>{l}</li>)}</ul> : <p className="bc-empty">Ölçülmüş bir şey yok.</p>}

      <h4 style={H4}>Nasıl yapalım, hangi konuda</h4>
      {category.ideas.length ? (
        <div className="bc-dev__timeline">
          {category.ideas.map((idea) => {
            const key = ideaKey(report.date, category.categoryId, idea);
            const state = orders[key];
            return (
              <div key={key} className="bc-dev__timeline-card" data-testid="niche-idea">
                <p style={{ overflowWrap: "anywhere" }}><b>{idea.topic}</b></p>
                <p style={{ overflowWrap: "anywhere" }}>{idea.why}</p>
                <p className="bc-dev__outcome" style={{ overflowWrap: "anywhere" }}>{idea.format === "short" ? "Short" : "Uzun video"} · Başlık örneği: &quot;{idea.titleExample}&quot;</p>
                {idea.risk === "limited" ? <p className="bc-dev__notice bc-dev__notice--warn" role="note">Sınırlı reklam: {idea.riskReason ?? "reklam kısıtlanabilir"}</p> : null}
                {state?.status === "done" ? <p className="bc-dev__notice bc-dev__notice--safe" role="status" style={{ overflowWrap: "anywhere" }}>{state.text}</p> : null}
                {state?.status === "failed" ? <p className="bc-dev__notice bc-dev__notice--danger" role="alert" style={{ overflowWrap: "anywhere" }}>{state.text}</p> : null}
                <div className="bc-dev__actions">
                  <button type="button" className="bc-btn" disabled={anyPending || state?.status === "done"} onClick={() => onOrder(category, idea)}>
                    {state?.status === "pending" ? "SİPARİŞ VERİLİYOR…" : state?.status === "done" ? "SİPARİŞ VERİLDİ" : "Sipariş et"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : <p className="bc-empty">Bu kategoride bugün konu önerisi çıkmadı.</p>}
    </article>
  );
}

export function NicheReportPanel({ initial }: { readonly initial?: NicheView }) {
  const [view, setView] = useState<NicheView | undefined>(initial);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [orders, setOrders] = useState<Readonly<Record<string, OrderState>>>({});

  useEffect(() => {
    let live = true;
    readNicheReportAction().then((v) => live && setView(v)).catch(() => live && setLoadError("Niş raporu okunamadı; sayfayı yenileyip tekrar dene."));
    return () => {
      live = false;
    };
  }, []);

  const order = async (category: NicheViewCategory, idea: NicheIdea) => {
    const report = view?.report;
    if (!report) return;
    const key = ideaKey(report.date, category.categoryId, idea);
    setOrders((o) => ({ ...o, [key]: { status: "pending" } }));
    try {
      const r = await orderNicheTopicAction({ date: report.date, categoryId: category.categoryId, topic: idea.topic, format: idea.format });
      setOrders((o) => ({ ...o, [key]: r.ok ? { status: "done", text: r.reply } : { status: "failed", text: r.reply } }));
    } catch {
      setOrders((o) => ({ ...o, [key]: { status: "failed", text: "Bağlantı koptu ya da oturum doğrulanamadı; sipariş verildi mi diye \"video durumu\"na bak, sonra tekrar dene." } }));
    }
  };

  const report = view?.report;
  return (
    <section className="bc-dev--sub bc-dev__section" aria-labelledby="niche-report-title" data-testid="niche-report">
      <h3 id="niche-report-title">Günlük Niş Raporu{report ? <span>{report.date}</span> : null}</h3>
      {loadError ? <p className="bc-dev__notice bc-dev__notice--danger" role="alert">{loadError}</p> : null}
      {!view && !loadError ? <p className="bc-empty">Rapor yükleniyor…</p> : null}
      {view && !view.connected ? <p className="bc-dev__notice bc-dev__notice--danger" role="alert">{view.error ?? "Niş raporu okunamadı."}{view.code ? ` (${view.code})` : ""}</p> : null}
      {view?.connected && view.latestNote ? <p className="bc-dev__notice bc-dev__notice--warn" role="note">{report ? "Son günün raporu veri getirmedi, bu en son veri olan günün raporu: " : "Son rapor veri getirmedi: "}{view.latestNote}</p> : null}
      {view?.connected && !report ? <p className="bc-empty">{view.latestNote ? "Gösterilecek bir niş raporu yok." : NO_REPORT}</p> : null}
      {report && view?.takvim?.length ? (
        // The report on our publishing calendar (owner, 7 Dec 2026: "niş beyni bizim takvime uysun, o günler bize konu önersin").
        <div className="bc-dev__timeline-card" data-testid="niche-calendar">
          <h4 style={{ ...H4, marginTop: 0 }}>Takvimimize göre önümüzdeki Short&apos;lar</h4>
          <ul style={{ ...UL, gap: 8 }}>
            {view.takvim.map((p) => {
              const category = p.categoryId ? report.categories.find((c) => c.categoryId === p.categoryId) : undefined;
              const state = p.idea && category ? orders[ideaKey(report.date, category.categoryId, p.idea)] : undefined;
              return (
                <li key={p.at} style={{ overflowWrap: "anywhere" }}>
                  <b>{p.when}</b> · {p.kind === "tarih" ? "tarih" : "genel konu"}:{" "}
                  {p.idea && category ? (
                    <>
                      &quot;{p.idea.topic}&quot; ({category.nameTr}{p.idea.risk === "limited" ? ", sınırlı reklam" : ""}){" "}
                      <button type="button" className="bc-btn bc-btn--ghost" disabled={state?.status === "pending" || state?.status === "done"} onClick={() => void order(category, p.idea!)}>
                        {state?.status === "pending" ? "Sipariş veriliyor…" : state?.status === "done" ? "Sipariş verildi" : "Sipariş et"}
                      </button>
                      {state && state.status !== "pending" ? <span role="status"> {state.text}</span> : null}
                    </>
                  ) : (
                    "raporda bu güne uygun Short önerisi yok"
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {report ? (
        <>
          <div className="bc-dev__timeline-card">
            <ul style={{ ...UL, gap: 6 }}>
              {report.categories.map((c) => (
                <li key={c.categoryId} style={{ overflowWrap: "anywhere" }}>
                  <b>{c.nameTr}</b>
                  {c.top[0] ? `: en çok izlenen saatte ${num(c.top[0].viewsPerHour)} izlenme` : ": video yok"}
                  {c.ideas[0] ? ` · öneri: ${c.ideas[0].topic}` : ""}
                </li>
              ))}
            </ul>
            <div className="bc-dev__actions">
              <button type="button" className="bc-btn bc-btn--ghost" aria-expanded={open} aria-controls="niche-report-detail" onClick={() => setOpen((v) => !v)} data-testid="niche-report-toggle">
                {open ? "Ayrıntıyı kapat" : "Ayrıntıyı aç: en çok izlenenler, ne tutuyor, ne yapalım"}
              </button>
            </div>
          </div>
          {open ? (
            <div id="niche-report-detail" className="bc-dev__section" data-testid="niche-report-detail">
              {report.categories.map((c) => <CategoryDetail key={c.categoryId} report={report} category={c} orders={orders} onOrder={(cat, idea) => void order(cat, idea)} />)}
              {report.ownChannel?.length ? <div><h4 style={H4}>Kendi kanalımız</h4><ul style={UL}>{report.ownChannel.map((l) => <li key={l}>{l}</li>)}</ul></div> : null}
              {report.notes?.length ? <div><h4 style={H4}>Notlar</h4><ul style={UL}>{report.notes.map((l) => <li key={l}>{l}</li>)}</ul></div> : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
