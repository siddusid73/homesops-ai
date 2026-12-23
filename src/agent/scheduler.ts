import type {
  BlackoutWindow,
  ExtractedTask,
  HomeLocation,
  LanguageCode,
  Professional,
  ScheduledTask,
  ScoreBreakdown,
  TimeWindow,
} from '../types.ts';
import {
  buildLocationSummary,
  formatProMessage,
  formatResidentMessage,
  getLanguageMeta,
} from './language.ts';
import { compareUrgency, rangesOverlap, toHHMM, toMinutes } from './safety.ts';

const TRAVEL_BUFFER_MIN = 15;
const STEP_MIN = 15;

function getWindowRange(window: TimeWindow, currentTimeMin: number): [number, number] {
  const minStart = Math.ceil(currentTimeMin / STEP_MIN) * STEP_MIN;
  switch (window) {
    case 'asap':
      return [minStart, 21 * 60 + 30];
    case 'morning':
      return [Math.max(minStart, 7 * 60 + 30), 12 * 60];
    case 'afternoon':
      return [Math.max(minStart, 12 * 60), 17 * 60];
    case 'evening':
      return [Math.max(minStart, 17 * 60), 21 * 60 + 30];
    case 'any':
    default:
      return [minStart, 21 * 60 + 30];
  }
}

export function proSpeaksLanguage(pro: Professional, lang: LanguageCode): boolean {
  const meta = getLanguageMeta(lang);
  const nameLower = meta.name.toLowerCase();
  return (
    pro.preferredLanguage === lang ||
    pro.languages.some((l) => l.toLowerCase().includes(nameLower))
  );
}

function generateArrivalOtp(taskId: string): string {
  let hash = 0;
  for (let i = 0; i < taskId.length; i += 1) {
    hash = (hash * 31 + taskId.charCodeAt(i)) % 9000;
  }
  return String(1000 + Math.abs(hash));
}

function estimateCost(pro: Professional, minutes: number, isCritical: boolean): number {
  const base = Math.round(((pro.hourlyRateInr || 299) * Math.max(30, minutes)) / 60);
  const rounded = Math.ceil(base / 10) * 10;
  return isCritical ? rounded + 150 : rounded;
}

function scorePro(
  pro: Professional,
  currentJobsCount: number,
  speaksLang: boolean,
): ScoreBreakdown {
  const skillMatch = 40;
  const proximity = Math.round(Math.max(0, 22 - pro.distanceKm * 6));
  const rating = Math.round(((pro.rating - 4.0) / 1.0) * 23);
  const loadBalance = Math.max(0, 10 - currentJobsCount * 3);
  const languageBonus = speaksLang ? 15 : 0;
  const clampedRating = Math.max(0, Math.min(23, rating));
  return {
    skillMatch,
    proximity,
    rating: clampedRating,
    loadBalance,
    languageBonus,
    total: skillMatch + proximity + clampedRating + loadBalance + languageBonus,
  };
}

interface Candidate {
  pro: Professional;
  startMin: number;
  endMin: number;
  score: ScoreBreakdown;
  conflictsAvoided: string[];
  speaksLang: boolean;
}

