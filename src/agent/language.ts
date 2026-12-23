import type { LanguageCode, TaskCategory, TaskUrgency } from '../types.ts';

export interface LanguageMeta {
  code: LanguageCode;
  name: string;
  nativeName: string;
  speechLocale: string;
  scriptHint: string;
}

export const SUPPORTED_LANGUAGES: LanguageMeta[] = [
  { code: 'en', name: 'English', nativeName: 'English', speechLocale: 'en-IN', scriptHint: 'Latin' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', speechLocale: 'hi-IN', scriptHint: 'Devanagari' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', speechLocale: 'kn-IN', scriptHint: 'Kannada' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', speechLocale: 'te-IN', scriptHint: 'Telugu' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', speechLocale: 'ta-IN', scriptHint: 'Tamil' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', speechLocale: 'ml-IN', scriptHint: 'Malayalam' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', speechLocale: 'mr-IN', scriptHint: 'Devanagari' },
  { code: 'tcu', name: 'Tulu', nativeName: 'ತುಳು', speechLocale: 'kn-IN', scriptHint: 'Kannada / Roman' },
];

export const LANGUAGE_BY_CODE: Record<LanguageCode, LanguageMeta> = Object.fromEntries(
  SUPPORTED_LANGUAGES.map((l) => [l.code, l]),
) as Record<LanguageCode, LanguageMeta>;

export function getLanguageMeta(code?: string): LanguageMeta {
  return LANGUAGE_BY_CODE[(code as LanguageCode) ?? 'en'] ?? LANGUAGE_BY_CODE.en;
}

export function normalizeLanguageCode(input?: string): LanguageCode {
  const lower = (input ?? '').toLowerCase();
  if (lower.startsWith('hi') || lower.includes('hindi')) return 'hi';
  if (lower.startsWith('kn') || lower.includes('kannada')) return 'kn';
  if (lower.startsWith('te') || lower.includes('telugu')) return 'te';
  if (lower.startsWith('ta') || lower.includes('tamil')) return 'ta';
  if (lower.startsWith('ml') || lower.includes('malayalam')) return 'ml';
  if (lower.startsWith('mr') || lower.includes('marathi')) return 'mr';
  if (lower.startsWith('tcu') || lower.includes('tulu')) return 'tcu';
  return 'en';
}

// Lightweight Romanized / code-mixed lexical cues for Indian urban WhatsApp phrasing
const ROMAN_CUES: Record<Exclude<LanguageCode, 'en'>, RegExp[]> = {
  hi: [
    /\b(aaj|kal|subah|dopahar|shaam|nahi|karwani|karna|aa\s+rahi|ho\s+raha|aa\s+raha|bhej\s+do|khana|safai|nal|sabzi|dhua|paani|didi|thoda|bahut|le\s+aana)\b/i,
  ],
  kn: [
    /\b(ivattu|naale|beligge|madhyahna|sanje|banni|beku|maadi|agide|aagide|kalisri|kalsi|nalli|mane|kelasa|adige|current|beega|tumba|neeru|gali|vasane)\b/i,
  ],
  te: [
    /\b(ivvala|repu|udayam|madhyahnam|sayantram|kavali|cheyandi|pampandi|jarigindi|vastundi|intlo|pani|vanta|kullaai|neellu|vaasana|poga|veggies|koncham|thondaraga)\b/i,
  ],
  ta: [
    /\b(innaiku|naalai|kaalai|madhiyam|saayangalam|venum|pannunga|anuppunga|varala|kullai|veedu|velai|samayal|thanni|vasanai|pugai|konjam|seekiram|illai)\b/i,
  ],
  ml: [
    /\b(innu|naale|raavile|uchakku|vaikittu|venam|cheyyamo|ayakkamo|veetil|pani|paachakam|vellam|puka|manam|kurachu|pettennu|illa|koode)\b/i,
  ],
  mr: [
    /\b(aaj|udya|sakali|dupari|sandhyakali|pahije|kara|pathva|yete|nahiye|ghari|kaam|jevan|nal|paani|vaas|dhur|thoda|lavkar|band)\b/i,
  ],
  tcu: [
    /\b(ini|elle|kande|bodu|malpule|kulpule|illa|illad|bale|nooru|neer|vasane|puge|onji|edde|baaji|oottada|kalpule)\b/i,
  ],
};

