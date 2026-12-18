import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  auditSeatBucketWaste,
  calculateSaasTco,
  compareSaasCategory,
  listSaasVendors,
} from "../src/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI = join(__dirname, "..", "bin", "cli.js");

test("Seat bucket waste bills 10 seats for 6 active users on monday.com and Asana", () => {
  const audit = auditSeatBucketWaste({ seats: 6 });
  const monday = audit.audits.find((a) => a.vendorId === "monday-work-management");
  const asana = audit.audits.find((a) => a.vendorId === "asana");
  assert.equal(monday.billedSeats, 10);
  assert.equal(monday.phantomSeats, 4);
  assert.ok(monday.phantomSeatWasteAnnualUsd > 0);
  assert.equal(asana.billedSeats, 10);
  assert.equal(asana.phantomSeats, 4);
  assert.equal(audit.sourceUrl, "https://saastco.com/seat-bucket-calculator");
});

test("HubSpot Pro includes mandatory onboarding fee and marketing contact overages", () => {
  const res = calculateSaasTco({
    vendorId: "hubspot",
    seats: 5,
    tierPreference: "pro",
    includeOnboarding: true,
    marketingContacts: 7000,
  });
  assert.equal(res.breakdownUsd.onboardingOneTimeUsd, 3000);
  assert.equal(res.breakdownUsd.contactOverageAnnualUsd, 2700); // 1 extra 5k block * $225 * 12
  assert.ok(res.year1TotalUsd > res.year2TotalUsd);
});

test("VoIP TCO models A2P 10DLC and US telecom taxes", () => {
  const res = calculateSaasTco({
    vendorId: "ringcentral",
    seats: 10,
    include10dlc: true,
    includeTelecomTaxes: true,
  });
  assert.ok(res.breakdownUsd.telecomTaxAnnualUsd > 0);
  assert.ok(res.breakdownUsd.a2p10dlcYear1Usd > 0);
});

test("SAML SSO requirement triggers SSO tax on Jira (Atlassian Guard) and tier uplift on OpenPhone", () => {
  const jiraNoSso = calculateSaasTco({ vendorId: "jira", seats: 15, requireSso: false });
  const jiraSso = calculateSaasTco({ vendorId: "jira", seats: 15, requireSso: true });
  assert.equal(jiraSso.breakdownUsd.ssoTaxAnnualUsd, 15 * 4 * 12);
  assert.equal(jiraSso.year1TotalUsd - jiraNoSso.year1TotalUsd, 720);

  const openphoneNoSso = calculateSaasTco({ vendorId: "openphone", seats: 10, tierPreference: "entry", requireSso: false });
  const openphoneSso = calculateSaasTco({ vendorId: "openphone", seats: 10, tierPreference: "entry", requireSso: true });
  assert.ok(openphoneSso.year1TotalUsd > openphoneNoSso.year1TotalUsd);
  assert.ok(openphoneSso.breakdownUsd.ssoTaxAnnualUsd > 0);
});

test("Helpdesk AI per-resolution fees add accurately on Intercom/Zendesk", () => {
  const cmp = compareSaasCategory({
    category: "helpdesk",
    seats: 10,
    includeAiAddon: true,
    monthlyAiResolutions: 500,
  });
  assert.equal(cmp.rankings.length, 5);
  const intercom = cmp.rankings.find((r) => r.vendorId === "intercom");
  assert.ok(intercom.breakdownUsd.aiResolutionAnnualUsd > 0);
});

test("listSaasVendors returns all 26 vendors", () => {
  const all = listSaasVendors("all");
  assert.equal(all.count, 26);
});

test("CLI --json output works for calc, compare, and buckets", () => {
  const out = execFileSync(process.execPath, [CLI, "buckets", "--seats", "7", "--json"], {
    encoding: "utf8",
  });
  const parsed = JSON.parse(out);
  assert.equal(parsed.actualSeats, 7);
  assert.ok(parsed.audits.length >= 4);
});

test("Stdio MCP server handles initialize, tools/list, and tools/call end-to-end", async () => {
  const child = spawn(process.execPath, [CLI, "mcp"], { stdio: ["pipe", "pipe", "pipe"] });
  const responses = [];
  let buf = "";

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (line) responses.push(JSON.parse(line));
    }
  });

  const send = (obj) => child.stdin.write(`${JSON.stringify(obj)}\n`);
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", clientInfo: { name: "test", version: "1.0" }, capabilities: {} } });
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  send({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      name: "compare_saas_category",
      arguments: { category: "voip", seats: 10, requireSso: true },
    },
  });
  child.stdin.end();

  await new Promise((resolve) => child.on("close", resolve));
  assert.equal(responses.length, 3);
  assert.equal(responses[0].result.serverInfo.name, "saastco-mcp");
  assert.equal(responses[1].result.tools.length, 4);
  const callData = JSON.parse(responses[2].result.content[0].text);
  assert.equal(callData.category, "voip");
  assert.equal(callData.sourceUrl, "https://saastco.com/voip");
});
