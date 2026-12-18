import {
  auditSeatBucketWaste,
  calculateSaasTco,
  compareSaasCategory,
  listSaasVendors,
} from "./engine.js";

export const MCP_TOOLS = [
  {
    name: "calculate_saas_tco",
    description:
      "Calculate real Year-1 and Year-2 Total Cost of Ownership (TCO) for any of 26 B2B SaaS vendors (HubSpot, Salesforce, monday.com, Asana, OpenPhone, RingCentral, Zendesk, Intercom, Notion, Jira, etc.) including seat-bucket waste, AI add-ons, SAML SSO taxes, VoIP A2P 10DLC & telecom fees, and compliance packs.",
    inputSchema: {
      type: "object",
      properties: {
        vendorId: {
          type: "string",
          description: "Vendor ID (e.g. hubspot, salesforce, monday-crm, openphone, ringcentral, zendesk, intercom, asana, notion, jira, clickup).",
        },
        seats: { type: "number", default: 10, description: "Actual active user headcount (1-500)." },
        billingCycle: { type: "string", enum: ["annual", "monthly"], default: "annual" },
        tierPreference: { type: "string", enum: ["entry", "mid", "pro"], default: "mid" },
        tierId: { type: "string", description: "Optional explicit tier ID override." },
        includeOnboarding: { type: "boolean", default: true, description: "Include mandatory Year-1 onboarding fees (e.g. HubSpot $1,500-$3,000)." },
        includeAiAddon: { type: "boolean", default: false, description: "Include per-seat AI Copilot/Brain add-on fees." },
        requireSso: { type: "boolean", default: false, description: "Enforce SAML SSO requirement (models enterprise tier uplift or Atlassian Guard add-on)." },
        includeCompliancePack: { type: "boolean", default: false, description: "Include enterprise privacy/HIPAA/Shield compliance add-on where applicable." },
        marketingContacts: { type: "number", default: 2000, description: "CRM marketing contacts (triggers HubSpot contact overage blocks)." },
        includeTelecomTaxes: { type: "boolean", default: true, description: "Include US VoIP telecom taxes, USF, and E911 recovery fees." },
        include10dlc: { type: "boolean", default: true, description: "Include US VoIP A2P 10DLC registration & monthly campaign fees." },
        smsPerUserMonthly: { type: "number", default: 0, description: "Monthly SMS per user for VoIP vendors." },
        extraPhoneNumbers: { type: "number", default: 0, description: "Extra local/toll-free phone numbers for VoIP." },
        needCallRecording: { type: "boolean", default: false, description: "Require automatic call recording for VoIP." },
        monthlyAiResolutions: { type: "number", default: 0, description: "Monthly AI-resolved tickets for Helpdesk vendors (e.g. Intercom Fin $0.99/res, Zendesk $1.50/res)." },
      },
      required: ["vendorId"],
    },
  },
  {
    name: "compare_saas_category",
    description:
      "Rank all B2B SaaS vendors in a category (crm, voip, helpdesk, or pm) by real Year-1 TCO, exposing hidden-fee markup % vs. headline sticker prices.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", enum: ["crm", "voip", "helpdesk", "pm"], default: "crm" },
        seats: { type: "number", default: 10 },
        billingCycle: { type: "string", enum: ["annual", "monthly"], default: "annual" },
        tierPreference: { type: "string", enum: ["entry", "mid", "pro"], default: "mid" },
        includeAiAddon: { type: "boolean", default: false },
        requireSso: { type: "boolean", default: false },
        includeCompliancePack: { type: "boolean", default: false },
        include10dlc: { type: "boolean", default: true },
        includeTelecomTaxes: { type: "boolean", default: true },
        monthlyAiResolutions: { type: "number", default: 0 },
      },
      required: ["category"],
    },
  },
  {
    name: "audit_seat_bucket_waste",
    description:
      "Audit phantom-seat waste for SaaS tools with fixed seat buckets or seat minimums (monday.com, Asana, Smartsheet, Aircall) for a given team headcount.",
    inputSchema: {
      type: "object",
      properties: {
        seats: { type: "number", default: 7, description: "Actual active users (e.g. 6, 7, 11, 16)." },
        billingCycle: { type: "string", enum: ["annual", "monthly"], default: "annual" },
      },
      required: ["seats"],
    },
  },
  {
    name: "list_saas_vendors",
    description:
      "List all 26 B2B SaaS vendors tracked on SaaSTCO.com with their billing models, seat buckets, SSO requirements, and hidden-fee headlines.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", enum: ["all", "crm", "voip", "helpdesk", "pm"], default: "all" },
      },
    },
  },
];

export function dispatchToolCall(name, args = {}) {
  switch (name) {
    case "calculate_saas_tco":
      return calculateSaasTco(args);
    case "compare_saas_category":
      return compareSaasCategory(args);
    case "audit_seat_bucket_waste":
      return auditSeatBucketWaste(args);
    case "list_saas_vendors":
      return listSaasVendors(args.category);
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
