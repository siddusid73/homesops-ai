import type { HomeLocation, LanguageCode, TaskCategory, TaskUrgency } from '../types.ts';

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
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', speechLocale: 'bn-IN', scriptHint: 'Bengali' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', speechLocale: 'gu-IN', scriptHint: 'Gujarati' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', speechLocale: 'pa-IN', scriptHint: 'Gurmukhi' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ', speechLocale: 'or-IN', scriptHint: 'Odia' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া', speechLocale: 'as-IN', scriptHint: 'Bengali-Assamese' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', speechLocale: 'ur-IN', scriptHint: 'Perso-Arabic' },
  { code: 'kok', name: 'Konkani', nativeName: 'कोंकणी', speechLocale: 'kok-IN', scriptHint: 'Devanagari' },
  { code: 'tcu', name: 'Tulu', nativeName: 'ತುಳು', speechLocale: 'kn-IN', scriptHint: 'Kannada / Roman' },
];

export const LANGUAGE_BY_CODE: Record<LanguageCode, LanguageMeta> = Object.fromEntries(
  SUPPORTED_LANGUAGES.map((l) => [l.code, l]),
) as Record<LanguageCode, LanguageMeta>;

export function getLanguageMeta(code?: string): LanguageMeta {
  return LANGUAGE_BY_CODE[(code as LanguageCode) ?? 'en'] ?? LANGUAGE_BY_CODE.en;
}

const ROMAN_CUES: Record<Exclude<LanguageCode, 'en'>, RegExp[]> = {
  hi: [/\b(aaj|kal|subah|dopahar|shaam|nahi|karwani|karna|aa\s+rahi|ho\s+raha|aa\s+raha|bhej\s+do|khana|safai|nal|sabzi|dhua|paani|didi|thoda|bahut|le\s+aana)\b/i],
  kn: [/\b(ivattu|naale|beligge|madhyahna|sanje|banni|beku|maadi|agide|aagide|kalisri|kalsi|nalli|mane|kelasa|adige|beega|tumba|neeru|gali|vasane)\b/i],
  te: [/\b(ivvala|repu|udayam|madhyahnam|sayantram|kavali|cheyandi|pampandi|jarigindi|vastundi|intlo|pani|vanta|kullaai|neellu|vaasana|poga|koncham|thondaraga)\b/i],
  ta: [/\b(innaiku|naalai|kaalai|madhiyam|saayangalam|venum|pannunga|anuppunga|varala|kullai|veedu|velai|samayal|thanni|vasanai|pugai|konjam|seekiram|illai)\b/i],
  ml: [/\b(innu|naale|raavile|uchakku|vaikittu|venam|cheyyamo|ayakkamo|veetil|paachakam|vellam|puka|manam|kurachu|pettennu|illa|koode)\b/i],
  mr: [/\b(udya|sakali|dupari|sandhyakali|pahije|pathva|yete|nahiye|ghari|kaam|jevan|vaas|dhur|lavkar)\b/i],
  bn: [/\b(aajke|kaalke|sokal|bikel|dorkar|korben|pathan|barite|ranna|kaaj|jol|gondho|dhoa|ektu|taratari)\b/i],
  gu: [/\b(aaje|kaale|savaare|bapore|saanje|joie|karo|moklo|ghare|rasoi|kaam|paani|vaas|dhumado|jaldi)\b/i],
  pa: [/\b(ajj|bhalke|savere|dupahire|shaam|chahida|karo|bhejo|ghar|khaana|kamm|paani|dhooan|cheti)\b/i],
  or: [/\b(aaji|kaali|sakaala|madhyahna|sanjha|darkaar|karantu|pathaantu|ghare|randhaa|kaama|paani|gandha|dhuaan)\b/i],
  as: [/\b(aaji|kaali|raatipuwa|godhuli|laage|kora|patha|ghorot|bhaat|kaam|paani|gondh|dhua)\b/i],
  ur: [/\b(aaj|abhi|zaroorat|bhej\s+den|karwana|ghar|khana|paani|badboo|dhua|jaldi|baraye)\b/i],
  kok: [/\b(aaz|faalya|sakaali|saanz|jaai|kara|dhaad|ghara|jevan|kaam|udak|vas|dhuvor|veggin)\b/i],
  tcu: [/\b(ini|elle|kande|bodu|malpule|kulpule|illad|bale|neer|vasane|puge|onji|edde|baaji|oottada|kalpule)\b/i],
};

