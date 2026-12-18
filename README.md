# `saastco-mcp`

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org)

Open-source, zero-dependency **CLI & Model Context Protocol (MCP) Server** for **[SaaSTCO.com](https://saastco.com/)** — calculate true Year-1 and Year-2 B2B SaaS Total Cost of Ownership (TCO) across **26 CRM, VoIP, Helpdesk, and Project Management vendors**, exposing fixed seat-bucket phantom seats, AI add-ons, SAML SSO tier taxes, VoIP A2P 10DLC & telecom USF/E911 taxes, and mandatory onboarding fees.

> **Interactive Web Calculators & Verified SaaS Rate Audits:**
> - Main SaaS TCO Workbench: [https://saastco.com/](https://saastco.com/)
> - Fixed Seat-Bucket Waste Calculator: [https://saastco.com/seat-bucket-calculator](https://saastco.com/seat-bucket-calculator)
> - AI Add-On Cost Calculator: [https://saastco.com/ai-addon-cost-calculator](https://saastco.com/ai-addon-cost-calculator)
> - VoIP Telecom Tax & 10DLC Calculator: [https://saastco.com/voip-tax-and-10dlc-calculator](https://saastco.com/voip-tax-and-10dlc-calculator)
> - Full 26-Vendor Directory: [https://saastco.com/vendors](https://saastco.com/vendors)

## Features

- **Zero runtime dependencies** — instant `npx` startup on Node.js 20+.
- **Dual-mode CLI + stdio MCP Server** — drop straight into Claude Desktop, Cursor, VS Code, Windsurf, or run in FinOps scripts with `--json`.
- **26 Verified B2B SaaS Vendors**:
  - **CRM (8):** HubSpot, Salesforce, monday CRM, Pipedrive, Zoho CRM, Freshsales, Close, GoHighLevel
  - **VoIP (7):** Quo (OpenPhone), RingCentral (RingEX), Nextiva, Dialpad, Aircall, Google Voice for Business, Grasshopper
  - **Helpdesk (5):** Zendesk, Intercom, Freshdesk, Help Scout, Zoho Desk
  - **Project Management (6):** monday.com, Asana, ClickUp, Notion, Atlassian Jira, Smartsheet
- **Real Hidden-Fee Modeling** — fixed seat buckets (`3, 5, 10, 15, 20...`), SAML SSO tier lock-in & Atlassian Guard add-on, per-seat AI copilots, Helpdesk per-resolution AI billing, mandatory onboarding (`$1,500–$3,000`), and VoIP A2P 10DLC + USF/E911 taxes.

## MCP Server Setup

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "saastco": {
      "command": "npx",
      "args": ["-y", "saastco-mcp"]
    }
  }
}
```

### Cursor (`.cursor/mcp.json`) / VS Code (`.vscode/mcp.json`)

```json
{
  "mcpServers": {
    "saastco": {
      "command": "npx",
      "args": ["-y", "saastco-mcp"]
    }
  }
}
```

## MCP Tools

| Tool | Description | Web Reference |
| :--- | :--- | :--- |
| `calculate_saas_tco` | Compute Year-1 & Year-2 TCO, billed vs. active seats, hidden-fee markup %, and line-item breakdown (AI add-on, SAML SSO tax, compliance pack, VoIP 10DLC, onboarding, CRM contact overages). | [saastco.com/](https://saastco.com/) |
| `compare_saas_category` | Rank all vendors in `crm`, `voip`, `helpdesk`, or `pm` by true Year-1 TCO under identical team size, AI, and SSO requirements. | [saastco.com/vendors](https://saastco.com/vendors) |
| `audit_seat_bucket_waste` | Audit phantom-seat waste for fixed seat-bucket & seat-minimum vendors (`monday.com`, `Asana`, `Smartsheet`, `Aircall`). | [saastco.com/seat-bucket-calculator](https://saastco.com/seat-bucket-calculator) |
| `list_saas_vendors` | List all 26 tracked vendors with billing models, seat buckets, SSO gating notes, and published tiers. | [saastco.com/vendors](https://saastco.com/vendors) |

## CLI Usage & Real Output

### 1. Audit Seat-Bucket Phantom Waste for a 7-Person Team

```bash
npx -y saastco-mcp buckets --seats 7
```

```text
Fixed Seat-Bucket Audit for 7 Active Users
Vendor      Category  Active  Billed  Phantom      Annual Waste
----------  --------  ------  ------  -----------  ------------
monday CRM  crm       7       10      3 (+42.86%)  $612/yr
monday.com  pm        7       10      3 (+42.86%)  $432/yr
Asana       pm        7       10      3 (+42.86%)  $395.64/yr
Aircall     voip      7       7       0 (+0%)      $0/yr
Smartsheet  pm        7       7       0 (+0%)      $0/yr

Calculator: https://saastco.com/seat-bucket-calculator
```

### 2. Compare VoIP Vendors with SAML SSO + 10DLC + US Telecom Taxes (10 Seats)

```bash
npx -y saastco-mcp compare --category voip --seats 10 --sso
```

```text
SaaS TCO Comparison [VOIP] — 10 seats (annual, +SSO)
#  Vendor                     Tier            Billed  Sticker/yr  Hidden/yr            Year 1 TCO  Eff/user/mo
-  -------------------------  --------------  ------  ----------  -------------------  ----------  -----------
1  Grasshopper                Small Business  10      $300        $476.2 (+158.73%)    $776.2      $6.47
2  Google Voice for Business  Standard        10      $2,400      $336 (+14%)          $2,736      $22.80
3  Dialpad                    Pro             10      $3,000      $523 (+17.43%)       $3,523      $29.36
4  RingCentral (RingEX)       Advanced        10      $3,000      $583 (+19.43%)       $3,583      $29.86
5  Quo (OpenPhone)            Scale           10      $2,760      $1,651.5 (+59.84%)   $4,411.5    $36.76
6  Aircall                    Professional    10      $6,000      $943 (+15.72%)       $6,943      $57.86
7  Nextiva                    Scale           10      $3,000      $7,663.5 (+255.45%)  $10,663.5   $88.86

Source: https://saastco.com/voip
```

### 3. Machine-Readable JSON Output

```bash
npx -y saastco-mcp calc --vendor hubspot --seats 5 --tier-pref pro --contacts 7000 --json
```

## Programmatic JavaScript API

```js
import { calculateSaasTco, compareSaasCategory, auditSeatBucketWaste } from "saastco-mcp";

const hubspot = calculateSaasTco({ vendorId: "hubspot", seats: 5, tierPreference: "pro", marketingContacts: 7000 });
const buckets = auditSeatBucketWaste({ seats: 7 });
```

## Development & Testing

```bash
npm test
```

## License

MIT — see [LICENSE](./LICENSE). Maintained by [SaaSTCO.com](https://saastco.com/).
