"use server";

/**
 * Server actions of the Günlük Niş Raporu card in the console's Atölye tab (owner, 4 Dec 2026). Both sit behind the Brain
 * session. The read returns the report view; the order re-reads the day's report on the server and places the order
 * through the chat's own door (`AyasNicheOrder` -> `placeOrderIntent`), so the monetization gate always applies. The
 * owner's click on "Sipariş et" is the order approval; no approval or publication authority is involved.
 */

import { orderNicheIdea, type NicheOrderResult } from "@/lib/ayas/AyasNicheOrder";
import { resolveV3Paths } from "@/lib/v3/V3Paths";
import { loadNicheView, type NicheView } from "@/lib/v3/research/NicheView";

import { requireBrainSession } from "./brainSession";

export async function readNicheReportAction(): Promise<NicheView> {
  await requireBrainSession();
  return loadNicheView(resolveV3Paths().workRoot);
}

export async function orderNicheTopicAction(input: { date: string; categoryId: string; topic: string; format: string }): Promise<NicheOrderResult> {
  await requireBrainSession();
  return orderNicheIdea(resolveV3Paths().workRoot, { date: input?.date, categoryId: input?.categoryId, topic: input?.topic, format: input?.format });
}
