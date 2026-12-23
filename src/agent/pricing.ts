import type { HomeLocation, TaskCategory } from '../types.ts';

export type LocationTier = 'metro' | 'tier2' | 'town' | 'village';

export interface PricingTierInfo {
  tier: LocationTier;
  label: string;
  multiplier: number;
  description: string;
}

export const TIER_CONFIG: Record<LocationTier, PricingTierInfo> = {
  metro: {
    tier: 'metro',
    label: 'Metro City',
    multiplier: 1.0,
    description: 'Tier-1 metros (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, Pune, Kolkata)',
  },
  tier2: {
    tier: 'tier2',
    label: 'Tier-2 City',
    multiplier: 0.8,
    description: 'Major cities (Mangaluru, Kochi, Mysuru, Jaipur, Ahmedabad, Surat, Goa, etc.)',
  },
  town: {
    tier: 'town',
    label: 'Town / Semi-Urban',
    multiplier: 0.65,
    description: 'District towns & semi-urban areas',
  },
  village: {
    tier: 'village',
    label: 'Village / Rural',
    multiplier: 0.5,
    description: 'Villages & rural panchayat areas',
  },
};

// Fixed standard base hourly rate (₹/hr) per task category at Metro (1.0x) baseline
export const BASE_HOURLY_RATES_INR: Record<TaskCategory, number> = {
  pest_control: 799,
  safety: 599,
  electrical: 399,
  appliance: 399,
  plumbing: 349,
  cooking: 299,
  cleaning: 249,
  errand: 179,
};

const METRO_CITIES = [
  'bengaluru', 'bangalore', 'mumbai', 'delhi', 'new delhi', 'ncr', 'gurugram', 'gurgaon', 'noida',
  'hyderabad', 'chennai', 'kolkata', 'pune', 'thane', 'navi mumbai',
];

const TIER2_CITIES = [
  'mangaluru', 'mangalore', 'udupi', 'mysuru', 'mysore', 'hubli', 'kochi', 'cochin', 'trivandrum',
  'thiruvananthapuram', 'kozhikode', 'coimbatore', 'madurai', 'trichy', 'jaipur', 'ahmedabad',
  'surat', 'vadodara', 'nagpur', 'indore', 'bhopal', 'lucknow', 'kanpur', 'chandigarh', 'patna',
  'bhubaneswar', 'visakhapatnam', 'vizag', 'vijayawada', 'warangal', 'guwahati', 'goa', 'panaji',
  'nashik', 'rajkot', 'amritsar', 'dehradun', 'ranchi',
];

export function resolveLocationTier(loc?: Partial<HomeLocation> & { tierOverride?: LocationTier }): PricingTierInfo {
  if (loc?.tierOverride && TIER_CONFIG[loc.tierOverride]) {
    return TIER_CONFIG[loc.tierOverride];
  }
  const combined = `${loc?.area ?? ''} ${loc?.city ?? ''} ${loc?.addressLine ?? ''} ${loc?.landmark ?? ''}`.toLowerCase();

  if (/\b(village|gram|panchayat|rural|taluk|hobli|halli|puram\s+rural)\b/i.test(combined)) {
    return TIER_CONFIG.village;
  }
  if (METRO_CITIES.some((c) => combined.includes(c))) {
    return TIER_CONFIG.metro;
  }
  if (TIER2_CITIES.some((c) => combined.includes(c))) {
    return TIER_CONFIG.tier2;
  }
  if (/\b(town|nagar|colony|mandal|block|suburb)\b/i.test(combined)) {
    return TIER_CONFIG.town;
  }
  return TIER_CONFIG.town;
}

function roundToNearest10(val: number): number {
  return Math.max(50, Math.round(val / 10) * 10);
}

export function getFixedHourlyRate(
  category: TaskCategory,
  loc?: Partial<HomeLocation> & { tierOverride?: LocationTier },
): { hourlyRateInr: number; baseRateInr: number; tierInfo: PricingTierInfo } {
  const tierInfo = resolveLocationTier(loc);
  const baseRateInr = BASE_HOURLY_RATES_INR[category] ?? 249;
  const hourlyRateInr = roundToNearest10(baseRateInr * tierInfo.multiplier);
  return { hourlyRateInr, baseRateInr, tierInfo };
}

export function calculateTaskPrice(
  category: TaskCategory,
  durationMinutes: number,
  loc?: Partial<HomeLocation> & { tierOverride?: LocationTier },
  isEmergency = false,
): {
  totalInr: number;
  hourlyRateInr: number;
  emergencyFeeInr: number;
  tier: LocationTier;
  tierLabel: string;
  multiplier: number;
} {
  const { hourlyRateInr, tierInfo } = getFixedHourlyRate(category, loc);
  const billableMinutes = Math.max(30, durationMinutes);
  const serviceFee = roundToNearest10((hourlyRateInr * billableMinutes) / 60);
  const emergencyFeeInr = isEmergency && category !== 'safety' ? roundToNearest10(150 * tierInfo.multiplier) : 0;

  return {
    totalInr: serviceFee + emergencyFeeInr,
    hourlyRateInr,
    emergencyFeeInr,
    tier: tierInfo.tier,
    tierLabel: tierInfo.label,
    multiplier: tierInfo.multiplier,
  };
}

export function getRateCardForLocation(loc?: Partial<HomeLocation> & { tierOverride?: LocationTier }) {
  const tierInfo = resolveLocationTier(loc);
  const categories: TaskCategory[] = ['pest_control', 'plumbing', 'electrical', 'appliance', 'cooking', 'cleaning', 'errand', 'safety'];
  return {
    tier: tierInfo.tier,
    tierLabel: tierInfo.label,
    multiplier: tierInfo.multiplier,
    description: tierInfo.description,
    rates: Object.fromEntries(
      categories.map((cat) => [cat, roundToNearest10(BASE_HOURLY_RATES_INR[cat] * tierInfo.multiplier)]),
    ) as Record<TaskCategory, number>,
  };
}