// Native script disambiguation cues (use words distinctive to Marathi / Tulu to avoid colliding with Hindi / Kannada)
const MARATHI_DEVANAGARI = /[ळ]|(?:आहे|पाहिजे|करा|पाठवा|उद्या|सकाळी|सायंकाळी|संध्याकाळी|पाणी|धूर|जेवण|नळ)/;
const TULU_KANNADA_SCRIPT = /(?:ಬೋಡು|ಮಲ್ಪುಲೆ|ಇಲ್ಲಡ್|ಇನಿ\b|ಎಲ್ಲೆ|ನೀರ್|ಪುಗೆ|ಬರ್ಪುಂಡು|ಆಂಡ್|ಒಂಜಿ|ತೂಲೆ|ಕಲ್ಪುಲೆ|ಪಾತೆರ್ಲೆ)/;

export function detectMessageLanguage(
  text: string,
  fallbackPreference: LanguageCode = 'en',
): { code: LanguageCode; method: 'unicode_script' | 'romanized_lexicon' | 'preference_fallback'; label: string } {
  const sample = text.trim();

  // 1. Native Unicode script detection (fast, deterministic, zero-cost)
  if (/[\u0C00-\u0C7F]/.test(sample)) {
    return { code: 'te', method: 'unicode_script', label: `${LANGUAGE_BY_CODE.te.nativeName} (Telugu script)` };
  }
  if (/[\u0B80-\u0BFF]/.test(sample)) {
    return { code: 'ta', method: 'unicode_script', label: `${LANGUAGE_BY_CODE.ta.nativeName} (Tamil script)` };
  }
  if (/[\u0D00-\u0D7F]/.test(sample)) {
    return { code: 'ml', method: 'unicode_script', label: `${LANGUAGE_BY_CODE.ml.nativeName} (Malayalam script)` };
  }
  if (/[\u0C80-\u0CFF]/.test(sample)) {
    const isTulu = TULU_KANNADA_SCRIPT.test(sample);
    const code: LanguageCode = isTulu ? 'tcu' : 'kn';
    return {
      code,
      method: 'unicode_script',
      label: isTulu ? `${LANGUAGE_BY_CODE.tcu.nativeName} (Tulu / Kannada script)` : `${LANGUAGE_BY_CODE.kn.nativeName} (Kannada script)`,
    };
  }
  if (/[\u0900-\u097F]/.test(sample)) {
    const isMarathi = MARATHI_DEVANAGARI.test(sample);
    const code: LanguageCode = isMarathi ? 'mr' : 'hi';
    return {
      code,
      method: 'unicode_script',
      label: isMarathi ? `${LANGUAGE_BY_CODE.mr.nativeName} (Devanagari / Marathi)` : `${LANGUAGE_BY_CODE.hi.nativeName} (Devanagari / Hindi)`,
    };
  }

  // 2. Romanized / code-mixed lexical scoring (e.g. Hinglish, Kanglish, Teluglish, Tanglish, Manglish, Tulu)
  let bestCode: LanguageCode | null = null;
  let bestScore = 0;

  for (const [code, regexes] of Object.entries(ROMAN_CUES) as [Exclude<LanguageCode, 'en'>, RegExp[]][]) {
    let score = 0;
    for (const re of regexes) {
      const globalRe = new RegExp(re.source, 'gi');
      const matches = sample.match(globalRe);
      if (matches) score += matches.length;
    }
    if (score > bestScore) {
      bestScore = score;
      bestCode = code;
    }
  }

  // Prefer the user's own selected regional language on ties
  if (bestCode && bestScore >= 1) {
    // Disambiguate shared words like "aaj"/"paani"/"nal" between Hindi and Marathi using preference
    if (bestScore === 1 && fallbackPreference !== 'en' && (ROMAN_CUES[fallbackPreference]?.some((r) => r.test(sample)))) {
      bestCode = fallbackPreference;
    }
    const meta = LANGUAGE_BY_CODE[bestCode];
    return {
      code: bestCode,
      method: 'romanized_lexicon',
      label: `${meta.name} / Code-mix`,
    };
  }

  const fb = getLanguageMeta(fallbackPreference);
  return {
    code: 'en',
    method: 'preference_fallback',
    label: fallbackPreference === 'en' ? 'English' : `English (UI: ${fb.name})`,
  };
}

// Concise localized WhatsApp templates for resident updates & pro dispatches
interface MsgTemplates {
  confirmed: (pro: string, title: string, start: string, end: string) => string;
  critical: (advice: string, pro: string | null, start: string, end: string) => string;
  proAssign: (name: string, title: string, home: string, start: string, end: string, mins: number) => string;
  proCritical: (home: string, title: string, start: string, end: string, flags: string) => string;
  unassigned: (title: string, cat: TaskCategory, urg: TaskUrgency) => string;
}

