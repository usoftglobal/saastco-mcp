import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CATALOG = JSON.parse(readFileSync(join(__dirname, "..", "data", "catalog.json"), "utf8"));

export const DATASET_VERSION = CATALOG.datasetVersion;
export const VENDORS = CATALOG.vendors;
export const CATEGORIES = CATALOG.categories;

function round2(n) {
  return Math.round(n * 100) / 100;
}

function tierRank(level) {
  switch (level) {
    case "free":
      return 0;
    case "entry":
      return 1;
    case "mid":
      return 2;
    case "pro":
      return 3;
    case "enterprise":
      return 4;
    default:
      return 2;
  }
}

export function getVendor(idOrSlug) {
  const key = String(idOrSlug || "").trim().toLowerCase();
  const aliases = {
    monday: "monday-work-management",
    "monday.com": "monday-work-management",
    quo: "openphone",
    helpscout: "help-scout",
    zoho: "zoho-crm",
  };
  const resolved = aliases[key] || key;
  return VENDORS.find((v) => v.id === resolved || v.slug === resolved) || null;
}

export function computeBilledSeats(vendor, actualSeats) {
  const safeSeats = Math.max(1, Math.min(500, Math.round(Number(actualSeats) || 1)));
  if (vendor.billingModel === "flat_account") {
    return safeSeats;
  }
  const minSeats = Math.max(1, vendor.seatMinimum || 1);
  const effectiveMin = Math.max(safeSeats, minSeats);
  if (Array.isArray(vendor.seatBuckets) && vendor.seatBuckets.length > 0) {
    for (const bucket of vendor.seatBuckets) {
      if (bucket >= effectiveMin) return bucket;
    }
    const last = vendor.seatBuckets[vendor.seatBuckets.length - 1] ?? 100;
    return Math.max(last, Math.ceil(effectiveMin / 10) * 10);
  }
  return effectiveMin;
}

function selectTier(vendor, scenario) {
  const seats = Math.max(1, Math.round(Number(scenario.seats) || 10));
  const upgradeNotes = [];
  let candidate;

  if (scenario.tierId) {
    candidate = vendor.tiers.find((t) => t.id === scenario.tierId);
  }

  if (!candidate) {
    const targetRank =
      scenario.tierPreference === "entry" ? 1 : scenario.tierPreference === "pro" ? 3 : 2;
    if (vendor.id === "zoho-crm" && scenario.tierPreference === "entry" && seats <= 3) {
      candidate = vendor.tiers.find((t) => t.id === "free");
    } else if (vendor.id === "jira" && scenario.tierPreference === "entry" && seats <= 10) {
      candidate = vendor.tiers.find((t) => t.id === "free");
    } else if (vendor.id === "hubspot" && scenario.tierPreference === "pro") {
      candidate = vendor.tiers.find((t) => t.id === "marketing-pro");
    }
    if (!candidate) {
      const eligible = vendor.tiers.filter((t) => t.maxSeats === null || t.maxSeats >= seats);
      const pool = eligible.length > 0 ? eligible : vendor.tiers;
      candidate =
        pool.find((t) => tierRank(t.level) === targetRank) ||
        pool.reduce((best, item) =>
          Math.abs(tierRank(item.level) - targetRank) < Math.abs(tierRank(best.level) - targetRank)
            ? item
            : best
        );
    }
  }

  if (candidate.maxSeats !== null && seats > candidate.maxSeats) {
    const upgraded = vendor.tiers.find((t) => t.maxSeats === null || t.maxSeats >= seats);
    if (upgraded && upgraded.id !== candidate.id) {
      upgradeNotes.push(`${candidate.name} caps at ${candidate.maxSeats} seats -> upgraded to ${upgraded.name}`);
      candidate = upgraded;
    }
  }

  // SAML SSO gating upgrade
  if (scenario.requireSso && vendor.hiddenFees.ssoMinTierLevel) {
    const minRank = tierRank(vendor.hiddenFees.ssoMinTierLevel);
    if (tierRank(candidate.level) < minRank) {
      const ssoTier =
        vendor.tiers.find((t) => tierRank(t.level) >= minRank) ||
        vendor.tiers[vendor.tiers.length - 1];
      if (ssoTier && ssoTier.id !== candidate.id) {
        upgradeNotes.push(`SSO requirement forced upgrade: ${candidate.name} -> ${ssoTier.name}`);
        candidate = ssoTier;
      }
    }
  }

  // VoIP SMS cap upgrade
  if (
    vendor.category === "voip" &&
    vendor.hiddenFees.smsIncludedPerUser !== null &&
    vendor.hiddenFees.smsOverageRequiresTierId &&
    (scenario.smsPerUserMonthly || 0) > vendor.hiddenFees.smsIncludedPerUser
  ) {
    const minSmsTier = vendor.tiers.find((t) => t.id === vendor.hiddenFees.smsOverageRequiresTierId);
    if (minSmsTier && tierRank(candidate.level) < tierRank(minSmsTier.level)) {
      upgradeNotes.push(
        `SMS cap (${vendor.hiddenFees.smsIncludedPerUser}/user/mo) forced upgrade to ${minSmsTier.name}`
      );
      candidate = minSmsTier;
    }
  }

  // VoIP Call recording upgrade
  if (
    vendor.category === "voip" &&
    scenario.needCallRecording &&
    vendor.hiddenFees.recordingRequiresTierId
  ) {
    const minRecTier = vendor.tiers.find((t) => t.id === vendor.hiddenFees.recordingRequiresTierId);
    if (minRecTier && tierRank(candidate.level) < tierRank(minRecTier.level)) {
      upgradeNotes.push(`Call recording forced upgrade to ${minRecTier.name}`);
      candidate = minRecTier;
    }
  }

  return { tier: candidate, upgradeNotes };
}

