import { useEffect, useMemo, useState, useCallback } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount } from "wagmi";
import { parseEther, formatEther } from "viem";
import {
  ShieldCheck,
  Broadcast,
  Gauge,
  Coins,
  WarningOctagon,
  Waveform,
  ArrowsClockwise,
  PaperPlaneTilt,
  Plus,
  ArrowUUpLeft,
  SealCheck,
  Heartbeat,
  Clock,
  X,
  ChartBar,
  PulseIcon,
  Stack,
  CaretRight,
} from "@phosphor-icons/react";
import {
  enrolProvider,
  authorizeReporter,
  topUpBond,
  reportIncident,
  assessIncident,
  accrueCredit,
  waiveRebuttalWindow,
  providerRebuttal,
  reviewRebuttal,
  claimIncidentCredit,
  closeAgreement,
  getAgreement,
  getIncident,
  getLedger,
  getCounts,
  listAgreements,
  listIncidents,
  INC_SUBMITTED,
  INC_ASSESSED,
  INC_ACCRUED,
  INC_CLAIMED,
  INC_DISMISSED,
  AG_ACTIVE,
  AgreementView,
  AgreementRow,
  IncidentView,
  IncidentRow,
  Ledger,
  Counts,
} from "./contractService";
import { CONTRACT_ADDRESS } from "./chain";
import { Backdrop } from "./Backdrop";

type Hex = `0x${string}`;

const INC_STATUS_LABEL = ["REPORTED", "MEASURED", "CREDITED", "CLAIMED", "DISMISSED"];
const AG_STATUS_LABEL = ["ACTIVE", "CLOSED"];

type DrawerMode = "enrol" | "report" | "incident" | null;

function shortAddr(a: string): string {
  return a && a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a || "—";
}
function gen(wei: string): string {
  try {
    const v = formatEther(BigInt(wei || "0"));
    const n = Number(v);
    return Number.isFinite(n) ? (Math.round(n * 10000) / 10000).toString() : v;
  } catch {
    return "0";
  }
}
function toNum(wei: string): number {
  try {
    return Number(formatEther(BigInt(wei || "0")));
  } catch {
    return 0;
  }
}
function remainingWei(total: string, paid: string): string {
  try {
    const due = BigInt(total || "0") - BigInt(paid || "0");
    return (due > 0n ? due : 0n).toString();
  } catch {
    return "0";
  }
}
// Severity drives the band colour. MET = met SLA, escalating to a hard breach.
function sevTone(sev: string): "met" | "minor" | "major" | "pending" {
  switch (sev) {
    case "MET":
      return "met";
    case "MINOR":
      return "minor";
    case "MAJOR":
    case "SEVERE":
      return "major";
    default:
      return "pending";
  }
}
function statusTone(status: number, rebutted: boolean): string {
  if (rebutted) return "rebutted";
  return ["reported", "measured", "credited", "claimed", "dismissed"][status] || "reported";
}
// Bond health from the share of the bond already drained into owed + paid credits.
function bondDrain(ag: AgreementView | AgreementRow): { pct: number; tone: "met" | "minor" | "major" } {
  const bond = toNum(ag.bond);
  const owed = toNum(ag.owedCreditsWei);
  const paid = toNum(ag.paidCreditsWei);
  const total = Math.max(bond + paid, 0.0000001);
  const drained = total > 0 ? ((paid + Math.min(owed, bond)) / total) * 100 : 0;
  const tone = drained > 66 ? "major" : drained > 33 ? "minor" : "met";
  return { pct: drained, tone };
}

// Bespoke Pactwatch mark: a heartbeat shield. A contract/shield outline with an
// ECG uptime line crossing it, one beat dipping into a red breach notch.
function PactMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="pw-grad" x1="8" y1="4" x2="32" y2="36" gradientUnits="userSpaceOnUse">
          <stop stopColor="#5b8cff" />
          <stop offset="1" stopColor="#43e0a0" />
        </linearGradient>
      </defs>
      <path
        d="M20 4 L33 9 V20 C33 28.5 27.4 33.6 20 36 C12.6 33.6 7 28.5 7 20 V9 Z"
        fill="rgba(91,140,255,0.10)"
        stroke="url(#pw-grad)"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M9 21 H15 L17.4 15.5 L20.6 26 L23 18.5 L24.6 21 H31"
        stroke="url(#pw-grad)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <circle cx="20.6" cy="26" r="2" fill="#ff5c7a" />
    </svg>
  );
}

// Bond gauge: stacked bar of remaining (green) / owed (amber) / paid (red).
// The gauge "drains" green -> amber -> red as credits eat into the bond.
function BondGauge({ ag }: { ag: AgreementView }) {
  const bond = toNum(ag.bond);
  const owed = toNum(ag.owedCreditsWei);
  const paid = toNum(ag.paidCreditsWei);
  const total = Math.max(bond + paid, 0.0000001);
  const remaining = Math.max(bond - owed, 0);
  const pRemain = (remaining / total) * 100;
  const pOwed = (Math.min(owed, bond) / total) * 100;
  const pPaid = (paid / total) * 100;
  const { pct: drained, tone } = bondDrain(ag);
  return (
    <div className="gauge" aria-label={`Bond ${gen(ag.bond)} GEN, ${gen(ag.owedCreditsWei)} owed, ${gen(ag.paidCreditsWei)} paid, ${drained.toFixed(0)}% drained`}>
      <div className="gauge__bar">
        <span className="gauge__seg seg--remain" style={{ width: `${pRemain}%` }} />
        <span className="gauge__seg seg--owed" style={{ width: `${pOwed}%` }} />
        <span className="gauge__seg seg--paid" style={{ width: `${pPaid}%` }} />
      </div>
      <div className="gauge__legend">
        <span className={`tag tag--${tone}`}>bond {gen(ag.bond)} GEN</span>
        <span className="leg"><span className="dot dot--remain" /> remaining {gen(String(BigInt(ag.bond || "0")))}</span>
        <span className="leg"><span className="dot dot--owed" /> owed {gen(ag.owedCreditsWei)}</span>
        <span className="leg"><span className="dot dot--paid" /> paid {gen(ag.paidCreditsWei)}</span>
      </div>
    </div>
  );
}

