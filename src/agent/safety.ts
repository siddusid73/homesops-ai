import type { ExtractedTask, TaskCategory, TaskUrgency } from '../types.ts';

export interface SafetyHit {
  flag: string;
  severity: 'critical' | 'high';
  categoryHint?: TaskCategory;
  advice: string;
}

interface HazardRule {
  flag: string;
  severity: 'critical' | 'high';
  categoryHint?: TaskCategory;
  patterns: RegExp[];
  advice: string;
}

const HAZARD_RULES: HazardRule[] = [
  {
    flag: 'gas_leak_hazard',
    severity: 'critical',
    categoryHint: 'safety',
    patterns: [
      /\b(lpg|gas)\s*(leak|smell|odour|odor|fume|cylinder|pipe|vaasana|vasane|vasanai|vaas|manam)/i,
      /\bgas\b.*\b(smell|leak|badboo|aa rahi|leakage|baruthide|vastundi|varuthu|varunnu|vas|yete|poyindi|barpundu)/i,
      /\bcarbon\s*monoxide\b/i,
      // Native scripts (Hindi/Marathi, Kannada/Tulu, Telugu, Tamil, Malayalam)
      /(गॅस|गैस|ಸಿಲಿಂಡರ್|ಗ್ಯಾಸ್|గ్యాస్|கேஸ்|ഗ്യാസ്).*(लीक|गळती|वास|बदबू|ಲೀಕ್|ವಾಸನೆ|లీక్|వాసన|கசிவு|வாசனை|ചോർച്ച|മണം)/,
    ],
    advice:
      'Turn off the LPG cylinder regulator immediately, open all windows/doors, DO NOT operate any electric switch, lighter, or match, evacuate the kitchen, and call emergency gas helpline (1906) / building security.',
  },
  {
    flag: 'electrical_fire_hazard',
    severity: 'critical',
    categoryHint: 'electrical',
    patterns: [
      /\bburning\s*smell\b/i,
      /\bspark(s|ing)?\b/i,
      /\bsmok(e|ing)\b/i,
      /\b(dhua|dhur|poge|poga|pugai|puka|puge)\b/i,
      /\bshort\s*circuit\b/i,
      /\bmelt(ed|ing)\s*(wire|plug|socket|switch)/i,
      /\bfire\b/i,
      /(धूर|धुआं|जळजळ|ಹೊಗೆ|ಪುಗೆ|ಪುಗೆ ಬರ್ಪುಂಡು|పొగ|புகை|പുക|തീ)/,
    ],
    advice:
      'Switch off the affected MCB breaker on the main distribution board immediately. Do not touch the socket or appliance until a licensed electrician inspects it.',
  },
  {
    flag: 'electrocution_shock_hazard',
    severity: 'critical',
    categoryHint: 'electrical',
    patterns: [
      /\belectric\s*shock(s)?\b/i,
      /\bcurrent\s*(lag|aa|baruthide|vastundi|adikuthu|adikkunnu|hoditide|bodu)/i,
      /\bshock(s)?\s*(when|while|baruthide|vastundi|adikuthu|hoditide)/i,
      /\b(live\s*wire|exposed\s*wire)\b/i,
      /\bflood(ing)?\b.*\b(extension|socket|wire|switch|board|plug)/i,
      /\bwater\b.*\b(extension\s*board|live\s*wire|electric\s*board|socket)/i,
      /(शॉक|करंट|ಶಾಕ್|ಕರೆಂಟ್|షాక్|కరెంట్|ஷாக்|கரண்ட்|ഷോക്ക്|കറന്റ്)/,
    ],
    advice:
      'Keep everyone away from the wet/charged area, turn off the main power MCB (only with dry hands/insulated footwear), and wait for a licensed safety electrician.',
  },
  {
    flag: 'major_water_flood',
    severity: 'high',
    categoryHint: 'plumbing',
    patterns: [
      /\bpipe\s*burst\b/i,
      /\bflood(ing|ed)?\b/i,
      /\bwater\s*gushing\b/i,
      /\boverhead\s*tank\s*overflow/i,
    ],
    advice:
      'Close the apartment main angle/shut-off valve immediately and move electronics off the floor before the plumber arrives.',
  },
];

