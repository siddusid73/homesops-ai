import type { PipelineResult } from '../types.ts';

export type FraudAction = 'allow' | 'hold_for_verification' | 'block_for_review';
export type FraudRiskLevel = 'low' | 'medium' | 'high';

export interface FraudAssessment {
  riskScore: number; // 0-100
  riskLevel: FraudRiskLevel;
  action: FraudAction;
  reasons: string[];
  flags: string[];
}

interface FraudRule {
  flag: string;
  weight: number;
  reason: string;
  patterns: RegExp[];
}

const FRAUD_RULES: FraudRule[] = [
  {
    flag: 'gift_card_or_crypto_scam',
    weight: 70,
    reason: 'Requests gift cards, vouchers, or crypto purchase (classic errand scam).',
    patterns: [
      /\b(gift\s*card|google\s*play\s*card|amazon\s*pay\s*voucher|itunes\s*card|steam\s*card|crypto|bitcoin|usdt)\b/i,
    ],
  },
  {
    flag: 'credential_or_otp_theft',
    weight: 65,
    reason: 'Asks worker to share OTP, PIN, bank details, or account verification.',
    patterns: [
      /\b(send|share|tell|forward|give)\s+(me\s+)?(your\s+|the\s+)?(otp|pin|cvv|password|bank\s*details|upi\s*pin|aadhaar|pan\s*card)\b/i,
      /\b(otp|cvv|upi\s*pin)\b.*\b(whatsapp|urgent|send|share|verify)\b/i,
    ],
  },
  {
    flag: 'phishing_link',
    weight: 60,
    reason: 'Contains suspicious link or shortened URL.',
    patterns: [
      /\b(bit\.ly|tinyurl\.com|t\.co|rb\.gy|shorturl\.at|is\.gd)\/\S+/i,
      /https?:\/\/[^\s]*(verify|claim|refund|kyc|login|bonus|prize)[^\s]*/i,
    ],
  },
  {
    flag: 'off_app_cash_transfer',
    weight: 45,
    reason: 'Requests off-app cash handoff, urgent UPI transfer, or unverified payment outside the platform.',
    patterns: [
      /\b(bring|carry|lend|transfer|send)\s+(?:rs\.?|inr|₹)?\s*\d{3,6}\s*(cash|upi|gpay|phonepe|paytm|advance|change)?\b/i,
      /\b(pay\s*me\s*outside|off[- ]?app|bypass\s*app|direct\s*upi|send\s*money\s*first)\b/i,
      /\b(buy|pick\s*up)\s+.*(rs\.?|inr|₹)\s*[2-9]\d{3,}/i,
    ],
  },
  {
    flag: 'impersonation_social_eng',
    weight: 50,
    reason: 'Claims admin/KYC/customer-care authority inside a normal service request.',
    patterns: [
      /\b(account\s*suspended|kyc\s*expired|claim\s*refund|lottery|prize\s*won|i\s*am\s*from\s*(customer\s*care|head\s*office|admin))\b/i,
    ],
  },
];

function isGibberishOrSpam(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length < 4) return true;

  // Ignore non-Latin scripts (Hindi/Kannada/Telugu/Tamil/Malayalam/etc.) — they are NOT gibberish!
  const hasIndicOrArabic = /[\u0600-\u06FF\u0900-\u0DFF]/.test(trimmed);
  if (hasIndicOrArabic) return false;

  // Repeated same character (e.g. "aaaaaaa" or "xxxxxxx")
  if (/(.)\1{5,}/i.test(trimmed)) return true;

  // Only digits/punctuation
  const letters = trimmed.replace(/[^a-zA-Z]/g, '');
  if (letters.length < 3) return true;

  // Keyboard mash / consonant-heavy tokens without vowels
  const words = trimmed.split(/\s+/).filter((w) => w.length >= 4);
  if (words.length > 0) {
    const weirdWords = words.filter((w) => {
      const alpha = w.replace(/[^a-zA-Z]/g, '');
      if (alpha.length < 6) return false;
      const vowelCount = (alpha.match(/[aeiou]/gi) ?? []).length;
      return vowelCount === 0 || vowelCount / alpha.length < 0.14;
    });
    if (weirdWords.length === words.length) return true;
  }

  return false;
}

/**
 * Deterministic Trust & Fraud Risk Check:
 * Scores scam patterns, phishing links, gibberish spam, and rapid-fire velocity abuse
 * while ensuring legitimate first-time safety emergencies are never silenced.
 */
export function assessFraudRisk(
  message: string,
  recentTraces: PipelineResult[] = [],
  hasLifeSafetyHazard = false,
): FraudAssessment {
  let score = 0;
  const reasons: string[] = [];
  const flags: string[] = [];

  for (const rule of FRAUD_RULES) {
    if (rule.patterns.some((re) => re.test(message))) {
      score += rule.weight;
      reasons.push(rule.reason);
      flags.push(rule.flag);
    }
  }

  if (isGibberishOrSpam(message) && flags.length === 0) {
    score += 55;
    reasons.push('Message looks like gibberish, keyboard-mash, or empty spam.');
    flags.push('gibberish_spam');
  }

  // Velocity check: repeated identical or burst submissions in the last 2 minutes
  const nowMs = Date.now();
  const normalized = message.trim().toLowerCase();
  const recentWindow = recentTraces.filter((t) => {
    const ts = Date.parse(t.createdAt);
    return Number.isFinite(ts) && nowMs - ts <= 2 * 60 * 1000;
  });

  const duplicateCount = recentWindow.filter(
    (t) => t.inputMessage.trim().toLowerCase() === normalized,
  ).length;
  if (duplicateCount >= 2) {
    score += 35;
    reasons.push(`Duplicate request submitted ${duplicateCount + 1} times within 2 minutes (possible spam/bot burst).`);
    flags.push('velocity_duplicate_burst');
  } else if (recentWindow.length >= 6) {
    score += 25;
    reasons.push(`High request frequency (${recentWindow.length + 1} runs in 2 min) — rate check triggered.`);
    flags.push('velocity_rate_burst');
  }

  const riskScore = Math.min(100, score);

  // Never suppress a genuine first-time safety emergency unless it also has strong scam signals
  const hasHardScam = flags.some(
    (f) => f === 'gift_card_or_crypto_scam' || f === 'credential_or_otp_theft' || f === 'phishing_link',
  );
  if (hasLifeSafetyHazard && !hasHardScam) {
    return {
      riskScore: Math.min(riskScore, 25),
      riskLevel: 'low',
      action: 'allow',
      reasons: reasons.length ? [...reasons, 'Safety-first rule: genuine hazard is always escalated.'] : [],
      flags,
    };
  }

  if (riskScore >= 60) {
    return {
      riskScore,
      riskLevel: 'high',
      action: 'block_for_review',
      reasons,
      flags,
    };
  }
  if (riskScore >= 35) {
    return {
      riskScore,
      riskLevel: 'medium',
      action: 'hold_for_verification',
      reasons,
      flags,
    };
  }
  return {
    riskScore,
    riskLevel: 'low',
    action: 'allow',
    reasons,
    flags,
  };
}
