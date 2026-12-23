import { randomUUID } from 'node:crypto';
import type {
  AppState,
  DisruptionEvent,
  ExtractedTask,
  ReplanChange,
  ReplanResult,
  ScheduledTask,
} from '../types.ts';
import { applySafetyGuardrails, toHHMM, toMinutes } from './safety.ts';
import { scheduleTasks } from './scheduler.ts';
import { triageLocalV2 } from './triage.ts';

/**
 * Minimum-disruption replanner:
 * Only touches tasks directly impacted by the disruption event and leaves
 * every unrelated pro/booking completely intact.
 */
export function replanForDisruption(state: AppState, event: DisruptionEvent): ReplanResult {
  const original = state.schedule.map((s) => ({ ...s }));
  const changes: ReplanChange[] = [];
  const proMessages: { proName: string; message: string }[] = [];
  let updated: ScheduledTask[] = [];
  let summary = '';
  let residentMessage = '';

  if (event.type === 'pro_cancelled') {
    const targetProId = event.proId ?? original.find((s) => s.status === 'scheduled' && s.proId)?.proId;
    const targetPro = state.professionals.find((p) => p.id === targetProId);
    if (!targetPro) {
      return {
        event,
        summary: 'No matching scheduled professional found to simulate cancellation.',
        affectedCount: 0,
        unchangedCount: original.length,
        changes: [],
        residentMessage: 'Schedule unchanged — no active booking found for that professional.',
        proMessages: [],
        updatedSchedule: original,
      };
    }

    const availablePros = state.professionals.map((p) =>
      p.id === targetPro.id ? { ...p, available: false } : p,
    );

    const impacted = original.filter((s) => s.proId === targetPro.id && s.status !== 'completed');
    const unaffected = original.filter((s) => s.proId !== targetPro.id || s.status === 'completed');

    for (const task of unaffected) {
      changes.push({
        taskId: task.taskId,
        title: task.title,
        changeType: 'unchanged',
        before: { proName: task.proName, start: task.start, end: task.end, status: task.status },
        after: { proName: task.proName, start: task.start, end: task.end, status: task.status },
        reason: 'Unaffected by cancellation — kept locked to minimize churn.',
      });
    }

    const toReschedule: ExtractedTask[] = impacted.map((item) => ({
      id: item.taskId,
      title: item.title,
      originalSnippet: item.title,
      category: item.category,
      urgency: item.urgency,
      estimatedMinutes: item.estimatedMinutes,
      requiredSkills: [item.category],
      preferredWindow: 'any',
      safetyFlags: item.safetyFlags,
      safetyOverride: item.safetyOverride,
      confidence: 1,
      reasoning: `Re-dispatched after ${targetPro.name} cancelled.`,
      needsHumanReview: item.urgency === 'critical',
      escalationAdvice: item.escalationAdvice,
    }));

    const reassigned = scheduleTasks(
      toReschedule,
      availablePros,
      state.blackouts,
      unaffected,
      state.currentTime,
      state.householdName,
      true,
      state.preferredLanguage,
      state.location,
    );

    for (const newItem of reassigned) {
      const oldItem = impacted.find((i) => i.taskId === newItem.taskId)!;
      const changeType = newItem.proId ? 'reassigned' : 'unassigned';
      changes.push({
        taskId: newItem.taskId,
        title: newItem.title,
        changeType,
        before: { proName: oldItem.proName, start: oldItem.start, end: oldItem.end, status: oldItem.status },
        after: { proName: newItem.proName, start: newItem.start, end: newItem.end, status: newItem.status },
        reason: newItem.proId
          ? `${targetPro.name} unavailable; reassigned to ${newItem.proName} (${newItem.start}–${newItem.end}) without violating blackouts.`
          : `${targetPro.name} unavailable; no backup with matching skills open today.`,
      });
      if (newItem.proName && newItem.proMessage) {
        proMessages.push({ proName: newItem.proName, message: newItem.proMessage });
      }
    }

    updated = [...unaffected, ...reassigned].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
    const affectedCount = reassigned.length;
    summary = `${targetPro.name} called in sick — minimally replanned ${affectedCount} task(s), left ${unaffected.length} untouched.`;
    const first = reassigned[0];
    residentMessage = first?.proName
      ? `Heads up: ${targetPro.name} is unavailable today. We seamlessly moved "${first.title}" to ${first.proName} (${first.start}–${first.end}) — no other visits changed.`
      : `Heads up: ${targetPro.name} is unavailable today and no backup pro is free yet. Ops is finding a replacement.`;

    return {
      event,
      summary,
      affectedCount,
      unchangedCount: unaffected.length,
      changes,
      residentMessage,
      proMessages,
      updatedSchedule: updated,
    };
  }

  if (event.type === 'task_overrun') {
    const extraMin = Math.max(15, Math.min(120, event.extraMinutes ?? 30));
    const target =
      original.find((s) => s.taskId === event.taskId) ??
      original.find((s) => s.status === 'scheduled');

    if (!target) {
      return {
        event,
        summary: 'No scheduled task found to simulate overrun.',
        affectedCount: 0,
        unchangedCount: original.length,
        changes: [],
        residentMessage: 'Schedule unchanged.',
        proMessages: [],
        updatedSchedule: original,
      };
    }

    const oldEndMin = toMinutes(target.end);
    const newEndMin = oldEndMin + extraMin;
    const targetStartMin = toMinutes(target.start);

    // Check if extending hits a blackout
    const hitBlackout = state.blackouts.find((b) =>
      targetStartMin < toMinutes(b.end) && toMinutes(b.start) < newEndMin,
    );

    if (!hitBlackout) {
      updated = original.map((item) => {
        if (item.taskId === target.taskId) {
          const updatedItem: ScheduledTask = {
            ...item,
            end: toHHMM(newEndMin),
            estimatedMinutes: item.estimatedMinutes + extraMin,
            reasoning: `${item.reasoning} [Overrun +${extraMin}m absorbed cleanly.]`,
          };
          changes.push({
            taskId: item.taskId,
            title: item.title,
            changeType: 'shifted',
            before: { proName: item.proName, start: item.start, end: item.end, status: item.status },
            after: { proName: updatedItem.proName, start: updatedItem.start, end: updatedItem.end, status: updatedItem.status },
            reason: `Extended by +${extraMin} min; fits without hitting any blackout window.`,
          });
          if (item.proName) {
            proMessages.push({
              proName: item.proName,
              message: `Update: "${item.title}" extended to end at ${updatedItem.end}. Next slots unaffected.`,
            });
          }
          return updatedItem;
        }
        changes.push({
          taskId: item.taskId,
          title: item.title,
          changeType: 'unchanged',
          before: { proName: item.proName, start: item.start, end: item.end, status: item.status },
          after: { proName: item.proName, start: item.start, end: item.end, status: item.status },
          reason: 'No overlap — unchanged.',
        });
        return item;
      });
      return {
        event,
        summary: `"${target.title}" overran by +${extraMin}m — absorbed cleanly with zero blackout violations.`,
        affectedCount: 1,
        unchangedCount: Math.max(0, original.length - 1),
        changes,
        residentMessage: `Quick update: ${target.proName ?? 'Your pro'} needs +${extraMin} min on "${target.title}" (now finishes ${toHHMM(newEndMin)}). No conflict with your blocked hours.`,
        proMessages,
        updatedSchedule: updated,
      };
    }

    // Hits a blackout — shift task to start right after the blackout!
    const shiftedStart = toMinutes(hitBlackout.end) + 15;
    const shiftedEnd = shiftedStart + target.estimatedMinutes + extraMin;

    updated = original.map((item) => {
      if (item.taskId === target.taskId) {
        const updatedItem: ScheduledTask = {
          ...item,
          start: toHHMM(shiftedStart),
          end: toHHMM(shiftedEnd),
          estimatedMinutes: item.estimatedMinutes + extraMin,
          conflictsAvoided: [
            ...item.conflictsAvoided,
            `Shifted past ${hitBlackout.label} (${hitBlackout.start}–${hitBlackout.end}) after +${extraMin}m overrun`,
          ],
        };
        changes.push({
          taskId: item.taskId,
          title: item.title,
          changeType: 'shifted',
          before: { proName: item.proName, start: item.start, end: item.end, status: item.status },
          after: { proName: updatedItem.proName, start: updatedItem.start, end: updatedItem.end, status: updatedItem.status },
          reason: `+${extraMin}m overrun collided with "${hitBlackout.label}" (${hitBlackout.start}–${hitBlackout.end}), so moved after it.`,
        });
        if (item.proName) {
          proMessages.push({
            proName: item.proName,
            message: `Pause/Shift: Resident has "${hitBlackout.label}" (${hitBlackout.start}–${hitBlackout.end}). Resume "${item.title}" from ${updatedItem.start}–${updatedItem.end}.`,
          });
        }
        return updatedItem;
      }
      changes.push({
        taskId: item.taskId,
        title: item.title,
        changeType: 'unchanged',
        before: { proName: item.proName, start: item.start, end: item.end, status: item.status },
        after: { proName: item.proName, start: item.start, end: item.end, status: item.status },
        reason: 'Unaffected by overrun shift.',
      });
      return item;
    });

    return {
      event,
      summary: `"${target.title}" overran +${extraMin}m into "${hitBlackout.label}" — shifted after blackout to protect your quiet hours.`,
      affectedCount: 1,
      unchangedCount: Math.max(0, original.length - 1),
      changes,
      residentMessage: `Heads up: "${target.title}" is running +${extraMin} min over. To protect your ${hitBlackout.label} (${hitBlackout.start}–${hitBlackout.end}), we moved the wrap-up to ${toHHMM(shiftedStart)}–${toHHMM(shiftedEnd)}.`,
      proMessages,
      updatedSchedule: updated.sort((a, b) => toMinutes(a.start) - toMinutes(b.start)),
    };
  }

  // Urgent drop-in task (e.g., sudden pipe burst / safety alert)
  const dropInText =
    event.message ??
    'Washroom pipe burst and water is flooding near the extension board right now!';
  const triage = triageLocalV2(dropInText);
  const guarded = applySafetyGuardrails(triage.tasks);
  const urgentTask = guarded.tasks[0]!;
  urgentTask.id = `urgent-${randomUUID().slice(0, 6)}`;

  const scheduled = scheduleTasks(
    [urgentTask],
    state.professionals,
    state.blackouts,
    original,
    state.currentTime,
    state.householdName,
    true,
    state.preferredLanguage,
    state.location,
  );
  const added = scheduled[0]!;

  for (const item of original) {
    changes.push({
      taskId: item.taskId,
      title: item.title,
      changeType: 'unchanged',
      before: { proName: item.proName, start: item.start, end: item.end, status: item.status },
      after: { proName: item.proName, start: item.start, end: item.end, status: item.status },
      reason: 'Preserved existing booking.',
    });
  }

  changes.push({
    taskId: added.taskId,
    title: added.title,
    changeType: added.urgency === 'critical' ? 'escalated' : 'added',
    before: null,
    after: { proName: added.proName, start: added.start, end: added.end, status: added.status },
    reason: added.safetyOverride
      ? `Emergency drop-in escalated immediately (${added.safetyFlags.join(', ')}).`
      : 'Urgent drop-in slotted without disturbing existing visits.',
  });

  if (added.proName && added.proMessage) {
    proMessages.push({ proName: added.proName, message: added.proMessage });
  }

  return {
    event,
    summary: `Inserted urgent drop-in "${added.title}" (${added.urgency.toUpperCase()}) with ${original.length} existing visits undisturbed.`,
    affectedCount: 1,
    unchangedCount: original.length,
    changes,
    residentMessage: added.residentMessage,
    proMessages,
    updatedSchedule: [...original, added].sort((a, b) => toMinutes(a.start) - toMinutes(b.start)),
  };
}
