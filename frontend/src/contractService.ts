import { createClient, createAccount } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { TransactionStatus } from "genlayer-js/types";
import { CONTRACT_ADDRESS } from "./chain";

type Hex = `0x${string}`;
const TIMEOUT_MS = 240_000;

// ---- Incident status (u8) -------------------------------------------------
// 0 SUBMITTED · 1 ASSESSED · 2 ACCRUED · 3 CLAIMED · 4 DISMISSED
export const INC_SUBMITTED = 0;
export const INC_ASSESSED = 1;
export const INC_ACCRUED = 2;
export const INC_CLAIMED = 3;
export const INC_DISMISSED = 4;

// ---- Agreement status (u8) ------------------------------------------------
// 0 ACTIVE · 1 CLOSED
export const AG_ACTIVE = 0;
export const AG_CLOSED = 1;

export type Severity = "MET" | "MINOR" | "MAJOR" | "SEVERE" | "";

// Mirrors the Agreement dataclass field order in sla-desk.py
export interface AgreementView {
  provider: string;
  service: string;
  slaTerms: string;
  creditRateWei: string;
  bond: string;
  cumulativeBreachMinutes: number;
  incidentCount: number;
  breachIncidents: number;
  owedCreditsWei: string;
  paidCreditsWei: string;
  uptimeScore: number;
  tier: number;
  status: number;
  lastSeverity: string;
  lastCause: string;
  evidenceOrigin: string;
  authorizedReporterCount: number;
}
export interface AgreementRow extends AgreementView {
  id: number;
}

// Mirrors the Incident dataclass field order in sla-desk.py
export interface IncidentView {
  agreementId: number;
  reporter: string;
  logsText: string;
  status: number;
  breachMinutes: number;
  severity: Severity;
  rootCause: string;
  confidence: number;
  creditWei: string;
  rationale: string;
  rebuttalText: string;
  rebutted: boolean;
  evidenceUrl: string;
  evidenceSnapshot: string;
  rebuttalUrl: string;
  rebuttalSnapshot: string;
  paidWei: string;
  rebuttalDeadline: string;
  rebuttalWaived: boolean;
}
export interface IncidentRow extends IncidentView {
  id: number;
}

export interface Ledger {
  uptimeScore: number;
  tier: number;
  cumulativeBreachMinutes: number;
  breachIncidents: number;
  incidentCount: number;
  owedCreditsWei: string;
  paidCreditsWei: string;
  bond: string;
  lastSeverity: string;
  lastCause: string;
}

export interface Counts {
  nextAgreementId: number;
  nextIncidentId: number;
  assessedCount: number;
  breachCount: number;
  claimedCount: number;
  totalCreditedWei: string;
}

export interface RebuttalWindow {
  deadline: string;
  waived: boolean;
  reviewed: boolean;
  pendingRebuttal: boolean;
  canAccrue: boolean;
}

function readClient() {
  return createClient({ chain: studionet, account: createAccount() });
}
function writeClient(account: Hex) {
  return createClient({ chain: studionet, account });
}

async function waitAccepted(client: any, hash: Hex) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Transaction timed out")), TIMEOUT_MS);
  });
  try {
    await Promise.race([
      client.waitForTransactionReceipt({ hash: hash as never, status: TransactionStatus.ACCEPTED, interval: 5000, retries: 64 }),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Tolerant field accessor: contract may return a dataclass as an array or object.
function pick(obj: any, key: string, idx: number): any {
  if (obj == null) return undefined;
  if (Array.isArray(obj)) return obj[idx];
  if (typeof obj === "object" && key in obj) return obj[key];
  return undefined;
}

function str(v: any, d = ""): string {
  return v == null ? d : String(v);
}
function num(v: any, d = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

// ---- writes ---------------------------------------------------------------

export async function enrolProvider(
  account: Hex,
  service: string,
  slaTerms: string,
  creditRateWei: bigint,
  bondWei: bigint,
  evidenceOrigin: string,
): Promise<number> {
  if (bondWei <= 0n) throw new Error("Performance bond (GEN value) must be > 0");
  if (creditRateWei <= 0n) throw new Error("credit_rate_wei must be > 0");
  const wc = writeClient(account);
  const h = (await wc.writeContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "enrol_provider",
    args: [service.trim(), slaTerms.trim(), creditRateWei, evidenceOrigin.trim()],
    value: bondWei,
  })) as Hex;
  await waitAccepted(wc, h);
  const c = await getCounts();
  return c.nextAgreementId - 1;
}

export async function topUpBond(account: Hex, agreementId: number, amountWei: bigint): Promise<void> {
  if (amountWei <= 0n) throw new Error("Top-up amount must be > 0");
  const wc = writeClient(account);
  const h = (await wc.writeContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "top_up_bond",
    args: [agreementId],
    value: amountWei,
  })) as Hex;
  await waitAccepted(wc, h);
}