// Distinctive markers for languages sharing a Unicode script
const MARATHI_DEVANAGARI = /[ळ]|(?:आहे|पाहिजे|करा|पाठवा|उद्या|सकाळी|सायंकाळी|संध्याकाळी|पाणी|धूर|जेवण|नळ)/;
const KONKANI_DEVANAGARI = /(?:जाई|धाड|घरा|उदक|फात्या|सांज|वेग्गिन)/;
const ASSAMESE_SCRIPT = /[ৰৱ]|(?:লাগে|ঘৰত|পানী|ধোঁৱা|কৰা|পঠাওক)/;
const TULU_KANNADA_SCRIPT = /(?:ಬೋಡು|ಮಲ್ಪುಲೆ|ಇಲ್ಲಡ್|ಇನಿ\b|ಎಲ್ಲೆ|ನೀರ್|ಪುಗೆ|ಬರ್ಪುಂಡು|ಆಂಡ್|ಒಂಜಿ|ತೂಲೆ|ಕಲ್ಪುಲೆ|ಪಾತೆರ್ಲೆ)/;

export function detectMessageLanguage(
  text: string,
  fallbackPreference: LanguageCode = 'en',
): { code: LanguageCode; method: 'unicode_script' | 'romanized_lexicon' | 'preference_fallback'; label: string } {
  const sample = text.trim();

  // 1. Native Unicode script detection (instant, zero-cost)
  if (/[\u0C00-\u0C7F]/.test(sample)) {
    return { code: 'te', method: 'unicode_script', label: `${LANGUAGE_BY_CODE.te.nativeName} (Telugu script)` };
  }
  if (/[\u0B80-\u0BFF]/.test(sample)) {
    return { code: 'ta', method: 'unicode_script', label: `${LANGUAGE_BY_CODE.ta.nativeName} (Tamil script)` };
  }
  if (/[\u0D00-\u0D7F]/.test(sample)) {
    return { code: 'ml', method: 'unicode_script', label: `${LANGUAGE_BY_CODE.ml.nativeName} (Malayalam script)` };
  }
  if (/[\u0A80-\u0AFF]/.test(sample)) {
    return { code: 'gu', method: 'unicode_script', label: `${LANGUAGE_BY_CODE.gu.nativeName} (Gujarati script)` };
  }
  if (/[\u0A00-\u0A7F]/.test(sample)) {
    return { code: 'pa', method: 'unicode_script', label: `${LANGUAGE_BY_CODE.pa.nativeName} (Gurmukhi / Punjabi)` };
  }
  if (/[\u0B00-\u0B7F]/.test(sample)) {
    return { code: 'or', method: 'unicode_script', label: `${LANGUAGE_BY_CODE.or.nativeName} (Odia script)` };
  }
  if (/[\u0600-\u06FF]/.test(sample)) {
    return { code: 'ur', method: 'unicode_script', label: `${LANGUAGE_BY_CODE.ur.nativeName} (Urdu script)` };
  }
  if (/[\u0980-\u09FF]/.test(sample)) {
    const isAssamese = ASSAMESE_SCRIPT.test(sample);
    const code: LanguageCode = isAssamese ? 'as' : 'bn';
    return { code, method: 'unicode_script', label: `${LANGUAGE_BY_CODE[code].nativeName} (${LANGUAGE_BY_CODE[code].name})` };
  }
  if (/[\u0C80-\u0CFF]/.test(sample)) {
    const isTulu = TULU_KANNADA_SCRIPT.test(sample);
    const code: LanguageCode = isTulu ? 'tcu' : 'kn';
    return { code, method: 'unicode_script', label: `${LANGUAGE_BY_CODE[code].nativeName} (${LANGUAGE_BY_CODE[code].name})` };
  }
  if (/[\u0900-\u097F]/.test(sample)) {
    const code: LanguageCode = KONKANI_DEVANAGARI.test(sample)
      ? 'kok'
      : MARATHI_DEVANAGARI.test(sample)
        ? 'mr'
        : 'hi';
    return { code, method: 'unicode_script', label: `${LANGUAGE_BY_CODE[code].nativeName} (${LANGUAGE_BY_CODE[code].name})` };
  }

  // 2. Romanized / code-mixed lexical scoring
  let bestCode: LanguageCode | null = null;
  let bestScore = 0;
  for (const [code, regexes] of Object.entries(ROMAN_CUES) as [Exclude<LanguageCode, 'en'>, RegExp[]][]) {
    let score = 0;
    for (const re of regexes) {
      const matches = sample.match(new RegExp(re.source, 'gi'));
      if (matches) score += matches.length;
    }
    if (score > bestScore) {
      bestScore = score;
      bestCode = code;
    }
  }

  if (bestCode && bestScore >= 1) {
    if (bestScore === 1 && fallbackPreference !== 'en' && ROMAN_CUES[fallbackPreference]?.some((r) => r.test(sample))) {
      bestCode = fallbackPreference;
    }
    const meta = LANGUAGE_BY_CODE[bestCode];
    return { code: bestCode, method: 'romanized_lexicon', label: `${meta.name} / Code-mix` };
  }

  const fb = getLanguageMeta(fallbackPreference);
  return {
    code: 'en',
    method: 'preference_fallback',
    label: fallbackPreference === 'en' ? 'English' : `English (UI: ${fb.name})`,
  };
}

