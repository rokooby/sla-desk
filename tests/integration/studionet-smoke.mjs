import { createAccount, createClient } from "../../frontend/node_modules/genlayer-js/dist/index.js";
import { studionet } from "../../frontend/node_modules/genlayer-js/dist/chains/index.js";
import {
  ExecutionResult,
  TransactionStatus,
} from "../../frontend/node_modules/genlayer-js/dist/types/index.js";

const address = process.env.CONTRACT_ADDRESS;
if (!address) throw new Error("CONTRACT_ADDRESS is required");

const provider = createAccount();
const reporter = createAccount();
const providerClient = createClient({ chain: studionet, account: provider });
const reporterClient = createClient({ chain: studionet, account: reporter });
const readClient = createClient({ chain: studionet, account: createAccount() });

async function write(client, functionName, args = [], value = 0n) {
  const hash = await client.writeContract({ address, functionName, args, value });
  const receipt = await client.waitForTransactionReceipt({
    hash,
    status: TransactionStatus.ACCEPTED,
    interval: 5_000,
    retries: 80,
  });
  const leaderResult = receipt.consensus_data?.leader_receipt?.[0]?.execution_result;
  if (receipt.txExecutionResultName !== ExecutionResult.FINISHED_WITH_RETURN && leaderResult !== "SUCCESS") {
    throw new Error(`${functionName} failed: hash=${hash}, execution=${receipt.txExecutionResultName || leaderResult || "unknown"}`);
  }
  console.log(`${functionName}: ${hash}`);
}

async function read(functionName, args = []) {
  return readClient.readContract({ address, functionName, args, stateStatus: "accepted" });
}

const initialCounts = String(await read("get_counts")).split("||");
const agreementId = Number(initialCounts[0]);

await write(
  providerClient,
  "enrol_provider",
  [
    "StudioNet integration API",
    "The API must maintain 99.9% uptime and independently evidenced downtime earns a per-minute credit.",
    10n,
    "https://raw.githubusercontent.com",
  ],
  10_000n,
);
await write(providerClient, "authorize_reporter", [agreementId, reporter.address, true]);
await write(reporterClient, "report_incident", [
  agreementId,
  "https://raw.githubusercontent.com/rokooby/sla-desk/main/README.md",
  "Integration check: validators must fetch the source independently before measuring this report.",
]);
const afterReport = String(await read("get_counts")).split("||");
const incidentId = Number(afterReport[1]) - 1;
await write(reporterClient, "assess_incident", [incidentId]);
await write(providerClient, "waive_rebuttal_window", [incidentId]);
await write(reporterClient, "accrue_credit", [incidentId]);

const incidentIds = await read("get_agreement_incidents", [agreementId]);
const incident = await read("get_incident", [incidentId]);
const counts = await read("get_counts");
if (!Array.isArray(incidentIds) || Number(incidentIds[0]) !== incidentId) {
  throw new Error(`filtered incident view failed: ${JSON.stringify(incidentIds)}`);
}
console.log(JSON.stringify({ agreementId, incidentId, provider: provider.address, reporter: reporter.address, incident, counts }, (_, v) => typeof v === "bigint" ? v.toString() : v));