function findBestSlot(
  task: ExtractedTask,
  pros: Professional[],
  blackouts: BlackoutWindow[],
  workingSchedule: ScheduledTask[],
  searchRanges: [number, number][],
  currentMin: number,
  residentLanguage: LanguageCode,
  enforceConstraints: boolean,
): Candidate | null {
  const isCritical = task.urgency === 'critical';
  let bestCandidate: Candidate | null = null;

  for (const [winStart, winEnd] of searchRanges) {
    if (bestCandidate) break;

    for (const pro of pros) {
      const shiftStart = toMinutes(pro.shiftStart);
      const shiftEnd = toMinutes(pro.shiftEnd);
      const proJobs = workingSchedule.filter(
        (s) => s.proId === pro.id && (s.status === 'scheduled' || s.status === 'escalated'),
      );
      const speaksLang = proSpeaksLanguage(pro, residentLanguage);
      const score = scorePro(pro, proJobs.length, speaksLang);

      const searchStart = Math.max(winStart, shiftStart, Math.ceil(currentMin / STEP_MIN) * STEP_MIN);
      const latestStart = Math.min(winEnd, shiftEnd) - task.estimatedMinutes;
      if (latestStart < searchStart) continue;

      const avoided = new Set<string>();

      for (let t = searchStart; t <= latestStart; t += STEP_MIN) {
        const end = t + task.estimatedMinutes;

        if (enforceConstraints && !isCritical) {
          const hitBlackout = blackouts.find((b) =>
            rangesOverlap(t, end, toMinutes(b.start), toMinutes(b.end)),
          );
          if (hitBlackout) {
            avoided.add(`Avoided ${hitBlackout.label} (${hitBlackout.start}–${hitBlackout.end})`);
            continue;
          }
        }

        const buffer = isCritical ? 0 : TRAVEL_BUFFER_MIN;
        const hitJob = proJobs.find((j) =>
          rangesOverlap(t, end, toMinutes(j.start) - buffer, toMinutes(j.end) + buffer),
        );
        if (hitJob) {
          avoided.add(`Avoided overlap with ${pro.name.split(' ')[0]}'s ${hitJob.start}–${hitJob.end} visit`);
          continue;
        }

        if (isCritical) {
          avoided.add('Bypassed busy hours due to CRITICAL safety override');
        }

        const isBetter =
          !bestCandidate ||
          t < bestCandidate.startMin ||
          (t === bestCandidate.startMin && score.total > bestCandidate.score.total);

        if (isBetter) {
          bestCandidate = {
            pro,
            startMin: t,
            endMin: end,
            score,
            conflictsAvoided: Array.from(avoided).slice(0, 2),
            speaksLang,
          };
        }
        break;
      }
    }
  }
  return bestCandidate;
}

/**
 * Two-Tier Language-First Dispatch Solver:
 * - Tier 1 (First Preference): Skilled workers who speak the customer's language.
 * - Tier 2 (Fallback): Any available skilled worker if no language match is free.
 */