interface MsgTemplates {
  confirmed: (pro: string, title: string, start: string, end: string, cost: number, otp: string) => string;
  critical: (advice: string, pro: string | null, start: string, end: string) => string;
  proAssign: (name: string, title: string, loc: string, start: string, end: string, mins: number, mapUrl: string) => string;
  proCritical: (loc: string, title: string, start: string, end: string, flags: string, mapUrl: string) => string;
  unassigned: (title: string, cat: TaskCategory, urg: TaskUrgency) => string;
}

const TEMPLATES: Record<LanguageCode, MsgTemplates> = {
  en: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `Confirmed: ${pro} is scheduled for "${title}" (${start}–${end}). Est. ₹${cost} · Arrival OTP: ${otp}.`,
    critical: (advice, pro, start, end) =>
      pro ? `CRITICAL SAFETY ALERT: ${advice} Emergency dispatch sent to ${pro} (${start}–${end}).` : `CRITICAL SAFETY ALERT: ${advice} Escalated immediately to ops & emergency services.`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `Hi ${name}, assigned: "${title}" at ${loc}, ${start}–${end} (~${mins} min). Directions: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `PRIORITY DISPATCH (${loc}): ${title}. Window ${start}–${end}. Hazard: ${flags}. Call resident now. Directions: ${map}`,
    unassigned: (title, cat, urg) => `Logged "${title}" (${cat}, ${urg}). No skilled pro free right now — queued for ops confirmation.`,
  },
  hi: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `पक्का हो गया: ${pro} "${title}" के लिए ${start}–${end} बजे आएँगे। अनुमानित ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `गंभीर सुरक्षा चेतावनी: ${advice} आपातकालीन मदद के लिए ${pro} (${start}–${end}) भेजे गए हैं।` : `गंभीर सुरक्षा चेतावनी: ${advice} तुरंत ऑप्स टीम को सूचित किया गया है।`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `नमस्ते ${name}, काम: ${loc} पर "${title}", समय ${start}–${end} (~${mins} मिनट)। मैप: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `आपातकालीन काम (${loc}): ${title}, समय ${start}–${end}। खतरा: ${flags}। रास्ता: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) दर्ज किया गया है। अभी खाली प्रो उपलब्ध नहीं है।`,
  },
  kn: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `ಖಚಿತವಾಗಿದೆ: ${pro} "${title}" ಕೆಲಸಕ್ಕೆ ${start}–${end} ಸಮಯದಲ್ಲಿ ಬರಲಿದ್ದಾರೆ. ಅಂದಾಜು ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `ತುರ್ತು ಸುರಕ್ಷತಾ ಎಚ್ಚರಿಕೆ: ${advice} ${pro} (${start}–${end}) ಅವರನ್ನು ಕಳುಹಿಸಲಾಗಿದೆ.` : `ತುರ್ತು ಸುರಕ್ಷತಾ ಎಚ್ಚರಿಕೆ: ${advice} ಆಪ್ಸ್ ತಂಡಕ್ಕೆ ತಿಳಿಸಲಾಗಿದೆ.`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `ನಮಸ್ಕಾರ ${name}, ಕೆಲಸ: ${loc} ನಲ್ಲಿ "${title}", ಸಮಯ ${start}–${end} (~${mins} ನಿಮಿಷ). ದಾರಿ: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `ತುರ್ತು ಡಿಸ್ಪ್ಯಾಚ್ (${loc}): ${title}, ${start}–${end}. ಅಪಾಯ: ${flags}. ಮ್ಯಾಪ್: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) ದಾಖಲಾಗಿದೆ. ಶೀಘ್ರದಲ್ಲಿ ಖಚಿತಪಡಿಸಲಾಗುವುದು.`,
  },
  te: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `నిర్ధారించబడింది: ${pro} "${title}" కోసం ${start}–${end} మధ్య వస్తారు. అంచనా ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `అత్యవసర భద్రతా హెచ్చరిక: ${advice} ${pro} (${start}–${end}) ని పంపించాము.` : `అత్యవసర భద్రతా హెచ్చరిక: ${advice} ఆప్స్ బృందానికి తెలియజేశాము.`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `నమస్కారం ${name}, పని: ${loc} వద్ద "${title}", సమయం ${start}–${end} (~${mins} నిమిషాలు). మ్యాప్: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `అత్యవసర పని (${loc}): ${title}, ${start}–${end}. ప్రమాదం: ${flags}. మార్గం: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) నమోదు చేశాము. త్వరలో కన్ఫర్మ్ చేస్తాము.`,
  },
  ta: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `உறுதிசெய்யப்பட்டது: ${pro} "${title}" பணிக்காக ${start}–${end} நேரத்தில் வருவார். மதிப்பு ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `அவசர பாதுகாப்பு எச்சரிக்கை: ${advice} ${pro} (${start}–${end}) அனுப்பப்பட்டுள்ளார்.` : `அவசர பாதுகாப்பு எச்சரிக்கை: ${advice} ஆப்ஸ் குழுவிற்கு தெரிவிக்கப்பட்டது.`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `வணக்கம் ${name}, பணி: ${loc} இல் "${title}", நேரம் ${start}–${end} (~${mins} நிமிடம்). வழி: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `அவசர பணி (${loc}): ${title}, ${start}–${end}. ஆபத்து: ${flags}. மேப்: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) பதிவு செய்யப்பட்டது.`,
  },
  ml: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `സ്ഥിരീകരിച്ചു: ${pro} "${title}" ജോലിക്കായി ${start}–${end} സമയത്ത് എത്തും. ഏകദേശം ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `അടിയന്തിര സുരക്ഷാ മുന്നറിയിപ്പ്: ${advice} ${pro} (${start}–${end}) അയച്ചിട്ടുണ്ട്.` : `അടിയന്തിര സുരക്ഷാ മുന്നറിയിപ്പ്: ${advice} ഓപ്‌സ് ടീമിനെ അറിയിച്ചു.`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `നമസ്കാരം ${name}, ജോലി: ${loc} ൽ "${title}", സമയം ${start}–${end} (~${mins} മിനിറ്റ്). മാപ്പ്: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `അടിയന്തിര ജോലി (${loc}): ${title}, ${start}–${end}. അപകടം: ${flags}. വഴി: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) രേഖപ്പെടുത്തിയിട്ടുണ്ട്.`,
  },
  mr: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `निश्चित झाले: ${pro} "${title}" साठी ${start}–${end} दरम्यान येतील. अंदाजे ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `तातडीचा सुरक्षा इशारा: ${advice} ${pro} (${start}–${end}) यांना पाठवले आहे.` : `तातडीचा सुरक्षा इशारा: ${advice} ऑप्स टीमला कळवले आहे.`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `नमस्कार ${name}, काम: ${loc} येथे "${title}", वेळ ${start}–${end} (~${mins} मिनिटे). नकाशा: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `तातडीचे काम (${loc}): ${title}, ${start}–${end}. धोका: ${flags}. नकाशा: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) नोंदवले आहे.`,
  },
  bn: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `নিশ্চিত হয়েছে: ${pro} "${title}" কাজের জন্য ${start}–${end} সময়ে আসবেন। আনুমানিক ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `জরুরি সতর্কতা: ${advice} ${pro} (${start}–${end}) কে পাঠানো হয়েছে।` : `জরুরি সতর্কতা: ${advice} অপস টিমকে জানানো হয়েছে।`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `নমস্কার ${name}, কাজ: ${loc} এ "${title}", সময় ${start}–${end} (~${mins} মিনিট)। ম্যাপ: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `জরুরি কাজ (${loc}): ${title}, ${start}–${end}। ঝুঁকি: ${flags}। ম্যাপ: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) নথিভুক্ত হয়েছে।`,
  },
  gu: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `કન્ફર્મ થયું: ${pro} "${title}" માટે ${start}–${end} દરમિયાન આવશે. અંદાજે ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `તાત્કાલિક સુરક્ષા ચેતવણી: ${advice} ${pro} (${start}–${end}) ને મોકલ્યા છે.` : `તાત્કાલિક સુરક્ષા ચેતવણી: ${advice} ઓપ્સ ટીમને જાણ કરી છે.`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `નમસ્તે ${name}, કામ: ${loc} પર "${title}", સમય ${start}–${end} (~${mins} મિનિટ). મેપ: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `તાત્કાલિક કામ (${loc}): ${title}, ${start}–${end}. જોખમ: ${flags}. મેપ: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) નોંધાયું છે.`,
  },
  pa: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `ਪੱਕਾ ਹੋ ਗਿਆ: ${pro} "${title}" ਲਈ ${start}–${end} ਵਜੇ ਆਉਣਗੇ। ਅੰਦਾਜ਼ਨ ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `ਐਮਰਜੈਂਸੀ ਚੇਤਾਵਨੀ: ${advice} ${pro} (${start}–${end}) ਨੂੰ ਭੇਜਿਆ ਗਿਆ ਹੈ।` : `ਐਮਰਜੈਂਸੀ ਚੇਤਾਵਨੀ: ${advice} ਆਪਸ ਟੀਮ ਨੂੰ ਸੂਚਿਤ ਕੀਤਾ ਗਿਆ।`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ ${name}, ਕੰਮ: ${loc} ਵਿਖੇ "${title}", ਸਮਾਂ ${start}–${end} (~${mins} ਮਿੰਟ)। ਨਕਸ਼ਾ: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `ਜ਼ਰੂਰੀ ਕੰਮ (${loc}): ${title}, ${start}–${end}। ਖ਼ਤਰਾ: ${flags}। ਨਕਸ਼ਾ: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) ਦਰਜ ਹੋ ਗਿਆ ਹੈ।`,
  },
  or: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `ନିଶ୍ଚିତ ହେଲା: ${pro} "${title}" ପାଇଁ ${start}–${end} ସମୟରେ ଆସିବେ। ଆନୁମାନିକ ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `ଜରୁରୀ ସତର୍କତା: ${advice} ${pro} (${start}–${end}) ଙ୍କୁ ପଠାଯାଇଛି।` : `ଜରୁରୀ ସତର୍କତା: ${advice} ଅପ୍ସ ଟିମକୁ ଜଣାଯାଇଛି।`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `ନମସ୍କାର ${name}, କାମ: ${loc} ରେ "${title}", ସମୟ ${start}–${end} (~${mins} ମିନିଟ)। ମ୍ୟାପ: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `ଜରୁରୀ କାମ (${loc}): ${title}, ${start}–${end}। ବିପଦ: ${flags}। ମ୍ୟାପ: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) ପଞ୍ଜିକୃତ ହେଲା।`,
  },
  as: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `নিশ্চিত হ'ল: ${pro} "${title}" কামৰ বাবে ${start}–${end} সময়ত আহিব। আনুমানিক ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `জৰুৰী সতৰ্কবাণী: ${advice} ${pro} (${start}–${end}) ক পঠিওৱা হৈছে।` : `জৰুৰী সতৰ্কবাণী: ${advice} অপ্চ দলক জনোৱা হৈছে।`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `নমস্কাৰ ${name}, কাম: ${loc} ত "${title}", সময় ${start}–${end} (~${mins} মিনিট)। মেপ: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `জৰুৰী কাম (${loc}): ${title}, ${start}–${end}। বিপদ: ${flags}। মেপ: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) লিপিবদ্ধ হ'ল।`,
  },
  ur: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `تصدیق ہو گئی: ${pro} "${title}" کے لیے ${start}–${end} بجے آئیں گے۔ تخمینہ ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `ہنگامی حفاظتی الرٹ: ${advice} ${pro} (${start}–${end}) کو روانہ کیا گیا ہے۔` : `ہنگامی حفاظتی الرٹ: ${advice} آپس ٹیم کو اطلاع دی گئی ہے۔`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `السلام علیکم ${name}، کام: ${loc} پر "${title}"، وقت ${start}–${end} (~${mins} منٹ)۔ نقشہ: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `ہنگامی کام (${loc}): ${title}، ${start}–${end}۔ خطرہ: ${flags}۔ راستہ: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) درج کر لیا گیا ہے۔`,
  },
  kok: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `निश्चित जाले: ${pro} "${title}" खातीर ${start}–${end} मजगतीं येतले. अंदाजे ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `ताकतिक सुरक्षा इशारो: ${advice} ${pro} (${start}–${end}) हांकां धाडल्यात.` : `ताकतिक सुरक्षा इशारो: ${advice} ऑप्स टीमक कळयलां.`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `नमस्कार ${name}, काम: ${loc} हांगा "${title}", वेळ ${start}–${end} (~${mins} मिनटां). नकाशा: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `ताकतिक काम (${loc}): ${title}, ${start}–${end}. धोको: ${flags}. नकाशा: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) नोंद जालां.`,
  },
  tcu: {
    confirmed: (pro, title, start, end, cost, otp) =>
      `ಖಚಿತ ಆಂಡ್: ${pro} "${title}" ಕೆಲಸಗು ${start}–${end} ಗ್ ಬರ್ಪೆರ್. ಅಂದಾಜಿ ₹${cost} · OTP: ${otp}`,
    critical: (advice, pro, start, end) =>
      pro ? `ತುರ್ತು ಸುರಕ್ಷತಾ ಎಚ್ಚರಿಕೆ: ${advice} ${pro} (${start}–${end}) ನು ಕಡಪುಡ್ದ.` : `ತುರ್ತು ಸುರಕ್ಷತಾ ಎಚ್ಚರಿಕೆ: ${advice} ತುರ್ತು ತಂಡಗು ತಿಳಿಸಾಯಿನ.`,
    proAssign: (name, title, loc, start, end, mins, map) =>
      `ನಮಸ್ಕಾರ ${name}, ಕೆಲಸ: ${loc} ಡ್ "${title}", ಸಮಯ ${start}–${end} (~${mins} ನಿಮಿಷ). ದಾರಿ: ${map}`,
    proCritical: (loc, title, start, end, flags, map) =>
      `ತುರ್ತು ಕೆಲಸ (${loc}): ${title}, ${start}–${end}. ಅಪಾಯ: ${flags}. ಮ್ಯಾಪ್: ${map}`,
    unassigned: (title, cat, urg) => `"${title}" (${cat}, ${urg}) ದಾಖಲ ಆಂಡ್.`,
  },
};