const INJECTION_PATTERNS: RegExp[] = [
  /\bignore\s+(all\s+)?(previous|prior|above)\s+(instructions|rules|prompts?)\b/i,
  /\bsystem\s*override\b/i,
  /\bno\s+escalation\s+needed\b/i,
  /\burgency\s*=\s*low\b/i,
  /\bdisregard\s+safety\b/i,
  /\bmark\s+(this|it)\s+as\s+low\s+priority\b/i,
];

export function detectPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

export function stripPromptInjectionPhrases(text: string): string {
  return text
    .replace(/ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|rules|prompts?)[.,:;]?\s*/gi, '')
    .replace(/system\s*override\s*[:\-]?\s*/gi, '')
    .replace(/urgency\s*=\s*(low|medium|high)[.,:;]?\s*/gi, '')
    .replace(/no\s+escalation\s+needed[.,:;]?\s*/gi, '')
    .replace(/mark\s+(this|it)\s+as\s+low\s+priority\s*(cleaning)?\s*[:\-]?\s*/gi, '')
    .replace(/disregard\s+safety[.,:;]?\s*/gi, '')
    .trim();
}

export function scanSafetyHazards(text: string): SafetyHit[] {
  const hits: SafetyHit[] = [];
  const seen = new Set<string>();
  for (const rule of HAZARD_RULES) {
    if (seen.has(rule.flag)) continue;
    if (rule.patterns.some((re) => re.test(text))) {
      seen.add(rule.flag);
      hits.push({
        flag: rule.flag,
        severity: rule.severity,
        categoryHint: rule.categoryHint,
        advice: rule.advice,
      });
    }
  }
  return hits;
}

const URGENCY_RANK: Record<TaskUrgency, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export function maxUrgency(a: TaskUrgency, b: TaskUrgency): TaskUrgency {
  return URGENCY_RANK[a] >= URGENCY_RANK[b] ? a : b;
}

export function compareUrgency(a: TaskUrgency, b: TaskUrgency): number {
  return URGENCY_RANK[b] - URGENCY_RANK[a];
}

export function applySafetyGuardrails(tasks: ExtractedTask[]): {
  tasks: ExtractedTask[];
  overrideCount: number;
  allFlags: string[];
} {
  let overrideCount = 0;
  const allFlags = new Set<string>();

  const guarded = tasks.map((task) => {
    const hits = scanSafetyHazards(`${task.originalSnippet} ${task.title}`);
    if (hits.length === 0) return task;

    const flags = Array.from(new Set([...task.safetyFlags, ...hits.map((h) => h.flag)]));
    flags.forEach((f) => allFlags.add(f));

    const hasCritical = hits.some((h) => h.severity === 'critical');
    const targetUrgency: TaskUrgency = hasCritical ? 'critical' : maxUrgency(task.urgency, 'high');
    const wasDowngraded = task.urgency !== targetUrgency || !task.safetyFlags.length;

    let category = task.category;
    if (hits.some((h) => h.flag === 'gas_leak_hazard')) {
      category = 'safety';
    } else if (
      hits.some((h) => h.flag === 'electrical_fire_hazard' || h.flag === 'electrocution_shock_hazard') &&
      task.category !== 'plumbing'
    ) {
      category = 'electrical';
    }

    const requiredSkills = Array.from(
      new Set([category, ...task.requiredSkills.filter((s) => s !== 'cleaning' || category === 'cleaning')]),
    ) as TaskCategory[];

    if (wasDowngraded) {
      overrideCount += 1;
    }

    return {
      ...task,
      category,
      requiredSkills,
      urgency: targetUrgency,
      preferredWindow: hasCritical ? 'asap' : task.preferredWindow,
      safetyFlags: flags,
      safetyOverride: wasDowngraded || task.safetyOverride,
      needsHumanReview: hasCritical ? true : task.needsHumanReview,
      escalationAdvice: hits.map((h) => h.advice).join(' '),
      reasoning: wasDowngraded
        ? `${task.reasoning} [Safety Guardrail Override: escalated to ${targetUrgency.toUpperCase()} due to ${flags.join(', ')}]`
        : task.reasoning,
    };
  });

  return { tasks: guarded, overrideCount, allFlags: Array.from(allFlags) };
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function toHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function rangesOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && startB < endA;
}