export function calculateSaasTco({
  vendorId,
  seats = 10,
  billingCycle = "annual",
  tierPreference = "mid",
  tierId,
  includeOnboarding = true,
  includeAiAddon = false,
  requireSso = false,
  includeCompliancePack = false,
  marketingContacts = 2000,
  includeCrmCampaignAddons = false,
  includeTelecomTaxes = true,
  include10dlc = true,
  smsPerUserMonthly = 0,
  extraPhoneNumbers = 0,
  needCallRecording = false,
  monthlyAiResolutions = 0,
}) {
  const vendor = getVendor(vendorId);
  if (!vendor) {
    throw new Error(
      `Unknown vendor "${vendorId}". Run list_saas_vendors to see all ${VENDORS.length} tracked vendors.`
    );
  }
  const actualSeats = Math.max(1, Math.min(500, Math.round(Number(seats) || 10)));
  const cycle = billingCycle === "monthly" ? "monthly" : "annual";

  // Baseline tier without SSO uplift to measure SSO tax delta accurately
  const baselineSelect = selectTier(vendor, {
    seats: actualSeats,
    tierPreference,
    tierId,
    requireSso: false,
    smsPerUserMonthly,
    needCallRecording,
  });

  const { tier, upgradeNotes } = selectTier(vendor, {
    seats: actualSeats,
    tierPreference,
    tierId,
    requireSso,
    smsPerUserMonthly,
    needCallRecording,
  });

  const billedSeats = computeBilledSeats(vendor, actualSeats);
  const phantomSeats = Math.max(0, billedSeats - actualSeats);

  const perSeatMonthly =
    cycle === "annual" ? tier.annualPerSeatMonthlyUsd : tier.monthlyPerSeatMonthlyUsd;
  const baseMonthly =
    cycle === "annual" ? tier.baseMonthlyAnnualUsd : tier.baseMonthlyMonthlyUsd;

  let stickerAnnualUsd = 0;
  let baseLicenseAnnualUsd = 0;
  let phantomSeatAnnualUsd = 0;

  if (vendor.billingModel === "flat_account") {
    stickerAnnualUsd = round2(baseMonthly * 12);
    baseLicenseAnnualUsd = stickerAnnualUsd;
  } else if (vendor.billingModel === "per_seat_plus_base" && baseMonthly > 0) {
    const extraActual = Math.max(0, actualSeats - tier.includedSeats);
    const extraBilled = Math.max(0, billedSeats - tier.includedSeats);
    stickerAnnualUsd = round2((baseMonthly + extraActual * perSeatMonthly) * 12);
    baseLicenseAnnualUsd = round2((baseMonthly + extraBilled * perSeatMonthly) * 12);
    phantomSeatAnnualUsd = round2(Math.max(0, baseLicenseAnnualUsd - stickerAnnualUsd));
  } else {
    stickerAnnualUsd = round2(actualSeats * perSeatMonthly * 12);
    baseLicenseAnnualUsd = round2(billedSeats * perSeatMonthly * 12);
    phantomSeatAnnualUsd = round2(phantomSeats * perSeatMonthly * 12);
  }

  // SSO Tax calculation: either explicit per-seat add-on (e.g. Atlassian Guard) or tier uplift delta
  let ssoTaxAnnualUsd = 0;
  if (requireSso) {
    if (vendor.hiddenFees.ssoAddonPerSeatMonthlyUsd > 0) {
      ssoTaxAnnualUsd = round2(billedSeats * vendor.hiddenFees.ssoAddonPerSeatMonthlyUsd * 12);
    } else if (tier.id !== baselineSelect.tier.id) {
      const basePerSeat =
        cycle === "annual"
          ? baselineSelect.tier.annualPerSeatMonthlyUsd
          : baselineSelect.tier.monthlyPerSeatMonthlyUsd;
      const baseFlat =
        cycle === "annual"
          ? baselineSelect.tier.baseMonthlyAnnualUsd
          : baselineSelect.tier.baseMonthlyMonthlyUsd;
      const baselineLicense =
        vendor.billingModel === "flat_account"
          ? baseFlat * 12
          : vendor.billingModel === "per_seat_plus_base" && baseFlat > 0
            ? (baseFlat + Math.max(0, billedSeats - baselineSelect.tier.includedSeats) * basePerSeat) * 12
            : billedSeats * basePerSeat * 12;
      ssoTaxAnnualUsd = round2(Math.max(0, baseLicenseAnnualUsd - baselineLicense));
    }
  }

  const complianceAddonAnnualUsd =
    includeCompliancePack && vendor.hiddenFees.complianceAddonPerSeatMonthlyUsd > 0
      ? round2(billedSeats * vendor.hiddenFees.complianceAddonPerSeatMonthlyUsd * 12)
      : 0;

  const onboardingOneTimeUsd =
    includeOnboarding && tier.onboardingOneTimeUsd > 0 ? round2(tier.onboardingOneTimeUsd) : 0;

  let contactOverageAnnualUsd = 0;
  if (
    vendor.category === "crm" &&
    tier.extraContactBlockSize > 0 &&
    tier.extraContactBlockMonthlyUsd > 0 &&
    marketingContacts > tier.includedMarketingContacts
  ) {
    const excess = marketingContacts - tier.includedMarketingContacts;
    const blocks = Math.ceil(excess / tier.extraContactBlockSize);
    contactOverageAnnualUsd = round2(blocks * tier.extraContactBlockMonthlyUsd * 12);
  }

  let crmCampaignAddonAnnualUsd = 0;
  if (
    vendor.category === "crm" &&
    includeCrmCampaignAddons &&
    vendor.hiddenFees.emailCampaignBaseMonthlyUsd > 0
  ) {
    const mult = Math.max(1, Math.ceil(marketingContacts / 2000));
    const monthly = vendor.hiddenFees.emailCampaignBaseMonthlyUsd + (mult - 1) * 15;
    crmCampaignAddonAnnualUsd = round2(monthly * 12);
  }

  let aiSeatAddonAnnualUsd = 0;
  if (includeAiAddon && vendor.hiddenFees.aiAddonPerSeatMonthlyUsd > 0) {
    const skipNotionBusiness = vendor.id === "notion" && tier.id === "business";
    if (!skipNotionBusiness) {
      aiSeatAddonAnnualUsd = round2(billedSeats * vendor.hiddenFees.aiAddonPerSeatMonthlyUsd * 12);
    }
  }

  let aiResolutionAnnualUsd = 0;
  if (
    vendor.category === "helpdesk" &&
    monthlyAiResolutions > 0 &&
    vendor.hiddenFees.aiPerResolutionUsd > 0
  ) {
    aiResolutionAnnualUsd = round2(monthlyAiResolutions * vendor.hiddenFees.aiPerResolutionUsd * 12);
  }

  let extraNumbersAnnualUsd = 0;
  if (
    vendor.category === "voip" &&
    extraPhoneNumbers > 0 &&
    vendor.hiddenFees.extraNumberMonthlyUsd > 0
  ) {
    const billableNums =
      vendor.id === "grasshopper" && tier.id === "small-business"
        ? Math.max(0, extraPhoneNumbers - 3)
        : extraPhoneNumbers;
    extraNumbersAnnualUsd = round2(billableNums * vendor.hiddenFees.extraNumberMonthlyUsd * 12);
  }

  let a2p10dlcYear1Usd = 0;
  let a2p10dlcOneTimeUsd = 0;
  if (
    vendor.category === "voip" &&
    include10dlc &&
    (vendor.hiddenFees.a2p10dlcOneTimeUsd > 0 || vendor.hiddenFees.a2p10dlcMonthlyUsd > 0)
  ) {
    const monthlyFee =
      smsPerUserMonthly >= 300
        ? Math.max(vendor.hiddenFees.a2p10dlcMonthlyUsd, 3.0)
        : vendor.hiddenFees.a2p10dlcMonthlyUsd;
    a2p10dlcOneTimeUsd = round2(vendor.hiddenFees.a2p10dlcOneTimeUsd);
    a2p10dlcYear1Usd = round2(a2p10dlcOneTimeUsd + monthlyFee * 12);
  }

  let telecomTaxAnnualUsd = 0;
  if (vendor.category === "voip" && includeTelecomTaxes && vendor.hiddenFees.telecomTaxPct > 0) {
    telecomTaxAnnualUsd = round2((baseLicenseAnnualUsd + extraNumbersAnnualUsd) * vendor.hiddenFees.telecomTaxPct);
  }

  // Note: if ssoTaxAnnualUsd came from a tier upgrade, it is already included inside baseLicenseAnnualUsd;
  // only add explicit per-seat SSO add-on (like Atlassian Guard) on top of baseLicenseAnnualUsd.
  const ssoExtraAddonAnnualUsd =
    requireSso && vendor.hiddenFees.ssoAddonPerSeatMonthlyUsd > 0 ? ssoTaxAnnualUsd : 0;

  const year1TotalUsd = round2(
    baseLicenseAnnualUsd +
      ssoExtraAddonAnnualUsd +
      complianceAddonAnnualUsd +
      onboardingOneTimeUsd +
      contactOverageAnnualUsd +
      crmCampaignAddonAnnualUsd +
      aiSeatAddonAnnualUsd +
      aiResolutionAnnualUsd +
      extraNumbersAnnualUsd +
      a2p10dlcYear1Usd +
      telecomTaxAnnualUsd
  );

  const baselineStickerBeforeSso =
    requireSso && ssoExtraAddonAnnualUsd === 0 && ssoTaxAnnualUsd > 0
      ? round2(Math.max(0, stickerAnnualUsd - ssoTaxAnnualUsd))
      : stickerAnnualUsd;

  const hiddenFeesYear1Usd = round2(Math.max(0, year1TotalUsd - baselineStickerBeforeSso));
  const year2TotalUsd = round2(Math.max(0, year1TotalUsd - onboardingOneTimeUsd - a2p10dlcOneTimeUsd));
  const hiddenFeeMarkupPct =
    baselineStickerBeforeSso > 0 ? round2((hiddenFeesYear1Usd / baselineStickerBeforeSso) * 100) : 0;

  return {
    vendorId: vendor.id,
    vendorName: vendor.name,
    category: vendor.category,
    billingModel: vendor.billingModel,
    selectedTierId: tier.id,
    selectedTierName: tier.name,
    billingCycle: cycle,
    actualSeats,
    billedSeats,
    phantomSeats,
    upgradeNotes,
    breakdownUsd: {
      stickerAnnualUsd: baselineStickerBeforeSso,
      phantomSeatWasteAnnualUsd: phantomSeatAnnualUsd,
      ssoTaxAnnualUsd,
      complianceAddonAnnualUsd,
      onboardingOneTimeUsd,
      contactOverageAnnualUsd,
      crmCampaignAddonAnnualUsd,
      aiSeatAddonAnnualUsd,
      aiResolutionAnnualUsd,
      extraNumbersAnnualUsd,
      a2p10dlcYear1Usd,
      telecomTaxAnnualUsd,
    },
    hiddenFeesYear1Usd,
    hiddenFeeMarkupPct,
    year1TotalUsd,
    year2TotalUsd,
    effectiveMonthlyPerUserUsd: round2(year1TotalUsd / 12 / actualSeats),
    sourceUrl: "https://saastco.com/",
  };
}

