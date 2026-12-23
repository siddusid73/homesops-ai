import { randomUUID } from 'node:crypto';
import type {
  AppState,
  LanguageCode,
  LLMConfig,
  PipelineResult,
  PipelineVersion,
  TraceStage,
} from '../types.ts';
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

  // Detect resident language (Unicode script -> Romanized lexicon -> UI preference)
  const uiPref: LanguageCode = preferredLanguage ?? state.preferredLanguage ?? 'en';
  const langInfo = detectMessageLanguage(inputMessage, uiPref);
  // Draft resident confirmation in the detected language if strongly identified, otherwise UI preference
  const residentReplyLang: LanguageCode =
    langInfo.method === 'preference_fallback' ? uiPref : langInfo.code;

  // Stage 1: Intake & Multi-task Triage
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
      tasks: triage.tasks.map((t) => ({
        title: t.title,
        category: t.category,
        urgency: t.urgency,
        estimatedMinutes: t.estimatedMinutes,
        preferredWindow: t.preferredWindow,
      })),
    },
  });

  // Stage 2: Independent Safety Guardrail (skipped in v1-naive for honest eval comparison)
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
          : 'No life-safety hazards detected. Cleared for standard constraint scheduling.',
    data: {
      enabled: version === 'v2-guardrailed',
      flagsDetected: allFlags,
      overrideCount,
    },
  });

  // Stage 3: Two-Tier Language-First Constraint Solver
  const t3 = performance.now();
  const assignments = scheduleTasks(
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
  const schedMs = Math.round((performance.now() - t3) * 100) / 100;

  const escalatedCount = assignments.filter((a) => a.status === 'escalated').length;
  const scheduledCount = assignments.filter((a) => a.status === 'scheduled').length;
  const unassignedCount = assignments.filter((a) => a.status === 'unassigned').length;
  const langMatchedCount = assignments.filter((a) => a.dispatchTier === 'language_matched').length;

  trace.push({
    stage: 'scheduler',
    label: '3. Language-First Dispatch Solver',
    durationMs: schedMs,
    status: escalatedCount > 0 ? 'escalated' : unassignedCount > 0 ? 'warning' : 'ok',
    summary: `Scheduled ${scheduledCount} (${langMatchedCount} language-matched), escalated ${escalatedCount}, unassigned ${unassignedCount} across ${state.professionals.length} pros.`,
    data: assignments.map((a) => ({
      title: a.title,
      status: a.status,
      dispatchTier: a.dispatchTier,
      proName: a.proName,
      proLanguage: a.proLanguage,
      slot: `${a.start}-${a.end}`,
      estimatedCostInr: a.estimatedCostInr,
      conflictsAvoided: a.conflictsAvoided,
    })),
  });

  // Stage 4: Cross-Language Resident & Pro Comms Drafts
  const t4 = performance.now();
  const residentDigest = assignments.map((a) => a.residentMessage).join('\n\n');
  const commsMs = Math.round((performance.now() - t4) * 100) / 100;

  trace.push({
    stage: 'comms',
    label: '4. Cross-Language Comms Drafts',
    durationMs: commsMs,
    status: 'ok',
    summary: `Drafted ${assignments.length} resident update(s) in ${residentReplyLang.toUpperCase()} and ${assignments.filter((a) => a.proMessage).length} pro message(s) in each pro's native language.`,
    data: {
      residentLanguage: residentReplyLang,
      proLanguages: assignments.filter((a) => a.proLanguage).map((a) => `${a.proName}: ${a.proLanguage}`),
    },
  });

  const totalLatencyMs = Math.round((performance.now() - pipelineStart) * 100) / 100;
  const summary =
    escalatedCount > 0
      ? `Escalated ${escalatedCount} critical safety task(s) and handled ${assignments.length - escalatedCount} routine task(s).`
      : `Planned ${scheduledCount}/${assignments.length} task(s) cleanly around your blackout windows.`;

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
    tasks: finalTasks,
    assignments,
    summary,
    residentDigest,
    trace,
    fallbackNotice: triage.fallbackNotice,
  };
}