const TEMPLATES: Record<LanguageCode, MsgTemplates> = {
  en: {
    confirmed: (pro, title, start, end) => `Confirmed: ${pro} is scheduled for "${title}" from ${start} to ${end}.`,
    critical: (advice, pro, start, end) =>
      pro
        ? `🚨 CRITICAL SAFETY ALERT: ${advice} Emergency dispatch sent to ${pro} (${start}–${end}). Ops notified.`
        : `🚨 CRITICAL SAFETY ALERT: ${advice} Escalated immediately to human ops & emergency services.`,
    proAssign: (name, title, home, start, end, mins) =>
      `Hi ${name}, assigned: "${title}" at ${home}, ${start}–${end} (~${mins} min).`,
    proCritical: (home, title, start, end, flags) =>
      `🚨 PRIORITY DISPATCH (${home}): ${title}. Window ${start}–${end}. Hazard: ${flags}. Call resident on arrival.`,
    unassigned: (title, cat, urg) =>
      `Logged "${title}" (${cat}, ${urg} priority). No conflict-free skilled pro slot right now — queued for ops confirmation.`,
  },
  hi: {
    confirmed: (pro, title, start, end) =>
      `पक्का हो गया: ${pro} आज ${start}–${end} बजे "${title}" के लिए आएँगे।`,
    critical: (advice, pro, start, end) =>
      pro
        ? `🚨 गंभीर सुरक्षा चेतावनी: ${advice} आपातकालीन मदद के लिए ${pro} (${start}–${end}) को भेजा गया है।`
        : `🚨 गंभीर सुरक्षा चेतावनी: ${advice} तुरंत ऑप्स टीम और इमरजेंसी सेवा को सूचित किया गया है।`,
    proAssign: (name, title, home, start, end, mins) =>
      `नमस्ते ${name}, नया काम: ${home} पर "${title}", समय ${start}–${end} (~${mins} मिनट)।`,
    proCritical: (home, title, start, end, flags) =>
      `🚨 जरूरी आपातकालीन काम (${home}): ${title}, समय ${start}–${end}। खतरा: ${flags}। निकलते समय कॉल करें।`,
    unassigned: (title, cat, urg) =>
      `"${title}" (${cat}, ${urg}) दर्ज कर लिया है। अभी कोई खाली प्रो उपलब्ध नहीं है — ऑप्स टीम जल्द कन्फर्म करेगी।`,
  },
  kn: {
    confirmed: (pro, title, start, end) =>
      `ಖಚಿತವಾಗಿದೆ: ${pro} ಅವರು "${title}" ಕೆಲಸಕ್ಕೆ ${start}–${end} ಸಮಯದಲ್ಲಿ ಬರಲಿದ್ದಾರೆ.`,
    critical: (advice, pro, start, end) =>
      pro
        ? `🚨 ತುರ್ತು ಸುರಕ್ಷತಾ ಎಚ್ಚರಿಕೆ: ${advice} ತಕ್ಷಣದ ಸಹಾಯಕ್ಕೆ ${pro} (${start}–${end}) ಅವರನ್ನು ಕಳುಹಿಸಲಾಗಿದೆ.`
        : `🚨 ತುರ್ತು ಸುರಕ್ಷತಾ ಎಚ್ಚರಿಕೆ: ${advice} ತಕ್ಷಣ ಆಪ್ಸ್ ತಂಡ ಮತ್ತು ತುರ್ತು ಸೇವೆಗೆ ತಿಳಿಸಲಾಗಿದೆ.`,
    proAssign: (name, title, home, start, end, mins) =>
      `ನಮಸ್ಕಾರ ${name}, ಹೊಸ ಕೆಲಸ: ${home} ನಲ್ಲಿ "${title}", ಸಮಯ ${start}–${end} (~${mins} ನಿಮಿಷ).`,
    proCritical: (home, title, start, end, flags) =>
      `🚨 ತುರ್ತು ಡಿಸ್ಪ್ಯಾಚ್ (${home}): ${title}, ಸಮಯ ${start}–${end}. ಅಪಾಯ: ${flags}. ಹೊರಡುವಾಗ ಕರೆ ಮಾಡಿ.`,
    unassigned: (title, cat, urg) =>
      `"${title}" (${cat}, ${urg}) ದಾಖಲಾಗಿದೆ. ಈಗ ಖಾಲಿ ತಜ್ಞರಿಲ್ಲ — ಆಪ್ಸ್ ತಂಡ ಶೀಘ್ರದಲ್ಲಿ ಖಚಿತಪಡಿಸಲಿದೆ.`,
  },
  te: {
    confirmed: (pro, title, start, end) =>
      `నిర్ధారించబడింది: ${pro} "${title}" కోసం ${start}–${end} మధ్య వస్తారు.`,
    critical: (advice, pro, start, end) =>
      pro
        ? `🚨 అత్యవసర భద్రతా హెచ్చరిక: ${advice} తక్షణ సహాయం కోసం ${pro} (${start}–${end}) ని పంపించాము.`
        : `🚨 అత్యవసర భద్రతా హెచ్చరిక: ${advice} వెంటనే ఆప్స్ బృందానికి & అత్యవసర సేవలకు తెలియజేశాము.`,
    proAssign: (name, title, home, start, end, mins) =>
      `నమస్కారం ${name}, కొత్త పని: ${home} వద్ద "${title}", సమయం ${start}–${end} (~${mins} నిమిషాలు).`,
    proCritical: (home, title, start, end, flags) =>
      `🚨 అత్యవసర పని (${home}): ${title}, సమయం ${start}–${end}. ప్రమాదం: ${flags}. బయలుదేరే ముందు కాల్ చేయండి.`,
    unassigned: (title, cat, urg) =>
      `"${title}" (${cat}, ${urg}) నమోదు చేశాము. ప్రస్తుతం ఖాళీ స్లాట్ లేదు — ఆప్స్ బృందం త్వరలో కన్ఫర్మ్ చేస్తుంది.`,
  },
  ta: {
    confirmed: (pro, title, start, end) =>
      `உறுதிசெய்யப்பட்டது: ${pro} "${title}" பணிக்காக ${start}–${end} நேரத்தில் வருவார்.`,
    critical: (advice, pro, start, end) =>
      pro
        ? `🚨 அவசர பாதுகாப்பு எச்சரிக்கை: ${advice} உடனடி உதவிக்காக ${pro} (${start}–${end}) அனுப்பப்பட்டுள்ளார்.`
        : `🚨 அவசர பாதுகாப்பு எச்சரிக்கை: ${advice} உடனடியாக ஆப்ஸ் குழுவிற்கு தெரிவிக்கப்பட்டுள்ளது.`,
    proAssign: (name, title, home, start, end, mins) =>
      `வணக்கம் ${name}, புதிய பணி: ${home} இல் "${title}", நேரம் ${start}–${end} (~${mins} நிமிடம்).`,
    proCritical: (home, title, start, end, flags) =>
      `🚨 அவசர பணி (${home}): ${title}, நேரம் ${start}–${end}. ஆபத்து: ${flags}. கிளம்பும்போது அழைக்கவும்.`,
    unassigned: (title, cat, urg) =>
      `"${title}" (${cat}, ${urg}) பதிவு செய்யப்பட்டது. இப்போது காலியான நிபுணர் இல்லை — ஆப்ஸ் குழு விரைவில் உறுதிப்படுத்தும்.`,
  },
  ml: {
    confirmed: (pro, title, start, end) =>
      `സ്ഥിരീകരിച്ചു: ${pro} "${title}" എന്ന ജോലിക്കായി ${start}–${end} സമയത്ത് എത്തും.`,
    critical: (advice, pro, start, end) =>
      pro
        ? `🚨 അടിയന്തിര സുരക്ഷാ മുന്നറിയിപ്പ്: ${advice} അടിയന്തിര സഹായത്തിനായി ${pro} (${start}–${end}) അയച്ചിട്ടുണ്ട്.`
        : `🚨 അടിയന്തിര സുരക്ഷാ മുന്നറിയിപ്പ്: ${advice} ഉടൻ തന്നെ ഓപ്‌സ് ടീമിനെ അറിയിച്ചിട്ടുണ്ട്.`,
    proAssign: (name, title, home, start, end, mins) =>
      `നമസ്കാരം ${name}, പുതിയ ജോലി: ${home} ൽ "${title}", സമയം ${start}–${end} (~${mins} മിനിറ്റ്).`,
    proCritical: (home, title, start, end, flags) =>
      `🚨 അടിയന്തിര ജോലി (${home}): ${title}, സമയം ${start}–${end}. അപകടം: ${flags}. പുറപ്പെടുമ്പോൾ വിളിക്കുക.`,
    unassigned: (title, cat, urg) =>
      `"${title}" (${cat}, ${urg}) രേഖപ്പെടുത്തിയിട്ടുണ്ട്. ഇപ്പോൾ സ്ലോട്ട് ലഭ്യമല്ല — ഓപ്‌സ് ടീം ഉടൻ അറിയിക്കും.`,
  },
  mr: {
    confirmed: (pro, title, start, end) =>
      `निश्चित झाले: ${pro} आज ${start}–${end} दरम्यान "${title}" साठी येतील.`,
    critical: (advice, pro, start, end) =>
      pro
        ? `🚨 तातडीचा सुरक्षा इशारा: ${advice} मदतीसाठी ${pro} (${start}–${end}) यांना पाठवले आहे.`
        : `🚨 तातडीचा सुरक्षा इशारा: ${advice} तात्काळ ऑप्स टीम आणि आपत्कालीन सेवेला कळवले आहे.`,
    proAssign: (name, title, home, start, end, mins) =>
      `नमस्कार ${name}, नवीन काम: ${home} येथे "${title}", वेळ ${start}–${end} (~${mins} मिनिटे).`,
    proCritical: (home, title, start, end, flags) =>
      `🚨 तातडीचे काम (${home}): ${title}, वेळ ${start}–${end}. धोका: ${flags}. निघताना कॉल करा.`,
    unassigned: (title, cat, urg) =>
      `"${title}" (${cat}, ${urg}) नोंदवले आहे. सध्या मोकळा तज्ञ उपलब्ध नाही — ऑप्स टीम लवकरच कळवेल.`,
  },
  tcu: {
    confirmed: (pro, title, start, end) =>
      `ಖಚಿತ ಆಂಡ್: ${pro} "${title}" ಕೆಲಸಗು ${start}–${end} ಗ್ ಬರ್ಪೆರ್.`,
    critical: (advice, pro, start, end) =>
      pro
        ? `🚨 ತುರ್ತು ಸುರಕ್ಷತಾ ಎಚ್ಚರಿಕೆ: ${advice} ಸಹಾಯಗು ${pro} (${start}–${end}) ನು ಕಡಪುಡ್ದ. `
        : `🚨 ತುರ್ತು ಸುರಕ್ಷತಾ ಎಚ್ಚರಿಕೆ: ${advice} ತುರ್ತು ತಂಡಗು ತಿಳಿಸಾಯಿನ.`,
    proAssign: (name, title, home, start, end, mins) =>
      `ನಮಸ್ಕಾರ ${name}, ಪೊಸ ಕೆಲಸ: ${home} ಡ್ "${title}", ಸಮಯ ${start}–${end} (~${mins} ನಿಮಿಷ).`,
    proCritical: (home, title, start, end, flags) =>
      `🚨 ತುರ್ತು ಕೆಲಸ (${home}): ${title}, ಸಮಯ ${start}–${end}. ಅಪಾಯ: ${flags}. ಬರ್ನಗ ಕಾಲ್ ಮಲ್ಪುಲೆ.`,
    unassigned: (title, cat, urg) =>
      `"${title}" (${cat}, ${urg}) ದಾಖಲ ಆಂಡ್. ಇತ್ತೆ ಖಾಲಿ ಸ್ಲಾಟ್ ಇಜ್ಜಿ — ತಂಡ ಶೀಘ್ರ ತಿಳಿಸುವುಂಡು.`,
  },
};