export function scheduleTasks(
  tasks: ExtractedTask[],
  professionals: Professional[],
  blackouts: BlackoutWindow[],
  existingSchedule: ScheduledTask[],
  currentTimeHHMM: string,
  householdName: string,
  enforceConstraints = true,
  residentLanguage: LanguageCode = 'en',
  homeLocation?: HomeLocation,
): ScheduledTask[] {
  const currentMin = toMinutes(currentTimeHHMM);
  const workingSchedule = [...existingSchedule];
  const orderedTasks = [...tasks].sort((a, b) => compareUrgency(a.urgency, b.urgency));
  const newlyScheduled: ScheduledTask[] = [];
  const loc = buildLocationSummary(homeLocation, householdName);
  const resLangMeta = getLanguageMeta(residentLanguage);

  for (const task of orderedTasks) {
    const isCritical = task.urgency === 'critical';
    const eligiblePros = professionals.filter((pro) => {
      if (!pro.available) return false;
      if (!enforceConstraints) return true;
      return pro.skills.includes(task.category) || (isCritical && pro.skills.includes('safety'));
    });

    const preferredRange = getWindowRange(task.preferredWindow, currentMin);
    const fallbackRange: [number, number] = [Math.ceil(currentMin / STEP_MIN) * STEP_MIN, 21 * 60 + 30];
    const searchRanges =
      preferredRange[0] === fallbackRange[0] && preferredRange[1] === fallbackRange[1]
        ? [preferredRange]
        : [preferredRange, fallbackRange];

    // Tier 1: First notify / assign skilled workers who speak the customer's language!
    const langMatchedPros = eligiblePros.filter((p) => proSpeaksLanguage(p, residentLanguage));
    let bestCandidate = findBestSlot(
      task,
      langMatchedPros,
      blackouts,
      workingSchedule,
      searchRanges,
      currentMin,
      residentLanguage,
      enforceConstraints,
    );
    let dispatchTier: ScheduledTask['dispatchTier'] = bestCandidate ? 'language_matched' : 'unassigned';

    // Tier 2: Fallback to any available skilled pro if no language match has a free slot
    if (!bestCandidate && eligiblePros.length > 0) {
      const otherPros = eligiblePros.filter((p) => !proSpeaksLanguage(p, residentLanguage));
      bestCandidate = findBestSlot(
        task,
        otherPros,
        blackouts,
        workingSchedule,
        searchRanges,
        currentMin,
        residentLanguage,
        enforceConstraints,
      );
      if (bestCandidate) dispatchTier = 'fallback_any_language';
    }

    const nowIso = new Date().toISOString();

    if (bestCandidate) {
      const start = toHHMM(bestCandidate.startMin);
      const end = toHHMM(bestCandidate.endMin);
      const proLang: LanguageCode = bestCandidate.pro.preferredLanguage ?? 'en';
      const cost = estimateCost(bestCandidate.pro, task.estimatedMinutes, isCritical);
      const otp = generateArrivalOtp(task.id);

      const fallbackNote =
        dispatchTier === 'fallback_any_language'
          ? `No ${resLangMeta.name}-speaking pro free in this window; assigned best available specialist with translated dispatch.`
          : undefined;

      const residentMessage = formatResidentMessage(residentLanguage, {
        isCritical,
        advice: task.escalationAdvice,
        proName: bestCandidate.pro.name,
        title: task.title,
        category: task.category,
        urgency: task.urgency,
        start,
        end,
        estimatedCostInr: cost,
        arrivalOtp: otp,
        fallbackLanguageNote: fallbackNote,
      });

      const proMessage = formatProMessage(proLang, {
        isCritical,
        proFirstName: bestCandidate.pro.name.split(' ')[0]!,
        locationLabel: loc.label,
        mapsUrl: loc.mapsUrl,
        title: task.title,
        start,
        end,
        estimatedMinutes: task.estimatedMinutes,
        safetyFlags: task.safetyFlags,
      });

      const tierText =
        dispatchTier === 'language_matched'
          ? `Tier 1 language-matched (${resLangMeta.name})`
          : `Tier 2 fallback (no free ${resLangMeta.name} pro)`;

      const scheduled: ScheduledTask = {
        taskId: task.id,
        title: task.title,
        category: task.category,
        urgency: task.urgency,
        status: isCritical ? 'escalated' : 'scheduled',
        proId: bestCandidate.pro.id,
        proName: bestCandidate.pro.name,
        proLanguage: proLang,
        residentLanguage,
        dispatchTier,
        start,
        end,
        estimatedMinutes: task.estimatedMinutes,
        estimatedCostInr: cost,
        arrivalOtp: otp,
        safetyFlags: task.safetyFlags,
        safetyOverride: task.safetyOverride,
        conflictsAvoided: bestCandidate.conflictsAvoided,
        scoreBreakdown: bestCandidate.score,
        reasoning: `${task.reasoning} ${tierText}: assigned ${bestCandidate.pro.name} (est. ₹${cost}, score ${bestCandidate.score.total}).`,
        escalationAdvice: task.escalationAdvice,
        residentMessage,
        proMessage,
        createdAt: nowIso,
      };
      workingSchedule.push(scheduled);
      newlyScheduled.push(scheduled);
    } else {
      const fallbackStart = toHHMM(currentMin);
      const fallbackEnd = toHHMM(currentMin + task.estimatedMinutes);
      const residentMessage = formatResidentMessage(residentLanguage, {
        isCritical,
        advice: task.escalationAdvice,
        proName: null,
        title: task.title,
        category: task.category,
        urgency: task.urgency,
        start: fallbackStart,
        end: fallbackEnd,
      });
      newlyScheduled.push({
        taskId: task.id,
        title: task.title,
        category: task.category,
        urgency: task.urgency,
        status: isCritical ? 'escalated' : 'unassigned',
        proId: null,
        proName: null,
        proLanguage: null,
        residentLanguage,
        dispatchTier: 'unassigned',
        start: fallbackStart,
        end: fallbackEnd,
        estimatedMinutes: task.estimatedMinutes,
        estimatedCostInr: 0,
        arrivalOtp: null,
        safetyFlags: task.safetyFlags,
        safetyOverride: task.safetyOverride,
        conflictsAvoided: [],
        scoreBreakdown: null,
        reasoning: `${task.reasoning} No conflict-free skilled worker slot available today.`,
        escalationAdvice: task.escalationAdvice,
        residentMessage,
        proMessage: null,
        createdAt: nowIso,
      });
    }
  }

  return newlyScheduled;
}
