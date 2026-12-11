import { createHash } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { improvementDir, proposeDevelopment } from "./SelfImprovement";

/**
 * The weekly re-read of YouTube's monetisation policy pages (owner, 30 Nov 2026: "YouTube her zaman kontrol edilecek";
 * the plan: "politika sayfaları boşta döngüde haftada bir okunur, değişiklik varsa sahibe bildirilir ve kurallar
 * güncellenir"). The advertiser-friendly guidelines, the Partner Program page and the Shorts monetisation page are
 * fetched, normalised to plain text and hashed. The first reading is only stored; the same hash again does nothing; a
 * changed page becomes ONE measured proposal for the research brain (it reaches AYAS ÖNERİYOR through the evidence
 * gate), saying what was added and what went, so `content/v3/ad-suitability.json` and the owner's rules can be revised.
 *
 * The fetch is injected (the idle loop passes the safe public fetch the research already uses), so this module has no
 * network of its own. Files live under `<workRoot>/_kutuphane/gelisim/policy-watch/`.
 */

export interface PolicyPage {
  readonly id: string;
  readonly url: string;
  readonly label: string;
  /** A page whose number could not be verified offline: its failure is told but never makes the task fail. */
  readonly optional?: boolean;
}

export const POLICY_PAGES: readonly PolicyPage[] = [
  { id: "advertiser-friendly", url: "https://support.google.com/youtube/answer/6162278", label: "Advertiser-friendly content guidelines" },
  { id: "partner-program", url: "https://support.google.com/youtube/answer/1311392", label: "YouTube Partner Program overview and eligibility" },
  { id: "shorts-monetization", url: "https://support.google.com/youtube/answer/12504220", label: "YouTube Shorts monetization policies", optional: true },
];

export type PolicyFetch = (url: string) => Promise<{ readonly ok: true; readonly body: string } | { readonly ok: false; readonly code: string; readonly message: string }>;

/** A page that normalises to fewer characters than this is a shell (needs JavaScript, a consent wall), not the policy. */
export const POLICY_MIN_CHARS = 800;

const ENTITIES: Readonly<Record<string, string>> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: "-", mdash: "-", hellip: "..." };

/**
 * The page's text only: scripts, styles, markup, entities and spacing gone, lower case, and the long digit-bearing tokens
 * a page rewrites on every load (nonces, ids) dropped — so a hash changes when the words change, not when the page does.
 */
export function normalizePolicyText(html: string): string {
  const text = html
    .replace(/<(script|style|noscript|svg|head|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|td|th|dt|dd|ul|ol|nav|header|footer|main|aside|section|article|blockquote|figcaption|summary|button)>|<br\s*\/?>/gi, ". ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
      if (e[0] === "#") {
        const code = e[1]!.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : " ";
      }
      return ENTITIES[e.toLowerCase()] ?? whole;
    });
  return scrubPolicyText(text.toLowerCase());
}

/** A token the page rewrites on every load: a long digit-bearing one, or a bare number of 10+ digits (an id, not a rule). */
const isNoiseToken = (w: string): boolean => {
  if (w.length >= 24 && /\d/.test(w)) return true;
  const core = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  return core.length >= 10 && /^\d+$/.test(core);
};

/**
 * Drops the noise tokens and tidies the sentence breaks. Idempotent, so it also cleans a text stored by an older
 * filter: a page whose only "change" is an id that used to slip through is the same page, not a proposal.
 */
export function scrubPolicyText(text: string): string {
  return text
    .split(/\s+/)
    .filter((w) => !isNoiseToken(w))
    .join(" ")
    .replace(/(\s*\.\s*){2,}/g, ". ")
    .trim();
}

export const policyHash = (normalized: string): string => createHash("sha256").update(normalized).digest("hex");

const sentences = (text: string): string[] => text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length >= 12);

/** What the new text added and what it dropped, sentence by sentence (the proposal quotes the first of each). */
export function policyDiff(before: string, after: string): { readonly added: string[]; readonly removed: string[] } {
  const a = new Set(sentences(before));
  const b = new Set(sentences(after));
  return { added: [...b].filter((s) => !a.has(s)), removed: [...a].filter((s) => !b.has(s)) };
}

export interface PolicyState {
  readonly id: string;
  readonly url: string;
  readonly hash: string;
  readonly chars: number;
  readonly checkedAt: string;
  readonly changedAt?: string;
}

export const policyDir = (workRoot: string): string => path.join(improvementDir(workRoot), "policy-watch");

async function writeAtomic(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, content);
  await fs.rename(`${file}.tmp`, file);
}

export async function readPolicyState(workRoot: string, id: string): Promise<{ readonly state: PolicyState; readonly text: string } | undefined> {
  const file = path.join(policyDir(workRoot), `${id}.json`);
  const textFile = path.join(policyDir(workRoot), `${id}.txt`);
  if (!existsSync(file) || !existsSync(textFile)) return undefined;
  return { state: JSON.parse(await fs.readFile(file, "utf8")) as PolicyState, text: await fs.readFile(textFile, "utf8") };
}