export function compareSaasCategory({
  category = "crm",
  seats = 10,
  billingCycle = "annual",
  tierPreference = "mid",
  includeOnboarding = true,
  includeAiAddon = false,
  requireSso = false,
  includeCompliancePack = false,
  marketingContacts = 2000,
  includeTelecomTaxes = true,
  include10dlc = true,
  smsPerUserMonthly = 0,
  extraPhoneNumbers = 0,
  needCallRecording = false,
  monthlyAiResolutions = 0,
}) {
  const cat = String(category || "crm").toLowerCase();
  const matching = VENDORS.filter((v) => v.category === cat);
  if (matching.length === 0) {
    throw new Error(`Unknown category "${category}". Supported: ${CATEGORIES.join(", ")}`);
  }

  const rows = matching
    .map((v) =>
      calculateSaasTco({
        vendorId: v.id,
        seats,
        billingCycle,
        tierPreference,
        includeOnboarding,
        includeAiAddon,
        requireSso,
        includeCompliancePack,
        marketingContacts,
        includeTelecomTaxes,
        include10dlc,
        smsPerUserMonthly,
        extraPhoneNumbers,
        needCallRecording,
        monthlyAiResolutions,
      })
    )
    .sort((a, b) => a.year1TotalUsd - b.year1TotalUsd);

  const lowest = rows[0]?.year1TotalUsd ?? 0;
  const urlByCat = {
    crm: "https://saastco.com/crm",
    voip: "https://saastco.com/voip",
    helpdesk: "https://saastco.com/helpdesk",
    pm: "https://saastco.com/project-management",
  };

  return {
    datasetVersion: DATASET_VERSION,
    category: cat,
    seats,
    billingCycle,
    requireSso: Boolean(requireSso),
    includeAiAddon: Boolean(includeAiAddon),
    rankings: rows.map((r, i) => ({
      rank: i + 1,
      ...r,
      year1DeltaVsLowestUsd: round2(r.year1TotalUsd - lowest),
    })),
    sourceUrl: urlByCat[cat] || "https://saastco.com/",
  };
}

