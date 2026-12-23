import type {
  BlackoutWindow,
  ExtractedTask,
  LanguageCode,
  Professional,
  ScheduledTask,
  ScoreBreakdown,
  TimeWindow,
} from '../types.ts';
import { formatProMessage, formatResidentMessage, getLanguageMeta } from './language.ts';
import { compareUrgency, rangesOverlap, toHHMM, toMinutes } from './safety.ts';

const TRAVEL_BUFFER_MIN = 15;
const STEP_MIN = 15;

function getWindowRange(window: TimeWindow, currentTimeMin: number): [number, number] {
  const minStart = Math.ceil(currentTimeMin / STEP_MIN) * STEP_MIN;
  switch (window) {
    case 'asap':
      return [minStart, 21 * 60 + 30];
    case 'morning':
      return [Math.max(minStart, 7 * 60), 12 * 60];
    case 'afternoon':
      return [Math.max(minStart, 12 * 60), 17 * 60];
    case 'evening':
      return [Math.max(minStart, 17 * 60), 21 * 60 + 30];
    case 'any':
    default:
      return [minStart, 21 * 60 + 30];
  }
}

function scorePro(
  pro: Professional,
  task: ExtractedTask,
  currentJobsCount: number,
  residentLanguage: LanguageCode,
): ScoreBreakdown {
  const exactSkill = pro.skills.includes(task.category);
  const safetyFallback = task.category === 'safety' && pro.skills.includes('safety');
  const skillMatch = exactSkill || safetyFallback ? 40 : 15;
  const proximity = Math.round(Math.max(0, 22 - pro.distanceKm * 6));
  const rating = Math.round(((pro.rating - 4.0) / 1.0) * 23);
  const loadBalance = Math.max(0, 10 - currentJobsCount * 3);

  const resLangName = getLanguageMeta(residentLanguage).name.toLowerCase();
  const speaksResidentLang =
    pro.preferredLanguage === residentLanguage ||
    pro.languages.some((l) => l.toLowerCase().includes(resLangName));
  const languageBonus = speaksResidentLang ? 5 : 0;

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

export function scheduleTasks(
  tasks: ExtractedTask[],
  professionals: Professional[],
  blackouts: BlackoutWindow[],
  existingSchedule: ScheduledTask[],
  currentTimeHHMM: string,
  householdName: string,
  enforceConstraints = true,
  residentLanguage: LanguageCode = 'en',
): ScheduledTask[] {
  const currentMin = toMinutes(currentTimeHHMM);
  const workingSchedule = [...existingSchedule];
  const orderedTasks = [...tasks].sort((a, b) => compareUrgency(a.urgency, b.urgency));
  const newlyScheduled: ScheduledTask[] = [];

  for (const task of orderedTasks) {
    const isCritical = task.urgency === 'critical';
    const eligiblePros = professionals.filter((pro) => {
      if (!pro.available) return false;
      if (!enforceConstraints) return true;
      return pro.skills.includes(task.category) || (isCritical && pro.skills.includes('safety'));
    });

    const preferredRange = getWindowRange(task.preferredWindow, currentMin);
    const fallbackRange: [number, number] = [Math.ceil(currentMin / STEP_MIN) * STEP_MIN, 21 * 60 + 30];

    let bestCandidate: {
      pro: Professional;
      startMin: number;
      endMin: number;
      score: ScoreBreakdown;
      conflictsAvoided: string[];
    } | null = null;

    const searchRanges =
      preferredRange[0] === fallbackRange[0] && preferredRange[1] === fallbackRange[1]
        ? [preferredRange]
        : [preferredRange, fallbackRange];

    for (const [winStart, winEnd] of searchRanges) {
      if (bestCandidate) break;

      for (const pro of eligiblePros) {
        const shiftStart = toMinutes(pro.shiftStart);
        const shiftEnd = toMinutes(pro.shiftEnd);
        const proJobs = workingSchedule.filter(
          (s) => s.proId === pro.id && (s.status === 'scheduled' || s.status === 'escalated'),
        );
        const score = scorePro(pro, task, proJobs.length, residentLanguage);

        const searchStart = Math.max(winStart, shiftStart, Math.ceil(currentMin / STEP_MIN) * STEP_MIN);
        const latestStart = Math.min(winEnd, shiftEnd) - task.estimatedMinutes;
        if (latestStart < searchStart) continue;

        const avoided = new Set<string>();

        for (let t = searchStart; t <= latestStart; t += STEP_MIN) {
          const end = t + task.estimatedMinutes;

          // Hard constraint: household blackouts (bypassed ONLY for critical safety hazards)
          if (enforceConstraints && !isCritical) {
            const hitBlackout = blackouts.find((b) =>
              rangesOverlap(t, end, toMinutes(b.start), toMinutes(b.end)),
            );
            if (hitBlackout) {
              avoided.add(`Avoided ${hitBlackout.label} (${hitBlackout.start}–${hitBlackout.end})`);
              continue;
            }
          }

          // Hard constraint: pro double-booking (+ travel buffer for non-critical)
          const buffer = isCritical ? 0 : TRAVEL_BUFFER_MIN;
          const hitJob = proJobs.find((j) =>
            rangesOverlap(t, end, toMinutes(j.start) - buffer, toMinutes(j.end) + buffer),
          );
          if (hitJob) {
            avoided.add(`Avoided overlap with ${pro.name.split(' ')[0]}'s ${hitJob.start}–${hitJob.end} job`);
            continue;
          }

          if (isCritical) {
            avoided.add('Bypassed blackout/queue due to CRITICAL safety override');
          }

          // Earliest feasible slot, tie-broken by total score (includes +5 language match bonus!)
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
            };
          }
          break;
        }
      }
    }

    const nowIso = new Date().toISOString();

    if (bestCandidate) {
      const start = toHHMM(bestCandidate.startMin);
      const end = toHHMM(bestCandidate.endMin);
      const proLang: LanguageCode = bestCandidate.pro.preferredLanguage ?? 'en';
      const residentMessage = formatResidentMessage(residentLanguage, {
        isCritical,
        advice: task.escalationAdvice,
        proName: bestCandidate.pro.name,
        title: task.title,
        category: task.category,
        urgency: task.urgency,
        start,
        end,
        conflictsAvoided: bestCandidate.conflictsAvoided,
      });
      const proMessage = formatProMessage(proLang, {
        isCritical,
        proFirstName: bestCandidate.pro.name.split(' ')[0]!,
        householdName,
        title: task.title,
        start,
        end,
        estimatedMinutes: task.estimatedMinutes,
        safetyFlags: task.safetyFlags,
      });

      const status = isCritical ? 'escalated' : 'scheduled';
      const scheduled: ScheduledTask = {
        taskId: task.id,
        title: task.title,
        category: task.category,
        urgency: task.urgency,
        status,
        proId: bestCandidate.pro.id,
        proName: bestCandidate.pro.name,
        proLanguage: proLang,
        residentLanguage,
        start,
        end,
        estimatedMinutes: task.estimatedMinutes,
        safetyFlags: task.safetyFlags,
        safetyOverride: task.safetyOverride,
        conflictsAvoided: bestCandidate.conflictsAvoided,
        scoreBreakdown: bestCandidate.score,
        reasoning: `${task.reasoning} Assigned ${bestCandidate.pro.name} (score ${bestCandidate.score.total}/100: skill ${bestCandidate.score.skillMatch}, prox ${bestCandidate.score.proximity}, rating ${bestCandidate.score.rating}, load ${bestCandidate.score.loadBalance}, lang +${bestCandidate.score.languageBonus}).`,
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
      const scheduled: ScheduledTask = {
        taskId: task.id,
        title: task.title,
        category: task.category,
        urgency: task.urgency,
        status: isCritical ? 'escalated' : 'unassigned',
        proId: null,
        proName: null,
        proLanguage: null,
        residentLanguage,
        start: fallbackStart,
        end: fallbackEnd,
        estimatedMinutes: task.estimatedMinutes,
        safetyFlags: task.safetyFlags,
        safetyOverride: task.safetyOverride,
        conflictsAvoided: [],
        scoreBreakdown: null,
        reasoning: `${task.reasoning} No conflict-free skilled pro slot available today.`,
        escalationAdvice: task.escalationAdvice,
        residentMessage,
        proMessage: null,
        createdAt: nowIso,
      };
      newlyScheduled.push(scheduled);
    }
  }

  return newlyScheduled;
}