// Downtime history: a bar series of breach minutes per incident over time
// (oldest -> newest). Honest to data — only measured incidents carry minutes.
function DowntimeHistory({ items }: { items: IncidentRow[] }) {
  // chronological by id (ascending == oldest first)
  const series = useMemo(() => [...items].sort((a, b) => a.id - b.id), [items]);
  const max = useMemo(() => Math.max(1, ...series.map((i) => i.breachMinutes || 0)), [series]);
  if (series.length === 0) {
    return <p className="panel__empty mono">no incidents on this window yet</p>;
  }
  return (
    <div className="spark" role="img" aria-label={`Downtime history across ${series.length} incidents, peak ${max} breach minutes`}>
      <div className="spark__bars">
        {series.map((i) => {
          const tone = sevTone(i.severity);
          const h = i.breachMinutes > 0 ? Math.max(6, (i.breachMinutes / max) * 100) : 3;
          return (
            <span
              key={i.id}
              className={`spark__bar spark__bar--${tone}`}
              style={{ height: `${h}%` }}
              title={`inc/${String(i.id).padStart(3, "0")} · ${i.breachMinutes}m`}
            />
          );
        })}
      </div>
      <div className="spark__axis mono">
        <span>oldest</span>
        <span className="faint">peak {max}m</span>
        <span>newest</span>
      </div>
    </div>
  );
}

