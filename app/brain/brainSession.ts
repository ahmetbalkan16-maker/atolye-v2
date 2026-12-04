import { cookies } from "next/headers";

import { AYAS_SESSION_COOKIE, resolveAccessGate, verifySession } from "@/lib/auth/accessGate";

/**
 * The Brain console's session guard for server actions kept outside `actions.ts` (which keeps its own, pinned copy: the
 * smokes read that declaration's source). Same body, same behaviour: no enforced access gate means no action, and a
 * missing or invalid session cookie is "authentication_required". `smoke-v3-niche-view` fails when the two drift apart.
 * This file has no "use server": a module of server actions may export only actions, and a guard must not be one.
 */
export async function requireBrainSession(): Promise<void> {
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