export type PolicyPageStatus = "stored" | "unchanged" | "changed" | "failed";

export interface PolicyWatchResult {
  readonly pages: readonly { readonly id: string; readonly status: PolicyPageStatus; readonly note: string; readonly optional: boolean }[];
  readonly proposals: number;
  /** A page that is not optional could not be read: the task is not done and comes again next cycle. */
  readonly failed: boolean;
  readonly summary: string;
}

const quote = (list: readonly string[]) => (list[0] ? `"${list[0].slice(0, 140)}"` : "—");

/**
 * Reads every policy page once. Stored text and hash are replaced only after a change has been written down as a
 * proposal, so a proposal that could not be written is found again on the next pass instead of being lost.
 */
export async function runPolicyWatch(d: { readonly workRoot: string; readonly fetchText: PolicyFetch; readonly now?: Date; readonly pages?: readonly PolicyPage[] }): Promise<PolicyWatchResult> {
  const now = d.now ?? new Date();
  const pages: PolicyWatchResult["pages"][number][] = [];
  let proposals = 0;
  for (const page of d.pages ?? POLICY_PAGES) {
    const fail = (note: string) => pages.push({ id: page.id, status: "failed", note, optional: Boolean(page.optional) });
    let body: string;
    try {
      const r = await d.fetchText(page.url);
      if (!r.ok) {
        fail(`${r.code}: ${r.message.slice(0, 120)}`);
        continue;
      }
      body = r.body;
    } catch (e) {
      fail(`fetch threw: ${(e as Error).message.slice(0, 120)}`);
      continue;
    }
    const text = normalizePolicyText(body);
    if (text.length < POLICY_MIN_CHARS) {
      fail(`the page text is only ${text.length} characters (a shell, not the policy: needs JavaScript or a consent wall?)`);
      continue;
    }
    const hash = policyHash(text);
    const earlier = await readPolicyState(d.workRoot, page.id);
    const file = path.join(policyDir(d.workRoot), `${page.id}.json`);
    const textFile = path.join(policyDir(d.workRoot), `${page.id}.txt`);
    const state = (changedAt?: string): PolicyState => ({ id: page.id, url: page.url, hash, chars: text.length, checkedAt: now.toISOString(), ...(changedAt ?? earlier?.state.changedAt ? { changedAt: changedAt ?? earlier!.state.changedAt! } : {}) });
    if (!earlier) {
      await writeAtomic(textFile, text);
      await writeAtomic(file, `${JSON.stringify(state(), null, 2)}\n`);
      pages.push({ id: page.id, status: "stored", note: `first reading stored (${text.length} characters)`, optional: Boolean(page.optional) });
      continue;
    }
    // The stored text is scrubbed again: one stored by an older filter still holds the ids that filter let through.
    const earlierText = scrubPolicyText(earlier.text);
    if (earlier.state.hash === hash || policyHash(earlierText) === hash) {
      if (earlier.state.hash !== hash) await writeAtomic(textFile, text);
      await writeAtomic(file, `${JSON.stringify(state(), null, 2)}\n`);
      pages.push({ id: page.id, status: "unchanged", note: "same text", optional: Boolean(page.optional) });
      continue;
    }
    const diff = policyDiff(earlierText, text);
    const day = now.toISOString().slice(0, 10);
    try {
      await proposeDevelopment(
        d.workRoot,
        {
          beyin: "arastirma",
          baslik: `YouTube politika sayfası değişti (${page.label}): ${quote(diff.added.length ? diff.added : diff.removed)}`.slice(0, 200),
          neden: `${page.url} sayfasının metni ${earlier.state.checkedAt.slice(0, 10)} ile ${day} arasında değişti: ${diff.added.length} cümle eklendi, ${diff.removed.length} cümle kalktı. Eklenen: ${quote(diff.added)}. Kalkan: ${quote(diff.removed)}. Reklam uygunluğu kuralları (content/v3/ad-suitability.json) ve sahibin kuralları (content/v3/owner-kurallari.json) bu değişikliğe göre gözden geçirilmeli.`.slice(0, 600),
          kaynak: `policy-${page.id}-${hash.slice(0, 10)}`,
          kaynakTuru: "olcum",
        },
        now,
      );
    } catch (e) {
      fail(`the page changed but the proposal could not be written (${(e as Error).message.slice(0, 120)}); it is tried again next pass`);
      continue;
    }
    await writeAtomic(textFile, text);
    await writeAtomic(file, `${JSON.stringify(state(now.toISOString()), null, 2)}\n`);
    proposals++;
    pages.push({ id: page.id, status: "changed", note: `${diff.added.length} added, ${diff.removed.length} removed; a proposal was written`, optional: Boolean(page.optional) });
  }
  const failed = pages.some((p) => p.status === "failed" && !p.optional);
  return { pages, proposals, failed, summary: pages.map((p) => `${p.id}: ${p.status} (${p.note})`).join(" · ") };
}