export async function authorizeReporter(account: Hex, agreementId: number, reporter: string, authorized: boolean): Promise<void> {
  const wc = writeClient(account);
  const h = (await wc.writeContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "authorize_reporter",
    args: [agreementId, reporter.trim(), authorized],
    value: 0n,
  })) as Hex;
  await waitAccepted(wc, h);
}

export async function reportIncident(account: Hex, agreementId: number, evidenceUrl: string, logsText: string): Promise<number> {
  const wc = writeClient(account);
  const h = (await wc.writeContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "report_incident",
    args: [agreementId, evidenceUrl.trim(), logsText.trim()],
    value: 0n,
  })) as Hex;
  await waitAccepted(wc, h);
  const c = await getCounts();
  return c.nextIncidentId - 1;
}

export async function assessIncident(account: Hex, incidentId: number): Promise<void> {
  const wc = writeClient(account);
  const h = (await wc.writeContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "assess_incident",
    args: [incidentId],
    value: 0n,
  })) as Hex;
  await waitAccepted(wc, h);
}

export async function accrueCredit(account: Hex, incidentId: number): Promise<void> {
  const wc = writeClient(account);
  const h = (await wc.writeContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "accrue_credit",
    args: [incidentId],
    value: 0n,
  })) as Hex;
  await waitAccepted(wc, h);
}

export async function waiveRebuttalWindow(account: Hex, incidentId: number): Promise<void> {
  const wc = writeClient(account);
  const h = (await wc.writeContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "waive_rebuttal_window",
    args: [incidentId],
    value: 0n,
  })) as Hex;
  await waitAccepted(wc, h);
}

export async function providerRebuttal(account: Hex, incidentId: number, rebuttalUrl: string, rebuttalText: string): Promise<void> {
  const wc = writeClient(account);
  const h = (await wc.writeContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "provider_rebuttal",
    args: [incidentId, rebuttalUrl.trim(), rebuttalText.trim()],
    value: 0n,
  })) as Hex;
  await waitAccepted(wc, h);
}

export async function reviewRebuttal(account: Hex, incidentId: number): Promise<void> {
  const wc = writeClient(account);
  const h = (await wc.writeContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "review_rebuttal",
    args: [incidentId],
    value: 0n,
  })) as Hex;
  await waitAccepted(wc, h);
}

export async function claimIncidentCredit(account: Hex, incidentId: number): Promise<void> {
  const wc = writeClient(account);
  const h = (await wc.writeContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "claim_incident_credit",
    args: [incidentId],
    value: 0n,
  })) as Hex;
  await waitAccepted(wc, h);
}

export async function closeAgreement(account: Hex, agreementId: number): Promise<void> {
  const wc = writeClient(account);
  const h = (await wc.writeContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "close_agreement",
    args: [agreementId],
    value: 0n,
  })) as Hex;
  await waitAccepted(wc, h);
}

// ---- views ----------------------------------------------------------------

export async function getAgreement(agreementId: number): Promise<AgreementView> {
  const r: any = await readClient().readContract({ address: CONTRACT_ADDRESS as Hex, functionName: "get_agreement", args: [agreementId] });
  return {
    provider: str(pick(r, "provider", 0)),
    service: str(pick(r, "service", 1)),
    slaTerms: str(pick(r, "sla_terms", 2)),
    creditRateWei: str(pick(r, "credit_rate_wei", 3), "0"),
    bond: str(pick(r, "bond", 4), "0"),
    cumulativeBreachMinutes: num(pick(r, "cumulative_breach_minutes", 5)),
    incidentCount: num(pick(r, "incident_count", 6)),
    breachIncidents: num(pick(r, "breach_incidents", 7)),
    owedCreditsWei: str(pick(r, "owed_credits_wei", 8), "0"),
    paidCreditsWei: str(pick(r, "paid_credits_wei", 9), "0"),
    uptimeScore: num(pick(r, "uptime_score", 10)),
    tier: num(pick(r, "tier", 11)),
    status: num(pick(r, "status", 12)),
    lastSeverity: str(pick(r, "last_severity", 13)),
    lastCause: str(pick(r, "last_cause", 14)),
    evidenceOrigin: str(pick(r, "evidence_origin", 15)),
    authorizedReporterCount: num(pick(r, "authorized_reporter_count", 16)),
  };
}

