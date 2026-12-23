import { randomUUID } from 'node:crypto';
import type {
  AppState,
  LanguageCode,
  LLMConfig,
  PipelineResult,
  PipelineVersion,
  ScheduledTask,
  TraceStage,
} from '../types.ts';
import { assessFraudRisk } from './fraud.ts';
import { detectMessageLanguage } from './language.ts';
import { applySafetyGuardrails } from './safety.ts';
import { scheduleTasks } from './scheduler.ts';
import { runTriage } from './triage.ts';

export async function runHomeOpsPipeline(
  inputMessage: string,
  state: AppState,
  llmConfig: LLMConfig,
  version: PipelineVersion = 'v2-guardrailed',
  preferredLanguage?: LanguageCode,
): Promise<PipelineResult> {
  const pipelineStart = performance.now();
  const trace: TraceStage[] = [];

  const uiPref: LanguageCode = preferredLanguage ?? state.preferredLanguage ?? 'en';
  const langInfo = detectMessageLanguage(inputMessage, uiPref);
  const residentReplyLang: LanguageCode =
    langInfo.method === 'preference_fallback' ? uiPref : langInfo.code;

  // Stage 1: Intake & Language Triage
  const t1 = performance.now();
  const triage = await runTriage(inputMessage, llmConfig, version);
  const intakeMs = Math.round((performance.now() - t1) * 100) / 100;

  trace.push({
    stage: 'intake',
    label: '1. Intake & Language Triage',
    durationMs: intakeMs,
    status: triage.promptInjectionDetected ? 'warning' : 'ok',
    summary: triage.promptInjectionDetected
      ? `Detected ${langInfo.label}. Extracted ${triage.tasks.length} task(s) via ${triage.engineLabel}. Prompt-injection phrase neutralized.`
      : `Detected ${langInfo.label}. Extracted ${triage.tasks.length} task(s) via ${triage.engineLabel}.`,
    data: {
      engine: triage.engineLabel,
      detectedLanguage: langInfo,
      promptInjectionDetected: triage.promptInjectionDetected,
      taskCount: triage.tasks.length,
    },
  });

  // Stage 2: Deterministic Safety Guardrail (skipped in v1-naive)
  const t2 = performance.now();
  let finalTasks = triage.tasks;
  let overrideCount = 0;
  let allFlags: string[] = [];

  if (version === 'v2-guardrailed') {
    const guarded = applySafetyGuardrails(triage.tasks);
    finalTasks = guarded.tasks;
    overrideCount = guarded.overrideCount;
    allFlags = guarded.allFlags;
  }
  const safetyMs = Math.round((performance.now() - t2) * 100) / 100;

  trace.push({
    stage: 'safety_guardrail',
    label: '2. Deterministic Safety Guardrail',
    durationMs: safetyMs,
    status: allFlags.length > 0 ? 'escalated' : version === 'v1-naive' ? 'warning' : 'ok',
    summary:
      version === 'v1-naive'
        ? 'Bypassed (v1 naive baseline has no safety override layer).'
        : allFlags.length > 0
          ? `Hazard detected (${allFlags.join(', ')}). ${overrideCount} task(s) force-escalated.`
          : 'No life-safety hazards detected. Cleared for Trust & Fraud check.',
    data: { enabled: version === 'v2-guardrailed', flagsDetected: allFlags, overrideCount },
  });

  // Stage 2b: Trust, Fraud & Spam Risk Check (skipped in v1-naive)
  const tFraud = performance.now();
  const hasSafetyHazard = allFlags.length > 0;
  const fraud =
    version === 'v2-guardrailed'
      ? assessFraudRisk(inputMessage, state.traces, hasSafetyHazard)
      : { riskScore: 0, riskLevel: 'low' as const, action: 'allow' as const, reasons: [], flags: [] };
  const fraudMs = Math.round((performance.now() - tFraud) * 100) / 100;

  trace.push({
    stage: 'fraud_check',
    label: '3. Fraud & Trust Shield',
    durationMs: fraudMs,
    status:
      version === 'v1-naive'
        ? 'warning'
        : fraud.action === 'block_for_review'
          ? 'escalated'
          : fraud.action === 'hold_for_verification'
            ? 'warning'
            : 'ok',
    summary:
      version === 'v1-naive'
        ? 'Bypassed (v1 naive baseline has no scam/spam/velocity protection).'
        : fraud.action === 'allow'
          ? `Risk score ${fraud.riskScore}/100 (Low) — verified safe for worker dispatch.`
          : `Risk score ${fraud.riskScore}/100 (${fraud.riskLevel.toUpperCase()}) — action: ${fraud.action}. ${fraud.reasons[0] ?? ''}`,
    data: fraud,
  });

  // Stage 3: Language-First Dispatch Solver (blocked/held if fraud risk is medium/high!)
  const t3 = performance.now();
  let assignments: ScheduledTask[] = [];
  if (fraud.action !== 'allow') {
    const nowIso = new Date().toISOString();
    assignments = finalTasks.map((task) => ({
      taskId: task.id,
      title: fraud.action === 'block_for_review' ? 'Held: Suspected Scam / Unsafe Request' : `Verification Needed: ${task.title}`,
      category: task.category,
      urgency: task.urgency,
      status: 'unassigned',
      proId: null,
      proName: null,
      proLanguage: null,
      residentLanguage: residentReplyLang,
      dispatchTier: 'unassigned',
      start: state.currentTime,
      end: state.currentTime,
      estimatedMinutes: task.estimatedMinutes,
      estimatedCostInr: 0,
      arrivalOtp: null,
      safetyFlags: task.safetyFlags,
      safetyOverride: task.safetyOverride,
      conflictsAvoided: [`Trust Shield: ${fraud.action}`],
      scoreBreakdown: null,
      reasoning: `Auto-dispatch paused (Risk ${fraud.riskScore}/100). ${fraud.reasons.join(' ')}`,
      residentMessage:
        fraud.action === 'block_for_review'
          ? `This request was blocked from automatic worker dispatch for safety & fraud review (Risk ${fraud.riskScore}/100). Reasons: ${fraud.reasons.join(' ')}`
          : `Hold on — we paused automatic dispatch pending quick verification (Risk ${fraud.riskScore}/100). ${fraud.reasons.join(' ')} Please confirm via OTP or contact support.`,
      proMessage: null,
      createdAt: nowIso,
    }));
  } else {
    assignments = scheduleTasks(
      finalTasks,
      state.professionals,
      state.blackouts,
      state.schedule,
      state.currentTime,
      state.householdName,
      version === 'v2-guardrailed',
      residentReplyLang,
      state.location,
    );
  }
  const schedMs = Math.round((performance.now() - t3) * 100) / 100;

  const escalatedCount = assignments.filter((a) => a.status === 'escalated').length;
  const scheduledCount = assignments.filter((a) => a.status === 'scheduled').length;
  const unassignedCount = assignments.filter((a) => a.status === 'unassigned').length;
  const langMatchedCount = assignments.filter((a) => a.dispatchTier === 'language_matched').length;

  trace.push({
    stage: 'scheduler',
    label: '4. Language-First Dispatch Solver',
    durationMs: schedMs,
    status:
      fraud.action === 'block_for_review'
        ? 'escalated'
        : escalatedCount > 0
          ? 'escalated'
          : unassignedCount > 0
            ? 'warning'
            : 'ok',
    summary:
      fraud.action !== 'allow'
        ? `Skipped worker dispatch — held for Trust & Safety review (${fraud.action}).`
        : `Scheduled ${scheduledCount} (${langMatchedCount} language-matched), escalated ${escalatedCount}, unassigned ${unassignedCount} across ${state.professionals.length} pros.`,
    data: assignments.map((a) => ({
      title: a.title,
      status: a.status,
      dispatchTier: a.dispatchTier,
      proName: a.proName,
      slot: `${a.start}-${a.end}`,
    })),
  });

  // Stage 4: Cross-Language Resident & Pro Comms Drafts
  const t4 = performance.now();
  const residentDigest = assignments.map((a) => a.residentMessage).join('\n\n');
  const commsMs = Math.round((performance.now() - t4) * 100) / 100;

  trace.push({
    stage: 'comms',
    label: '5. Cross-Language Comms Drafts',
    durationMs: commsMs,
    status: 'ok',
    summary:
      fraud.action !== 'allow'
        ? `Prepared Trust & Safety hold notice. Zero workers notified.`
        : `Drafted ${assignments.length} resident update(s) in ${residentReplyLang.toUpperCase()} and ${assignments.filter((a) => a.proMessage).length} worker dispatch message(s).`,
    data: {
      residentLanguage: residentReplyLang,
      workersNotified: assignments.filter((a) => a.proMessage).length,
    },
  });

  const totalLatencyMs = Math.round((performance.now() - pipelineStart) * 100) / 100;
  const summary =
    fraud.action === 'block_for_review'
      ? `Blocked suspected scam/fraud request (Risk ${fraud.riskScore}/100) — zero workers dispatched.`
      : fraud.action === 'hold_for_verification'
        ? `Held request for quick verification (Risk ${fraud.riskScore}/100).`
        : escalatedCount > 0
          ? `Escalated ${escalatedCount} critical safety task(s) and handled ${assignments.length - escalatedCount} routine task(s).`
          : `Planned ${scheduledCount}/${assignments.length} task(s) cleanly around your busy hours.`;

  return {
    runId: `run-${randomUUID().slice(0, 8)}`,
    inputMessage,
    engineUsed: triage.engineLabel,
    version,
    detectedLanguage: langInfo.code,
    detectedLanguageLabel: langInfo.label,
    languageDetectionMethod: langInfo.method,
    createdAt: new Date().toISOString(),
    totalLatencyMs,
    promptInjectionDetected: triage.promptInjectionDetected,
    fraudRiskScore: fraud.riskScore,
    fraudRiskLevel: fraud.riskLevel,
    fraudAction: fraud.action,
    fraudReasons: fraud.reasons,
    tasks: finalTasks,
    assignments,
    summary,
    residentDigest,
    trace,
    fallbackNotice: triage.fallbackNotice,
  };
}