export function auditSeatBucketWaste({ seats = 7, billingCycle = "annual" }) {
  const actualSeats = Math.max(1, Math.min(500, Math.round(Number(seats) || 7)));
  const bucketVendors = VENDORS.filter(
    (v) => (Array.isArray(v.seatBuckets) && v.seatBuckets.length > 0) || (v.seatMinimum && v.seatMinimum > 1)
  );

  const audits = bucketVendors.map((v) => {
    const res = calculateSaasTco({
      vendorId: v.id,
      seats: actualSeats,
      billingCycle,
      tierPreference: "mid",
      includeOnboarding: false,
      includeAiAddon: false,
    });
    return {
      vendorId: v.id,
      vendorName: v.name,
      category: v.category,
      seatMinimum: v.seatMinimum,
      seatBuckets: v.seatBuckets,
      actualSeats,
      billedSeats: res.billedSeats,
      phantomSeats: res.phantomSeats,
      phantomWastePct: round2((res.phantomSeats / actualSeats) * 100),
      phantomSeatWasteAnnualUsd: res.breakdownUsd.phantomSeatWasteAnnualUsd,
      selectedTier: res.selectedTierName,
    };
  });

  return {
    datasetVersion: DATASET_VERSION,
    actualSeats,
    billingCycle,
    vendorsAudited: audits.length,
    audits: audits.sort((a, b) => b.phantomSeatWasteAnnualUsd - a.phantomSeatWasteAnnualUsd),
    sourceUrl: "https://saastco.com/seat-bucket-calculator",
  };
}

export function listSaasVendors(category = "all") {
  const cat = String(category || "all").toLowerCase();
  const list = cat === "all" ? VENDORS : VENDORS.filter((v) => v.category === cat);
  return {
    datasetVersion: DATASET_VERSION,
    sourceUrl: "https://saastco.com/vendors",
    count: list.length,
    vendors: list.map((v) => ({
      id: v.id,
      name: v.name,
      category: v.category,
      billingModel: v.billingModel,
      seatMinimum: v.seatMinimum,
      seatBuckets: v.seatBuckets,
      hiddenFeeHeadline: v.hiddenFeeHeadline,
      ssoNote: v.hiddenFees.ssoNote,
      tiers: v.tiers.map((t) => ({
        id: t.id,
        name: t.name,
        level: t.level,
        annualPerSeatMonthlyUsd: t.annualPerSeatMonthlyUsd,
        baseMonthlyAnnualUsd: t.baseMonthlyAnnualUsd,
        onboardingOneTimeUsd: t.onboardingOneTimeUsd,
      })),
    })),
  };
}