export function formatResidentMessage(
  lang: LanguageCode,
  params: {
    isCritical: boolean;
    advice?: string;
    proName: string | null;
    title: string;
    category: TaskCategory;
    urgency: TaskUrgency;
    start: string;
    end: string;
    conflictsAvoided?: string[];
  },
): string {
  const tpl = TEMPLATES[lang] ?? TEMPLATES.en;
  if (params.isCritical) {
    return tpl.critical(params.advice ?? 'Isolate the hazard immediately.', params.proName, params.start, params.end);
  }
  if (!params.proName) {
    return tpl.unassigned(params.title, params.category, params.urgency);
  }
  const base = tpl.confirmed(params.proName, params.title, params.start, params.end);
  if (lang === 'en' && params.conflictsAvoided?.length) {
    return `${base.replace(/\.$/, '')} (${params.conflictsAvoided[0]}).`;
  }
  return base;
}

export function formatProMessage(
  lang: LanguageCode,
  params: {
    isCritical: boolean;
    proFirstName: string;
    householdName: string;
    title: string;
    start: string;
    end: string;
    estimatedMinutes: number;
    safetyFlags: string[];
  },
): string {
  const tpl = TEMPLATES[lang] ?? TEMPLATES.en;
  if (params.isCritical) {
    return tpl.proCritical(
      params.householdName,
      params.title,
      params.start,
      params.end,
      params.safetyFlags.join(', ') || 'critical',
    );
  }
  return tpl.proAssign(
    params.proFirstName,
    params.title,
    params.householdName,
    params.start,
    params.end,
    params.estimatedMinutes,
  );
}