export async function getIncident(incidentId: number): Promise<IncidentView> {
  const r: any = await readClient().readContract({ address: CONTRACT_ADDRESS as Hex, functionName: "get_incident", args: [incidentId] });
  return {
    agreementId: num(pick(r, "agreement_id", 0)),
    reporter: str(pick(r, "reporter", 1)),
    logsText: str(pick(r, "logs_text", 2)),
    status: num(pick(r, "status", 3)),
    breachMinutes: num(pick(r, "breach_minutes", 4)),
    severity: str(pick(r, "severity", 5)) as Severity,
    rootCause: str(pick(r, "root_cause", 6)),
    confidence: num(pick(r, "confidence", 7)),
    creditWei: str(pick(r, "credit_wei", 8), "0"),
    rationale: str(pick(r, "rationale", 9)),
    rebuttalText: str(pick(r, "rebuttal_text", 10)),
    rebutted: Boolean(pick(r, "rebutted", 11)),
    evidenceUrl: str(pick(r, "evidence_url", 12)),
    evidenceSnapshot: str(pick(r, "evidence_snapshot", 13)),
    rebuttalUrl: str(pick(r, "rebuttal_url", 14)),
    rebuttalSnapshot: str(pick(r, "rebuttal_snapshot", 15)),
    paidWei: str(pick(r, "paid_wei", 16), "0"),
    rebuttalDeadline: str(pick(r, "rebuttal_deadline", 17), "0"),
    rebuttalWaived: Boolean(pick(r, "rebuttal_waived", 18)),
  };
}

export async function getRebuttalWindow(incidentId: number): Promise<RebuttalWindow> {
  const r: any = await readClient().readContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "get_rebuttal_window",
    args: [incidentId],
  });
  return {
    deadline: str(pick(r, "deadline", 0), "0"),
    waived: Boolean(pick(r, "waived", 1)),
    reviewed: Boolean(pick(r, "reviewed", 2)),
    pendingRebuttal: Boolean(pick(r, "pending_rebuttal", 3)),
    canAccrue: Boolean(pick(r, "can_accrue", 4)),
  };
}

export async function isReporterAuthorized(agreementId: number, reporter: string): Promise<boolean> {
  const r: any = await readClient().readContract({
    address: CONTRACT_ADDRESS as Hex,
    functionName: "is_reporter_authorized",
    args: [agreementId, reporter.trim()],
  });
  return Boolean(r);
}

export async function getLedger(agreementId: number): Promise<Ledger | null> {
  const r: any = await readClient().readContract({ address: CONTRACT_ADDRESS as Hex, functionName: "get_ledger", args: [agreementId] });
  const raw = String(r ?? "");
  if (!raw) return null;
  // uptime || tier || cumulative || breach/incident || owed || paid || bond || severity || cause
  const p = raw.split("||");
  const [breachInc, incCount] = (p[3] || "0/0").split("/");
  return {
    uptimeScore: num(p[0]),
    tier: num(p[1]),
    cumulativeBreachMinutes: num(p[2]),
    breachIncidents: num(breachInc),
    incidentCount: num(incCount),
    owedCreditsWei: p[4] || "0",
    paidCreditsWei: p[5] || "0",
    bond: p[6] || "0",
    lastSeverity: p[7] || "",
    lastCause: p[8] || "",
  };
}

export async function getCounts(): Promise<Counts> {
  const r: any = await readClient().readContract({ address: CONTRACT_ADDRESS as Hex, functionName: "get_counts", args: [] });
  // next_agreement_id || next_incident_id || assessed || breach || claimed || total_credited_wei
  const p = String(r ?? "").split("||");
  return {
    nextAgreementId: num(p[0]),
    nextIncidentId: num(p[1]),
    assessedCount: num(p[2]),
    breachCount: num(p[3]),
    claimedCount: num(p[4]),
    totalCreditedWei: p[5] || "0",
  };
}

// ---- list helpers ---------------------------------------------------------

export async function listAgreements(maxRows = 60): Promise<AgreementRow[]> {
  const { nextAgreementId } = await getCounts();
  if (nextAgreementId === 0) return [];
  const ids: number[] = [];
  for (let i = nextAgreementId - 1; i >= 0 && i >= nextAgreementId - maxRows; i--) ids.push(i);
  const rows = await Promise.all(
    ids.map(async (id) => {
      try {
        const a = await getAgreement(id);
        return { id, ...a };
      } catch {
        return null;
      }
    })
  );
  return rows.filter((r): r is AgreementRow => r !== null);
}

export async function listIncidents(maxRows = 80): Promise<IncidentRow[]> {
  const { nextIncidentId } = await getCounts();
  if (nextIncidentId === 0) return [];
  const ids: number[] = [];
  for (let i = nextIncidentId - 1; i >= 0 && i >= nextIncidentId - maxRows; i--) ids.push(i);
  const rows = await Promise.all(
    ids.map(async (id) => {
      try {
        const inc = await getIncident(id);
        return { id, ...inc };
      } catch {
        return null;
      }
    })
  );
  return rows.filter((r): r is IncidentRow => r !== null);
}