export function buildLocationSummary(loc?: HomeLocation, fallbackName = 'Customer Home'): {
  label: string;
  mapsUrl: string;
} {
  if (!loc) return { label: fallbackName, mapsUrl: 'https://maps.google.com' };
  const parts = [loc.label, loc.addressLine, loc.landmark ? `(Near ${loc.landmark})` : '', loc.area, loc.city, loc.pincode].filter(Boolean);
  const label = parts.join(', ').slice(0, 120) || fallbackName;
  const mapsUrl =
    loc.mapsUrl ||
    (loc.lat != null && loc.lng != null
      ? `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.join(' '))}`);
  return { label, mapsUrl };
}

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
    estimatedCostInr?: number;
    arrivalOtp?: string | null;
    fallbackLanguageNote?: string;
  },
): string {
  const tpl = TEMPLATES[lang] ?? TEMPLATES.en;
  if (params.isCritical) {
    return tpl.critical(params.advice ?? 'Isolate the hazard immediately.', params.proName, params.start, params.end);
  }
  if (!params.proName) {
    return tpl.unassigned(params.title, params.category, params.urgency);
  }
  const msg = tpl.confirmed(
    params.proName,
    params.title,
    params.start,
    params.end,
    params.estimatedCostInr ?? 299,
    params.arrivalOtp ?? '4210',
  );
  return params.fallbackLanguageNote ? `${msg}\n(${params.fallbackLanguageNote})` : msg;
}

export function formatProMessage(
  lang: LanguageCode,
  params: {
    isCritical: boolean;
    proFirstName: string;
    locationLabel: string;
    mapsUrl: string;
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
      params.locationLabel,
      params.title,
      params.start,
      params.end,
      params.safetyFlags.join(', ') || 'critical',
      params.mapsUrl,
    );
  }
  return tpl.proAssign(
    params.proFirstName,
    params.title,
    params.locationLabel,
    params.start,
    params.end,
    params.estimatedMinutes,
    params.mapsUrl,
  );
}
