#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  auditSeatBucketWaste,
  calculateSaasTco,
  compareSaasCategory,
  listSaasVendors,
} from "../src/engine.js";
import { startStdioMcpServer } from "../src/mcp-server.js";
import { MCP_TOOLS, dispatchToolCall } from "../src/tools.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8"));

function parseFlags(argv) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(token);
    }
  }
  return { flags, positionals };
}

function asBool(v) {
  if (v === true) return true;
  if (typeof v === "string") return ["1", "true", "yes"].includes(v.toLowerCase());
  return false;
}

function formatTable(headers, rows) {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => String(r[i] ?? "").length))
  );
  const line = (cols) => cols.map((c, i) => String(c ?? "").padEnd(widths[i])).join("  ");
  return [line(headers), widths.map((w) => "-".repeat(w)).join("  "), ...rows.map(line)].join("\n");
}

function printHelp() {
  console.log(`${pkg.name} v${pkg.version} — B2B SaaS True TCO & Hidden Fee CLI & MCP Server
Backed by https://saastco.com/

Usage:
  saastco-mcp                             Start stdio MCP server (default)
  saastco-mcp mcp                         Start stdio MCP server
  saastco-mcp calc --vendor <id> [opts]   Calculate true Year-1 & Year-2 TCO for one vendor
  saastco-mcp compare --category <cat>    Rank all vendors in crm | voip | helpdesk | pm
  saastco-mcp buckets --seats <n>         Audit fixed seat-bucket phantom seat waste
  saastco-mcp vendors [--category <cat>]  List all 26 tracked B2B SaaS vendors

Options:
  --vendor <id>        Vendor ID (hubspot, salesforce, monday-crm, openphone, zendesk, asana, ...)
  --category <cat>     crm | voip | helpdesk | pm | all
  --seats <n>          Active user headcount (default: 10)
  --cycle <type>       annual (default) | monthly
  --tier-pref <lvl>    entry | mid (default) | pro
  --ai                 Include per-seat AI add-ons
  --sso                Require SAML SSO (models SSO tax / tier upgrade)
  --compliance         Include enterprise compliance/privacy pack where applicable
  --contacts <n>       CRM marketing contacts (default: 2000)
  --ai-resolutions <n> Monthly AI-resolved tickets for Helpdesk
  --no-10dlc           Exclude VoIP A2P 10DLC fees
  --no-telecom-tax     Exclude VoIP USF/E911 telecom taxes
  --json               Output machine-readable JSON
  --help, -h           Show this help message
  --version, -v        Show version
`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === "mcp" || args[0] === "serve" || args[0] === "--mcp") {
    startStdioMcpServer({
      name: pkg.name,
      version: pkg.version,
      tools: MCP_TOOLS,
      callTool: dispatchToolCall,
    });
    return;
  }

  if (args.includes("--help") || args.includes("-h") || args[0] === "help") {
    printHelp();
    return;
  }

  if (args.includes("--version") || args.includes("-v")) {
    console.log(pkg.version);
    return;
  }

  const cmd = args[0];
  const { flags, positionals } = parseFlags(args.slice(1));
  const wantJson = asBool(flags.json);

  try {
    if (cmd === "calc") {
      const vendorId = flags.vendor || positionals[0];
      if (!vendorId) throw new Error("Missing --vendor <id>");
      const result = calculateSaasTco({
        vendorId,
        seats: flags.seats !== undefined ? Number(flags.seats) : 10,
        billingCycle: typeof flags.cycle === "string" ? flags.cycle : "annual",
        tierPreference: typeof flags["tier-pref"] === "string" ? flags["tier-pref"] : "mid",
        includeAiAddon: asBool(flags.ai),
        requireSso: asBool(flags.sso),
        includeCompliancePack: asBool(flags.compliance),
        marketingContacts: flags.contacts !== undefined ? Number(flags.contacts) : 2000,
        include10dlc: !asBool(flags["no-10dlc"]),
        includeTelecomTaxes: !asBool(flags["no-telecom-tax"]),
        monthlyAiResolutions: flags["ai-resolutions"] !== undefined ? Number(flags["ai-resolutions"]) : 0,
      });
      if (wantJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`${result.vendorName} — ${result.selectedTierName} (${result.actualSeats} active -> ${result.billedSeats} billed seats)`);
        console.log(`  Sticker Annual:     $${result.breakdownUsd.stickerAnnualUsd.toLocaleString("en-US")}`);
        console.log(`  Hidden Fees Yr 1:   $${result.hiddenFeesYear1Usd.toLocaleString("en-US")} (+${result.hiddenFeeMarkupPct}%)`);
        for (const [k, v] of Object.entries(result.breakdownUsd)) {
          if (k !== "stickerAnnualUsd" && v > 0) {
            console.log(`    ${k}: $${v.toLocaleString("en-US")}`);
          }
        }
        console.log(`  Year 1 Total TCO:   $${result.year1TotalUsd.toLocaleString("en-US")}`);
        console.log(`  Year 2 Renewal TCO: $${result.year2TotalUsd.toLocaleString("en-US")}`);
        console.log(`  Effective /user/mo: $${result.effectiveMonthlyPerUserUsd.toFixed(2)}`);
        if (result.upgradeNotes.length) {
          console.log(`  Forced Upgrades:    ${result.upgradeNotes.join(" | ")}`);
        }
        console.log(`  Reference:          ${result.sourceUrl}`);
      }
      return;
    }

    if (cmd === "compare") {
      const category = flags.category || positionals[0] || "crm";
      const result = compareSaasCategory({
        category,
        seats: flags.seats !== undefined ? Number(flags.seats) : 10,
        billingCycle: typeof flags.cycle === "string" ? flags.cycle : "annual",
        tierPreference: typeof flags["tier-pref"] === "string" ? flags["tier-pref"] : "mid",
        includeAiAddon: asBool(flags.ai),
        requireSso: asBool(flags.sso),
        includeCompliancePack: asBool(flags.compliance),
        include10dlc: !asBool(flags["no-10dlc"]),
        includeTelecomTaxes: !asBool(flags["no-telecom-tax"]),
        monthlyAiResolutions: flags["ai-resolutions"] !== undefined ? Number(flags["ai-resolutions"]) : 0,
      });
      if (wantJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(
          `SaaS TCO Comparison [${result.category.toUpperCase()}] — ${result.seats} seats (${result.billingCycle}${result.includeAiAddon ? ", +AI" : ""}${result.requireSso ? ", +SSO" : ""})`
        );
        console.log(
          formatTable(
            ["#", "Vendor", "Tier", "Billed", "Sticker/yr", "Hidden/yr", "Year 1 TCO", "Eff/user/mo"],
            result.rankings.map((r) => [
              r.rank,
              r.vendorName,
              r.selectedTierName,
              r.billedSeats,
              `$${r.breakdownUsd.stickerAnnualUsd.toLocaleString("en-US")}`,
              `$${r.hiddenFeesYear1Usd.toLocaleString("en-US")} (+${r.hiddenFeeMarkupPct}%)`,
              `$${r.year1TotalUsd.toLocaleString("en-US")}`,
              `$${r.effectiveMonthlyPerUserUsd.toFixed(2)}`,
            ])
          )
        );
        console.log(`\nSource: ${result.sourceUrl}`);
      }
      return;
    }

    if (cmd === "buckets") {
      const seats = flags.seats !== undefined ? Number(flags.seats) : Number(positionals[0] || 7);
      const result = auditSeatBucketWaste({
        seats,
        billingCycle: typeof flags.cycle === "string" ? flags.cycle : "annual",
      });
      if (wantJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`Fixed Seat-Bucket Audit for ${result.actualSeats} Active Users`);
        console.log(
          formatTable(
            ["Vendor", "Category", "Active", "Billed", "Phantom", "Annual Waste"],
            result.audits.map((a) => [
              a.vendorName,
              a.category,
              a.actualSeats,
              a.billedSeats,
              `${a.phantomSeats} (+${a.phantomWastePct}%)`,
              `$${a.phantomSeatWasteAnnualUsd.toLocaleString("en-US")}/yr`,
            ])
          )
        );
        console.log(`\nCalculator: ${result.sourceUrl}`);
      }
      return;
    }

    if (cmd === "vendors") {
      const result = listSaasVendors(typeof flags.category === "string" ? flags.category : "all");
      if (wantJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`Tracked B2B SaaS Vendors (${result.count}) — Dataset ${result.datasetVersion}`);
        console.log(
          formatTable(
            ["ID", "Vendor", "Category", "Billing Model", "Min Seats"],
            result.vendors.map((v) => [v.id, v.name, v.category, v.billingModel, v.seatMinimum])
          )
        );
        console.log(`\nFull vendor directory: ${result.sourceUrl}`);
      }
      return;
    }

    console.error(`Unknown command: ${cmd}. Run "saastco-mcp --help" for usage.`);
    process.exit(1);
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

main();
