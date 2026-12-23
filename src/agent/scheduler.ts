import type {
  BlackoutWindow,
  ExtractedTask,
  Professional,
  ScheduledTask,
  ScoreBreakdown,
  TimeWindow,
} from '../types.ts';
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

function scorePro(pro: Professional, task: ExtractedTask, currentJobsCount: number): ScoreBreakdown {
  const exactSkill = pro.skills.includes(task.category);
  const safetyFallback = task.category === 'safety' && pro.skills.includes('safety');
  const skillMatch = exactSkill || safetyFallback ? 40 : 15;
  const proximity = Math.round(Math.max(0, 25 - pro.distanceKm * 7));
  const rating = Math.round(((pro.rating - 4.0) / 1.0) * 25);
  const loadBalance = Math.max(0, 10 - currentJobsCount * 3);
  return {
    skillMatch,
    proximity,
    rating: Math.max(0, Math.min(25, rating)),
    loadBalance,
    total: skillMatch + proximity + Math.max(0, Math.min(25, rating)) + loadBalance,
  };
}

function buildMessages(
  task: ExtractedTask,
  pro: Professional | null,
  start: string,
  end: string,
  conflictsAvoided: string[],
  householdName: string,
): { residentMessage: string; proMessage: string | null } {
  if (task.urgency === 'critical') {
    const advice = task.escalationAdvice ?? 'Isolate the hazard immediately and stay clear.';
    if (pro) {
      return {
        residentMessage: `🚨 CRITICAL SAFETY ALERT: ${advice} Emergency dispatch sent to ${pro.name} (${pro.role}), ETA window ${start}–${end}. Ops team notified for live follow-up.`,
        proMessage: `🚨 PRIORITY DISPATCH (${householdName}): ${task.title}. Window ${start}–${end}. Hazards: ${task.safetyFlags.join(', ') || 'critical'}. Call resident upon departure.`,
      };
    }
    return {
      residentMessage: `🚨 CRITICAL SAFETY ALERT: ${advice} No matching pro is currently free — escalated immediately to human ops & emergency services.`,
      proMessage: null,
    };
  }

  if (!pro) {
    return {
      residentMessage: `We logged "${task.title}" (${task.category}, ${task.urgency} priority), but no skilled pro has a conflict-free slot today. Queued for manual ops confirmation.`,
      proMessage: null,
    };
  }

  const blackoutNote = conflictsAvoided.length > 0 ? ` (${conflictsAvoided[0]})` : '';
  return {
    residentMessage: `Confirmed: ${pro.name} is scheduled for "${task.title}" from ${start} to ${end}${blackoutNote}.`,
    proMessage: `Hi ${pro.name.split(' ')[0]}, assigned: ${task.title} at ${householdName}, ${start}–${end} (~${task.estimatedMinutes} min).`,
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
        const score = scorePro(pro, task, proJobs.length);

        const searchStart = Math.max(winStart, shiftStart, Math.ceil(currentMin / STEP_MIN) * STEP_MIN);
        const latestStart = Math.min(winEnd, shiftEnd) - task.estimatedMinutes;
        if (latestStart < searchStart) continue;

        let avoided = new Set<string>();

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

          // Pick the earliest feasible slot, breaking ties by highest pro score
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
          break; // earliest valid slot for this pro
        }
      }
    }

    const nowIso = new Date().toISOString();

    if (bestCandidate) {
      const start = toHHMM(bestCandidate.startMin);
      const end = toHHMM(bestCandidate.endMin);
      const msgs = buildMessages(
        task,
        bestCandidate.pro,
        start,
        end,
        bestCandidate.conflictsAvoided,
        householdName,
      );
      const status = isCritical ? 'escalated' : 'scheduled';
      const scheduled: ScheduledTask = {
        taskId: task.id,
        title: task.title,
        category: task.category,
        urgency: task.urgency,
        status,
        proId: bestCandidate.pro.id,
        proName: bestCandidate.pro.name,
        start,
        end,
        estimatedMinutes: task.estimatedMinutes,
        safetyFlags: task.safetyFlags,
        safetyOverride: task.safetyOverride,
        conflictsAvoided: bestCandidate.conflictsAvoided,
        scoreBreakdown: bestCandidate.score,
        reasoning: `${task.reasoning} Assigned ${bestCandidate.pro.name} (score ${bestCandidate.score.total}/100: skill ${bestCandidate.score.skillMatch}, proximity ${bestCandidate.score.proximity}, rating ${bestCandidate.score.rating}, load ${bestCandidate.score.loadBalance}).`,
        escalationAdvice: task.escalationAdvice,
        residentMessage: msgs.residentMessage,
        proMessage: msgs.proMessage,
        createdAt: nowIso,
      };
      workingSchedule.push(scheduled);
      newlyScheduled.push(scheduled);
    } else {
      const fallbackStart = toHHMM(currentMin);
      const fallbackEnd = toHHMM(currentMin + task.estimatedMinutes);
      const msgs = buildMessages(task, null, fallbackStart, fallbackEnd, [], householdName);
      const scheduled: ScheduledTask = {
        taskId: task.id,
        title: task.title,
        category: task.category,
        urgency: task.urgency,
        status: isCritical ? 'escalated' : 'unassigned',
        proId: null,
        proName: null,
        start: fallbackStart,
        end: fallbackEnd,
        estimatedMinutes: task.estimatedMinutes,
        safetyFlags: task.safetyFlags,
        safetyOverride: task.safetyOverride,
        conflictsAvoided: [],
        scoreBreakdown: null,
        reasoning: `${task.reasoning} No conflict-free skilled pro slot available today.`,
        escalationAdvice: task.escalationAdvice,
        residentMessage: msgs.residentMessage,
        proMessage: null,
        createdAt: nowIso,
      };
      newlyScheduled.push(scheduled);
    }
  }

  return newlyScheduled;
}