export function App() {
  const { address, isConnected } = useAccount();
  const acct = address as Hex | undefined;

  const [agreements, setAgreements] = useState<AgreementRow[]>([]);
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [counts, setCounts] = useState<Counts>({
    nextAgreementId: 0,
    nextIncidentId: 0,
    assessedCount: 0,
    breachCount: 0,
    claimedCount: 0,
    totalCreditedWei: "0",
  });

  const [selAgId, setSelAgId] = useState<number | null>(null);
  const [selAg, setSelAg] = useState<AgreementView | null>(null);
  const [ledger, setLedger] = useState<Ledger | null>(null);

  const [selIncId, setSelIncId] = useState<number | null>(null);
  const [selInc, setSelInc] = useState<IncidentView | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [netErr, setNetErr] = useState(false);
  const [loading, setLoading] = useState(true);

  // The right-side drawer overlays the dashboard. One mode at a time.
  const [drawer, setDrawer] = useState<DrawerMode>(null);
  const [navOpen, setNavOpen] = useState(false); // mobile sidebar toggle

  // enrol form
  const [service, setService] = useState("");
  const [slaTerms, setSlaTerms] = useState("");
  const [creditRate, setCreditRate] = useState("1000000000000000"); // 0.001 GEN per breach-minute
  const [bondAmt, setBondAmt] = useState("1");
  const [evidenceOrigin, setEvidenceOrigin] = useState("");
  // agreement actions
  const [topUp, setTopUp] = useState("");
  const [reporterAddr, setReporterAddr] = useState("");
  const [incidentEvidenceUrl, setIncidentEvidenceUrl] = useState("");
  const [incidentLogs, setIncidentLogs] = useState("");
  // incident actions
  const [rebuttalUrl, setRebuttalUrl] = useState("");
  const [rebuttal, setRebuttal] = useState("");

  const refreshAll = useCallback(async () => {
    if (typeof document !== "undefined" && document.hidden) return;
    try {
      const [c, ags, incs] = await Promise.all([getCounts(), listAgreements(60), listIncidents(80)]);
      setCounts(c);
      setAgreements(ags);
      setIncidents(incs);
      setSelAgId((curAg) => {
        if (curAg != null) {
          getAgreement(curAg).then(setSelAg).catch(() => {});
          getLedger(curAg).then(setLedger).catch(() => {});
        }
        return curAg;
      });
      setSelIncId((curInc) => {
        if (curInc != null) getIncident(curInc).then(setSelInc).catch(() => {});
        return curInc;
      });
      setNetErr(false);
    } catch {
      setNetErr(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
    const t = setInterval(refreshAll, 12000);
    const onVis = () => {
      if (!document.hidden) refreshAll();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [refreshAll]);

  // Escape closes the drawer for keyboard users.
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDrawer();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawer]);

  async function pickAgreement(id: number) {
    setSelAgId(id);
    setNavOpen(false);
    try {
      setSelAg(await getAgreement(id));
      setLedger(await getLedger(id));
    } catch {
      setSelAg(null);
      setLedger(null);
    }
  }
  function pickAll() {
    setSelAgId(null);
    setSelAg(null);
    setLedger(null);
    setNavOpen(false);
  }
  async function pickIncident(id: number) {
    setSelIncId(id);
    setDrawer("incident");
    try {
      const inc = await getIncident(id);
      setSelInc(inc);
      // surface the owning agreement so its bond gauge is in view
      if (inc.agreementId !== selAgId) pickAgreement(inc.agreementId);
    } catch {
      setSelInc(null);
    }
  }
  function openEnrol() {
    setDrawer("enrol");
    setSelIncId(null);
    setSelInc(null);
  }
  function openReport() {
    if (selAgId == null) return;
    setDrawer("report");
    setSelIncId(null);
    setSelInc(null);
  }
  function closeDrawer() {
    setDrawer(null);
  }

  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setNote("");
    try {
      return await fn();
    } catch (e) {
      setNote(String((e as Error).message || e).slice(0, 240));
      return undefined;
    } finally {
      setBusy(null);
      refreshAll();
    }
  }

  // ---- handlers -----------------------------------------------------------
  async function onEnrol() {
    if (!acct) return setNote("Connect a wallet to enrol an agreement.");
    if (service.trim().length < 2) return setNote("Service name is required.");
    if (slaTerms.trim().length < 30) return setNote("SLA terms must be at least 30 characters.");
    let rate: bigint;
    try {
      rate = BigInt(creditRate.trim());
    } catch {
      return setNote("credit_rate_wei must be an integer in wei.");
    }
    if (rate <= 0n) return setNote("credit_rate_wei must be > 0.");
    if (!(Number(bondAmt) > 0)) return setNote("Performance bond (GEN) must be > 0.");
    if (!evidenceOrigin.trim().toLowerCase().startsWith("https://")) {
      return setNote("Evidence origin must be an HTTPS URL.");
    }
    const id = await run("Enrolling agreement, staking the bond", () =>
      enrolProvider(acct, service, slaTerms, rate, parseEther(bondAmt.trim()), evidenceOrigin)
    );
    if (id != null && id >= 0) {
      setService("");
      setSlaTerms("");
      setEvidenceOrigin("");
      closeDrawer();
      pickAgreement(id);
    }
  }
  async function onAuthorizeReporter(authorized: boolean) {
    if (!acct || selAgId == null) return;
    if (reporterAddr.trim().length !== 42 || !reporterAddr.trim().toLowerCase().startsWith("0x")) {
      return setNote("Reporter wallet must be a 42-character 0x address.");
    }
    await run(authorized ? "Authorizing reporter" : "Revoking reporter", () =>
      authorizeReporter(acct, selAgId, reporterAddr, authorized)
    );
    setReporterAddr("");
  }
  async function onTopUp() {
    if (!acct || selAgId == null) return;
    if (!(Number(topUp) > 0)) return setNote("Top-up amount (GEN) must be > 0.");
    await run("Topping up the bond", () => topUpBond(acct, selAgId, parseEther(topUp.trim())));
    setTopUp("");
  }
  async function onReport() {
    if (!acct || selAgId == null) return;
    if (!incidentEvidenceUrl.trim().toLowerCase().startsWith("https://")) {
      return setNote("Incident evidence must be an HTTPS URL.");
    }
    if (incidentLogs.trim().length < 20) return setNote("Incident note must be at least 20 characters.");
    const id = await run("Appending verified evidence to the stream", () =>
      reportIncident(acct, selAgId, incidentEvidenceUrl, incidentLogs)
    );
    setIncidentEvidenceUrl("");
    setIncidentLogs("");
    if (id != null && id >= 0) pickIncident(id);
  }
  async function onClose() {
    if (!acct || selAgId == null) return;
    await run("Closing the agreement", () => closeAgreement(acct, selAgId));
  }
  async function onAssess() {
    if (!acct || selIncId == null) return;
    await run("The desk is measuring the breach", () => assessIncident(acct, selIncId));
  }
  async function onAccrue() {
    if (!acct || selIncId == null) return;
    await run("Accruing the service credit", () => accrueCredit(acct, selIncId));
  }
  async function onWaiveRebuttalWindow() {
    if (!acct || selIncId == null) return;
    await run("Waiving the rebuttal window", () => waiveRebuttalWindow(acct, selIncId));
  }
  async function onRebuttal() {
    if (!acct || selIncId == null) return;
    if (!rebuttalUrl.trim().toLowerCase().startsWith("https://")) {
      return setNote("Rebuttal evidence must be an HTTPS URL.");
    }
    if (rebuttal.trim().length < 20) return setNote("Rebuttal evidence must be at least 20 characters.");
    await run("Filing the provider rebuttal", () => providerRebuttal(acct, selIncId, rebuttalUrl, rebuttal));
    setRebuttalUrl("");
    setRebuttal("");
  }
  async function onReview() {
    if (!acct || selIncId == null) return;
    await run("Re-checking the rebuttal", () => reviewRebuttal(acct, selIncId));
  }
  async function onClaim() {
    if (!acct || selIncId == null) return;
    await run("Claiming the credit from the bond", () => claimIncidentCredit(acct, selIncId));
  }

  const streamIncidents = useMemo(
    () => (selAgId == null ? incidents : incidents.filter((i) => i.agreementId === selAgId)),
    [incidents, selAgId]
  );

  const maxBreach = useMemo(
    () => Math.max(60, ...streamIncidents.map((i) => i.breachMinutes || 0)),
    [streamIncidents]
  );
  const totalBreachMinutes = useMemo(
    () => incidents.reduce((s, i) => s + (i.breachMinutes || 0), 0),
    [incidents]
  );
  const bondLocked = useMemo(
    () => agreements.reduce((s, a) => s + toNum(a.bond), 0),
    [agreements]
  );
  const openGlobal = useMemo(
    () =>
      incidents.filter(
        (i) => i.status === INC_SUBMITTED || i.status === INC_ASSESSED || i.status === INC_ACCRUED
      ).length,
    [incidents]
  );

  // Per-scope status board derived from the current incident stream.
  const board = useMemo(() => {
    const open = streamIncidents.filter(
      (i) => i.status === INC_SUBMITTED || i.status === INC_ASSESSED || i.status === INC_ACCRUED
    ).length;
    const breaches = streamIncidents.filter(
      (i) => i.status >= INC_ASSESSED && i.breachMinutes > 0 && i.status !== INC_DISMISSED
    ).length;
    return { open, breaches };
  }, [streamIncidents]);

  // ROOT-CAUSE BREAKDOWN — tally incidents by their ruled root-cause label.
  // Honest to data: only incidents the desk has labelled appear here.
  const rootCauses = useMemo(() => {
    const tally = new Map<string, number>();
    for (const i of streamIncidents) {
      const label = (i.rootCause || "").trim();
      if (!label) continue;
      tally.set(label, (tally.get(label) || 0) + 1);
    }
    const rows = [...tally.entries()].map(([label, n]) => ({ label, n }));
    rows.sort((a, b) => b.n - a.n);
    const total = rows.reduce((s, r) => s + r.n, 0);
    return { rows, total };
  }, [streamIncidents]);

  // Global KPI monitor tiles in the command header.
  const kpis = [
    { icon: <ShieldCheck size={16} weight="duotone" />, cap: "agreements", val: String(counts.nextAgreementId), tone: "" },
    { icon: <Broadcast size={16} weight="duotone" />, cap: "open incidents", val: String(openGlobal), tone: openGlobal > 0 ? "warn" : "" },
    { icon: <Clock size={16} weight="duotone" />, cap: "breach minutes", val: totalBreachMinutes.toLocaleString(), tone: totalBreachMinutes > 0 ? "breach" : "" },
    { icon: <Coins size={16} weight="duotone" />, cap: "bond locked", val: `${Math.round(bondLocked * 100) / 100}`, tone: "up" },
  ];

  const isProvider = !!selAg && !!acct && selAg.provider.toLowerCase() === acct.toLowerCase();

  // ---- drawer body --------------------------------------------------------
  function renderEnrol() {
    return (
      <div className="drawer__body form">
        <label className="field">
          <span>Service name</span>
          <input value={service} onChange={(e) => setService(e.target.value)} placeholder="provider · service name" />
        </label>
        <label className="field">
          <span>SLA terms (≥ 30 characters — uptime target + credit schedule)</span>
          <textarea
            value={slaTerms}
            onChange={(e) => setSlaTerms(e.target.value)}
            placeholder="e.g. 99.9% monthly uptime; credit 0.001 GEN per breach-minute; measured 00:00–24:00 UTC."
          />
        </label>
        <label className="field">
          <span>Official evidence origin (HTTPS)</span>
          <input
            value={evidenceOrigin}
            onChange={(e) => setEvidenceOrigin(e.target.value)}
            placeholder="https://status.example.com"
          />
        </label>
        <div className="field-row">
          <label className="field">
            <span>Credit rate (wei / breach-min)</span>
            <input value={creditRate} onChange={(e) => setCreditRate(e.target.value)} inputMode="numeric" />
          </label>
          <label className="field">
            <span>Performance bond (GEN)</span>
            <input value={bondAmt} onChange={(e) => setBondAmt(e.target.value)} inputMode="decimal" />
          </label>
        </div>
        <p className="hint">
          The provider commits to an official evidence domain and explicitly authorizes reporter wallets. Validators
          fetch incident evidence from that domain before any credit can accrue.
        </p>
        <button className="btn btn--primary full" disabled={!isConnected || !!busy} onClick={onEnrol}>
          <PaperPlaneTilt size={18} weight="bold" /> Enrol agreement
        </button>
        {!isConnected && <p className="muted">Connect a wallet to enrol.</p>}
      </div>
    );
  }

  function renderReport() {
    return (
      <div className="drawer__body form">
        <p className="hint">
          Appending to <b className="mono">ag/{String(selAgId).padStart(3, "0")}</b>
          {selAg ? ` · ${selAg.service || "untitled"}` : ""}. Validators fetch the evidence URL independently and
          use the note only as context.
        </p>
        <label className="field">
          <span>Incident evidence URL</span>
          <input
            value={incidentEvidenceUrl}
            onChange={(e) => setIncidentEvidenceUrl(e.target.value)}
            placeholder={`${selAg?.evidenceOrigin || "https://status.example.com"}/incidents/2026-07-02`}
          />
        </label>
        <label className="field">
          <span>Reporter note (≥ 20 characters)</span>
          <textarea
            value={incidentLogs}
            onChange={(e) => setIncidentLogs(e.target.value)}
            placeholder="Expected incident window and customer impact. The fetched source remains authoritative."
          />
        </label>
        <button className="btn btn--primary full" disabled={!isConnected || !!busy} onClick={onReport}>
          <Broadcast size={18} weight="bold" /> Report incident
        </button>

        {selAg && selAg.status === AG_ACTIVE && (
          <>
            <div className="block">
              <span className="block__cap">Top up the performance bond</span>
              <div className="topup">
                <input
                  value={topUp}
                  onChange={(e) => setTopUp(e.target.value)}
                  placeholder="amount GEN"
                  inputMode="decimal"
                  aria-label="Top up bond amount in GEN"
                />
                <button className="btn btn--ghost btn--sm" disabled={!isConnected || !!busy} onClick={onTopUp}>
                  Top up bond
                </button>
              </div>
            </div>
            {isProvider && (
              <div className="block">
                <span className="block__cap">Authorize a consumer wallet</span>
                <input
                  value={reporterAddr}
                  onChange={(e) => setReporterAddr(e.target.value)}
                  placeholder="0x reporter wallet"
                />
                <div className="field-row">
                  <button className="btn btn--primary btn--sm" disabled={!!busy} onClick={() => onAuthorizeReporter(true)}>
                    Authorize
                  </button>
                  <button className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => onAuthorizeReporter(false)}>
                    Revoke
                  </button>
                </div>
                <p className="hint">{selAg.authorizedReporterCount} authorized reporter(s).</p>
              </div>
            )}
          </>
        )}
        {!isConnected && <p className="muted">Connect a wallet to report.</p>}
      </div>
    );
  }

  function renderIncident() {
    if (!selInc || selIncId == null) {
      return (
        <div className="drawer__body placeholder">
          <span className="placeholder__icon">
            <Waveform size={38} weight="duotone" />
          </span>
          <h3>Loading incident…</h3>
        </div>
      );
    }
    const sev = sevTone(selInc.severity);
    const fillPct = selInc.status >= INC_ASSESSED ? Math.max(3, Math.min(100, (selInc.breachMinutes / maxBreach) * 100)) : 0;
    return (
      <div className={`drawer__body detail det--${statusTone(selInc.status, selInc.rebutted)}`}>
        <div className="detail__hero">
          <b className="mono">{selInc.breachMinutes}</b>
          <span>breach minutes ruled by the desk</span>
        </div>
        <div className={`band band--${sev} band--lg`} aria-hidden="true">
          <span style={{ width: `${fillPct}%` }} />
        </div>

        <div className="detail__grid">
          <div>
            <span>Severity</span>
            <b className={`mono sev-${sev}`}>{selInc.severity || "PENDING"}</b>
          </div>
          <div>
            <span>Root cause</span>
            <b className="mono">{selInc.rootCause || "—"}</b>
          </div>
          <div>
            <span>Confidence</span>
            <b className="mono">{selInc.confidence}%</b>
          </div>
          <div>
            <span>Credit</span>
            <b className="mono hot">{gen(selInc.creditWei)} GEN</b>
          </div>
          <div>
            <span>Paid</span>
            <b className="mono">{gen(selInc.paidWei)} GEN</b>
          </div>
        </div>
        <div className="detail__stage">
          <span className="mono faint">on ag/{String(selInc.agreementId).padStart(3, "0")}</span>
          <span className="mono faint">reporter {shortAddr(selInc.reporter)}</span>
        </div>

        {selInc.logsText && (
          <div className="block">
            <span className="block__cap">Reporter note</span>
            <p>{selInc.logsText}</p>
          </div>
        )}
        {selInc.evidenceUrl && (
          <div className="block">
            <span className="block__cap">Validator-fetched evidence</span>
            <p><a href={selInc.evidenceUrl} target="_blank" rel="noreferrer">{selInc.evidenceUrl}</a></p>
            {selInc.evidenceSnapshot && <p className="mono faint">{selInc.evidenceSnapshot}</p>}
          </div>
        )}
        {selInc.rationale && (
          <div className="block block--rationale">
            <span className="block__cap">Desk rationale</span>
            <p>{selInc.rationale}</p>
          </div>
        )}
        {selInc.rebuttalText && (
          <div className="block block--rebuttal">
            <span className="block__cap">Provider rebuttal{selInc.rebutted ? " · re-checked" : ""}</span>
            {selInc.rebuttalUrl && (
              <p><a href={selInc.rebuttalUrl} target="_blank" rel="noreferrer">{selInc.rebuttalUrl}</a></p>
            )}
            <p>{selInc.rebuttalText}</p>
          </div>
        )}

        {/* REPORTED -> measure */}
        {selInc.status === INC_SUBMITTED && (
          <button className="btn btn--primary full" disabled={!isConnected || !!busy} onClick={onAssess}>
            <Gauge size={18} weight="bold" /> Measure breach
          </button>
        )}

        {/* MEASURED -> accrue / rebuttal / review */}
        {selInc.status === INC_ASSESSED && (
          <>
            <div className="block block--rebuttal">
              <span className="block__cap">Rebuttal / challenge window</span>
              <p className="muted">
                Credit accrual is locked until the provider files and reviews a rebuttal, explicitly waives the
                window, or the on-chain deadline passes.
              </p>
              <p className="mono faint">
                deadline {selInc.rebuttalDeadline && selInc.rebuttalDeadline !== "0" ? selInc.rebuttalDeadline : "waived / expired"}
                {selInc.rebuttalWaived ? " · waived" : ""}
                {selInc.rebutted ? " · reviewed" : ""}
              </p>
              {isProvider && !selInc.rebutted && !selInc.rebuttalWaived && selInc.rebuttalText.trim().length < 20 && (
                <button className="btn btn--ghost full" disabled={!isConnected || !!busy} onClick={onWaiveRebuttalWindow}>
                  <Clock size={18} weight="bold" /> Waive rebuttal window
                </button>
              )}
            </div>
            <button className="btn btn--primary full" disabled={!isConnected || !!busy} onClick={onAccrue}>
              <Coins size={18} weight="bold" /> Accrue credit
            </button>
            {selInc.rebuttalText.trim().length >= 20 && !selInc.rebutted && (
              <button className="btn btn--ghost full" disabled={!isConnected || !!busy} onClick={onReview}>
                <ArrowsClockwise size={18} weight="bold" /> Re-check rebuttal
              </button>
            )}
            {!selInc.rebutted && (
              <div className="block">
                <label className="field">
                  <span>Rebuttal evidence URL</span>
                  <input
                    value={rebuttalUrl}
                    onChange={(e) => setRebuttalUrl(e.target.value)}
                    placeholder={`${selAg?.evidenceOrigin || "https://status.example.com"}/maintenance/window`}
                  />
                </label>
                <label className="field">
                  <span>File a rebuttal (≥ 20 characters — provider only)</span>
                  <textarea
                    value={rebuttal}
                    onChange={(e) => setRebuttal(e.target.value)}
                    placeholder="Status-page proof, scheduled maintenance window, or force-majeure exclusion…"
                  />
                </label>
                <button className="btn btn--warn full" disabled={!isConnected || !!busy} onClick={onRebuttal}>
                  <ArrowUUpLeft size={18} weight="bold" /> File rebuttal
                </button>
                {!isProvider && <p className="hint">Only the provider on this agreement can file a rebuttal.</p>}
              </div>
            )}
          </>
        )}

        {/* CREDITED -> claim */}
        {selInc.status === INC_ACCRUED && (
          <button className="btn btn--primary full" disabled={!isConnected || !!busy} onClick={onClaim}>
            <Coins size={18} weight="bold" /> Claim outstanding credit ({gen(remainingWei(selInc.creditWei, selInc.paidWei))} GEN)
          </button>
        )}

        {selInc.status === INC_CLAIMED && (
          <p className="muted">
            <SealCheck size={16} weight="fill" /> Claimed. {gen(selInc.paidWei)} GEN released to the reporter.
          </p>
        )}
        {selInc.status === INC_DISMISSED && (
          <p className="muted">
            <SealCheck size={16} weight="fill" /> Dismissed. The SLA was met, no credit accrued.
          </p>
        )}
      </div>
    );
  }

  const drawerTitle =
    drawer === "enrol"
      ? "Enrol agreement"
      : drawer === "report"
      ? "Report incident"
      : selIncId != null
      ? `inc/${String(selIncId).padStart(3, "0")}`
      : "Inspector";

  return (
    <div className="noc">
      {/* ---------- command header ---------- */}
      <header className="cmd">
        <Backdrop className="cmd__bg" />
        <div className="cmd__inner">
          <div className="cmd__brand">
            <span className="brand__mark" aria-hidden="true">
              <PactMark size={26} />
            </span>
            <span className="brand__text">
              <span className="brand__name">Pactwatch</span>
              <span className="brand__sub">SLA breach desk · NOC</span>
            </span>
          </div>

          <div className="cmd__kpis" role="group" aria-label="Global desk metrics">
            {kpis.map((k) => (
              <div className={`kpi ${k.tone ? `kpi--${k.tone}` : ""}`} key={k.cap}>
                <span className="kpi__icon">{k.icon}</span>
                <span className="kpi__body">
                  <span className="kpi__val mono">{k.val}</span>
                  <span className="kpi__cap">{k.cap}</span>
                </span>
              </div>
            ))}
          </div>

          <div className="cmd__right">
            <span className={`pulse ${netErr ? "off" : ""}`} aria-label={netErr ? "studionet reconnecting" : "studionet live"}>
              <i /> {netErr ? "reconnecting" : "live"}
            </span>
            <ConnectButton showBalance={false} chainStatus="none" accountStatus="address" />
          </div>
        </div>
      </header>

      {netErr && (
        <div className="banner" role="alert">
          <WarningOctagon size={16} weight="fill" /> Network trouble reaching studionet. Retrying the read loop…
        </div>
      )}

      {/* ---------- NOC body: sidebar + dashboard ---------- */}
      <div className={`noc__body ${navOpen ? "nav-open" : ""}`}>
        {/* ----- LEFT: agreement monitors ----- */}
        <nav className="rail" aria-label="Service agreements">
          <div className="rail__head">
            <span className="eyebrow">
              <ShieldCheck size={14} weight="bold" /> Monitors
            </span>
            <button className="btn btn--primary btn--sm" onClick={openEnrol}>
              <Plus size={15} weight="bold" /> Enrol
            </button>
          </div>

          <div className="rail__list">
            <button
              className={`mon mon--all ${selAgId == null ? "is-on" : ""}`}
              onClick={pickAll}
              aria-pressed={selAgId == null}
            >
              <span className="mon__name">All incidents</span>
              <span className="mon__meta mono">{incidents.length} on stream</span>
            </button>

            {agreements.length === 0 ? (
              <p className="rail__empty mono">{loading ? "loading agreements…" : "no agreements yet — enrol one to open the desk"}</p>
            ) : (
              agreements.map((a) => {
                const drain = bondDrain(a);
                return (
                  <button
                    key={a.id}
                    className={`mon ${selAgId === a.id ? "is-on" : ""}`}
                    onClick={() => pickAgreement(a.id)}
                    aria-pressed={selAgId === a.id}
                    aria-label={`Agreement ${a.id}, ${a.service || "untitled"}, uptime ${(a.uptimeScore / 10).toFixed(1)} percent, tier ${a.tier}, bond ${drain.pct.toFixed(0)} percent drained`}
                  >
                    <span className="mon__top">
                      <span className="mon__id mono">ag/{String(a.id).padStart(3, "0")}</span>
                      <span className={`pip pip--${drain.tone}`} aria-hidden="true" title={`bond ${drain.pct.toFixed(0)}% drained`} />
                    </span>
                    <span className="mon__name">{a.service || "untitled"}</span>
                    <span className="mon__meta">
                      <span className="up mono">{(a.uptimeScore / 10).toFixed(1)}%</span>
                      <span className="faint mono">{shortAddr(a.provider)}</span>
                      <span className="faint mono">tier {a.tier}</span>
                      <span className="faint mono">{AG_STATUS_LABEL[a.status] || a.status}</span>
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="rail__foot">
            <span className="mono faint">contract {shortAddr(CONTRACT_ADDRESS)}</span>
          </div>
        </nav>

        {/* ----- CENTER: dashboard deck ----- */}
        <main className="deck" aria-label="Operations dashboard">
          {/* mobile control to reveal the monitor rail */}
          <button className="rail-toggle" onClick={() => setNavOpen((v) => !v)} aria-expanded={navOpen}>
            <Stack size={16} weight="bold" /> {navOpen ? "Hide monitors" : "Monitors"}
          </button>

          {/* dashboard scope header */}
          <div className="deck__head">
            <div>
              <span className="eyebrow">
                <Gauge size={14} weight="bold" />{" "}
                {selAgId == null ? "All agreements" : `ag/${String(selAgId).padStart(3, "0")} · ${AG_STATUS_LABEL[selAg?.status ?? 0] || ""}`}
              </span>
              <h1 className="deck__title">{selAg && selAgId != null ? selAg.service || "untitled service" : "Watching the whole desk"}</h1>
            </div>
            {selAg && selAgId != null && (
              <div className="deck__metrics">
                <div className="metric">
                  <span className="metric__cap">uptime</span>
                  <b className="metric__val up">{(selAg.uptimeScore / 10).toFixed(1)}%</b>
                </div>
                <div className="metric">
                  <span className="metric__cap">downtime</span>
                  <b className="metric__val">{selAg.cumulativeBreachMinutes}m</b>
                </div>
                <div className="metric">
                  <span className="metric__cap">tier</span>
                  <b className="metric__val">{selAg.tier}</b>
                </div>
              </div>
            )}
          </div>

          {/* status tiles */}
          <div className="status-row" role="group" aria-label="Status board">
            <div className="stat-tile">
              <span className="stat-tile__cap">open incidents</span>
              <b className="stat-tile__val mono">{board.open}</b>
            </div>
            <div className="stat-tile stat-tile--owed">
              <span className="stat-tile__cap">credits owed</span>
              <b className="stat-tile__val mono">{selAg ? gen(selAg.owedCreditsWei) : "—"}</b>
            </div>
            <div className="stat-tile stat-tile--paid">
              <span className="stat-tile__cap">credits paid</span>
              <b className="stat-tile__val mono">{selAg ? gen(selAg.paidCreditsWei) : "—"}</b>
            </div>
            <div className="stat-tile stat-tile--breach">
              <span className="stat-tile__cap">breaches</span>
              <b className="stat-tile__val mono">{selAg ? selAg.breachIncidents : board.breaches}</b>
            </div>
          </div>

          {/* multi-panel grid: gauge + history + root cause */}
          <div className="grid">
            <section className="panel panel--gauge">
              <div className="panel__head">
                <span className="panel__kick">
                  <Coins size={14} weight="bold" /> Bond gauge
                </span>
                {selAg && selAgId != null && selAg.status === AG_ACTIVE && (
                  <button
                    className="btn btn--mini"
                    disabled={!isConnected || !!busy || toNum(selAg.owedCreditsWei) > 0}
                    onClick={onClose}
                    title={toNum(selAg.owedCreditsWei) > 0 ? "Outstanding credits must be claimed first" : "Close the agreement"}
                  >
                    Close agreement
                  </button>
                )}
              </div>
              {selAg && selAgId != null ? (
                <>
                  <BondGauge ag={selAg} />
                  <div className="panel__foot">
                    <span className="mono faint">provider {shortAddr(selAg.provider)}</span>
                    <span className="mono faint">rate {gen(selAg.creditRateWei)} GEN / breach-min</span>
                    <span className="mono faint">{selAg.authorizedReporterCount} authorized reporter(s)</span>
                    {ledger && (
                      <span className="mono faint">
                        breaches {ledger.breachIncidents}/{ledger.incidentCount}
                      </span>
                    )}
                  </div>
                  {selAg.slaTerms && (
                    <details className="terms">
                      <summary>SLA terms</summary>
                      <p>{selAg.slaTerms}</p>
                      <p className="mono faint">evidence origin: {selAg.evidenceOrigin}</p>
                    </details>
                  )}
                  {selAg.status === AG_ACTIVE && (
                    <button className="btn btn--primary btn--sm panel__cta" disabled={!isConnected || !!busy} onClick={openReport}>
                      <Broadcast size={16} weight="bold" /> Report incident
                    </button>
                  )}
                </>
              ) : (
                <p className="panel__empty">
                  Pick an agreement from the monitors to open its draining bond gauge, metrics, and SLA terms.
                </p>
              )}
            </section>

            <section className="panel panel--history">
              <div className="panel__head">
                <span className="panel__kick">
                  <ChartBar size={14} weight="bold" /> Uptime / downtime history
                </span>
                <span className="mono faint">{streamIncidents.length} pts</span>
              </div>
              <DowntimeHistory items={streamIncidents} />
            </section>

            <section className="panel panel--cause">
              <div className="panel__head">
                <span className="panel__kick">
                  <Stack size={14} weight="bold" /> Root-cause breakdown
                </span>
                <span className="mono faint">{rootCauses.total} labelled</span>
              </div>
              {rootCauses.rows.length === 0 ? (
                <p className="panel__empty mono">no root-cause labels ruled yet</p>
              ) : (
                <ul className="cause">
                  {rootCauses.rows.map((r) => {
                    const pct = rootCauses.total > 0 ? (r.n / rootCauses.total) * 100 : 0;
                    return (
                      <li className="cause__row" key={r.label}>
                        <span className="cause__label" title={r.label}>{r.label}</span>
                        <span className="cause__track">
                          <span className="cause__fill" style={{ width: `${pct}%` }} />
                        </span>
                        <span className="cause__n mono">{r.n}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* incident stream timeline */}
          <section className="stream" aria-label="Incident timeline">
            <div className="stream__head">
              <h2 className="stream__title">
                <PulseIcon size={18} weight="bold" /> Incident stream
              </h2>
              <span className="muted mono">
                {selAgId == null ? "all agreements" : `ag/${String(selAgId).padStart(3, "0")}`} · newest first
              </span>
            </div>

            {loading && streamIncidents.length === 0 ? (
              <p className="muted">Reading the incident stream…</p>
            ) : streamIncidents.length === 0 ? (
              <div className="placeholder placeholder--inline">
                <span className="placeholder__icon">
                  <Heartbeat size={38} weight="duotone" />
                </span>
                <h3>No incidents on the stream</h3>
                <p>Append the first incident. The desk reads the logs and rules the minutes.</p>
              </div>
            ) : (
              <ol className="spine">
                {streamIncidents.map((i) => {
                  const tone = sevTone(i.severity);
                  const measured = i.status >= INC_ASSESSED;
                  const bandPct = measured ? Math.max(3, Math.min(100, (i.breachMinutes / maxBreach) * 100)) : 0;
                  return (
                    <li
                      key={i.id}
                      className={`node node--${tone} ${selIncId === i.id ? "is-sel" : ""}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`Incident ${i.id} on agreement ${i.agreementId}, ${i.breachMinutes} breach minutes, status ${
                        INC_STATUS_LABEL[i.status] || i.status
                      }${i.rebutted ? ", rebutted" : ""}`}
                      onClick={() => pickIncident(i.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          pickIncident(i.id);
                        }
                      }}
                    >
                      <span className="node__spine" aria-hidden="true">
                        <i className="node__dot" />
                      </span>
                      <div className="node__card">
                        <div className="node__top">
                          <span className="node__id mono">
                            inc/{String(i.id).padStart(3, "0")} · ag/{String(i.agreementId).padStart(3, "0")}
                          </span>
                          <span className={`pill pill--${statusTone(i.status, i.rebutted)}`}>
                            {i.rebutted ? "REBUTTED" : INC_STATUS_LABEL[i.status] || i.status}
                          </span>
                        </div>
                        <div className="node__minutes">
                          <b className="mono">{i.breachMinutes}</b>
                          <span>breach min</span>
                          {i.severity && <span className={`chip chip--${tone}`}>{i.severity}</span>}
                          {i.rootCause && <span className="chip chip--cause">{i.rootCause}</span>}
                        </div>
                        <div className={`band band--${tone}`} aria-hidden="true">
                          <span style={{ width: `${bandPct}%` }} />
                        </div>
                        <div className="node__foot">
                          <span className="mono faint">reporter {shortAddr(i.reporter)}</span>
                          {toNum(i.creditWei) > 0 && <span className="mono faint">credit {gen(i.creditWei)} GEN</span>}
                          <CaretRight size={13} weight="bold" className="node__go" />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </main>
      </div>

      {/* ---------- right-side overlay drawer ---------- */}
      {drawer && <button className="scrim" aria-label="Close drawer" onClick={closeDrawer} />}
      <aside className={`drawer ${drawer ? "is-open" : ""}`} aria-label="Inspector" aria-hidden={!drawer} role="dialog">
        <div className="drawer__head">
          <span className="panel__kick">
            {drawer === "enrol" ? (
              <>
                <ShieldCheck size={16} weight="bold" /> {drawerTitle}
              </>
            ) : drawer === "report" ? (
              <>
                <Broadcast size={16} weight="bold" /> {drawerTitle}
              </>
            ) : (
              <>
                <Waveform size={16} weight="bold" /> {drawerTitle}
              </>
            )}
          </span>
          <div className="drawer__head-right">
            {drawer === "incident" && selInc && selIncId != null && (
              <span className={`pill pill--${statusTone(selInc.status, selInc.rebutted)}`}>
                {selInc.rebutted ? "REBUTTED" : INC_STATUS_LABEL[selInc.status] || selInc.status}
              </span>
            )}
            <button className="x" onClick={closeDrawer} aria-label="Close drawer">
              <X size={15} weight="bold" />
            </button>
          </div>
        </div>
        {drawer === "enrol" && renderEnrol()}
        {drawer === "report" && renderReport()}
        {drawer === "incident" && renderIncident()}
      </aside>

      {(busy || note) && (
        <div className={`toast ${note ? "toast--err" : ""}`} role="status">
          {busy ? (
            <>
              <ArrowsClockwise size={16} weight="bold" className="spin" /> {busy}…
            </>
          ) : (
            <>
              <WarningOctagon size={16} weight="fill" /> {note}
            </>
          )}
        </div>
      )}
    </div>
  );
}
