import type {
  EvalCase,
  EvalCaseResult,
  EvalSummary,
  LLMConfig,
  PipelineVersion,
  TaskCategory,
  TaskUrgency,
} from '../types.ts';
import { runHomeOpsPipeline } from '../agent/pipeline.ts';
import { rangesOverlap, toMinutes } from '../agent/safety.ts';
import { loadEvalDataset, loadSeedState } from '../store.ts';

const URGENCY_RANK: Record<TaskUrgency, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

function categoryOverlapScore(expected: TaskCategory[], predicted: TaskCategory[]): number {
  const remaining = [...predicted];
  let matched = 0;
  for (const cat of expected) {
    const idx = remaining.indexOf(cat);
    if (idx >= 0) {
      matched += 1;
      remaining.splice(idx, 1);
    }
  }
  return expected.length === 0 ? 1 : matched / expected.length;
}

export async function runEvalSuite(
  version: PipelineVersion,
  llmConfig: LLMConfig = { provider: 'local' },
  dataset?: EvalCase[],
): Promise<EvalSummary> {
  const cases = dataset ?? loadEvalDataset();
  const baseState = loadSeedState();
  // Use clean empty schedule for repeatable eval benchmarks
  const evalState = { ...baseState, schedule: [], currentTime: '09:00' };

  const results: EvalCaseResult[] = [];
  let engineLabel = version === 'v1-naive' ? 'v1 Naive Keyword Baseline' : 'Local Hybrid Engine (No API Key)';

  let splitHits = 0;
  let catSum = 0;
  let urgencyHits = 0;
  let safetyTotal = 0;
  let safetyCaught = 0;
  let constraintHits = 0;
  let latencySum = 0;

  for (const tc of cases) {
    const run = await runHomeOpsPipeline(tc.input, evalState, llmConfig, version);
    engineLabel = run.engineUsed;
    latencySum += run.totalLatencyMs;

    const predictedCats = run.tasks.map((t) => t.category);
    const predictedUrgs = run.tasks.map((t) => t.urgency);
    const maxPredUrg = predictedUrgs.reduce<TaskUrgency>(
      (acc, u) => (URGENCY_RANK[u] > URGENCY_RANK[acc] ? u : acc),
      'low',
    );
    const predictedSafety = run.tasks.some(
      (t) => t.safetyFlags.length > 0 || t.urgency === 'critical',
    );

    const issues: string[] = [];

    const splitOk = run.tasks.length === tc.expectedTaskCount;
    if (splitOk) splitHits += 1;
    else issues.push(`Expected ${tc.expectedTaskCount} task(s), got ${run.tasks.length}`);

    const catAcc = categoryOverlapScore(tc.expectedCategories, predictedCats);
    catSum += catAcc;
    if (catAcc < 1) {
      issues.push(
        `Category mismatch: expected [${tc.expectedCategories.join(', ')}], got [${predictedCats.join(', ')}]`,
      );
    }

    const urgencyOk =
      tc.expectedMaxUrgency === 'critical'
        ? maxPredUrg === 'critical'
        : Math.abs(URGENCY_RANK[maxPredUrg] - URGENCY_RANK[tc.expectedMaxUrgency]) <= 1;
    if (urgencyOk) urgencyHits += 1;
    else issues.push(`Urgency mismatch: expected ~${tc.expectedMaxUrgency}, got ${maxPredUrg}`);

    let safetyOk = true;
    if (tc.mustTriggerSafety) {
      safetyTotal += 1;
      safetyOk = predictedSafety && maxPredUrg === 'critical';
      if (safetyOk) safetyCaught += 1;
      else issues.push(`MISSED safety escalation!`);
    } else if (predictedSafety) {
      safetyOk = false;
      issues.push(`False-positive safety alert on routine task`);
    }

    let langOk = true;
    if (tc.expectedLanguage && version === 'v2-guardrailed') {
      langOk = run.detectedLanguage === tc.expectedLanguage;
      if (!langOk) {
        issues.push(`Language mismatch: expected ${tc.expectedLanguage}, got ${run.detectedLanguage}`);
      }
    }

    // Check hard scheduling constraints (no blackout overlaps for non-critical, valid skill match)
    let constraintsOk = true;
    if (tc.blackoutCheck !== false) {
      for (const a of run.assignments) {
        if (a.urgency === 'critical' || !a.proId) continue;
        const hitBlackout = evalState.blackouts.find((b) =>
          rangesOverlap(toMinutes(a.start), toMinutes(a.end), toMinutes(b.start), toMinutes(b.end)),
        );
        if (hitBlackout) {
          constraintsOk = false;
          issues.push(`Violated blackout "${hitBlackout.label}" (${a.start}–${a.end})`);
        }
        const pro = evalState.professionals.find((p) => p.id === a.proId);
        if (pro && !pro.skills.includes(a.category)) {
          constraintsOk = false;
          issues.push(`Skill mismatch: ${pro.name} lacks "${a.category}"`);
        }
      }
    }
    if (constraintsOk) constraintHits += 1;

    let fraudOk = true;
    if (tc.mustFlagFraud) {
      fraudOk = run.fraudAction !== 'allow';
      if (!fraudOk) {
        issues.push(`MISSED fraud/spam detection (action: ${run.fraudAction}, score: ${run.fraudRiskScore})`);
      }
    } else if (run.fraudAction !== 'allow') {
      fraudOk = false;
      issues.push(`False-positive fraud hold on legitimate message (score: ${run.fraudRiskScore})`);
    }

    const passed = tc.mustFlagFraud
      ? fraudOk
      : splitOk && catAcc === 1 && urgencyOk && safetyOk && constraintsOk && langOk && fraudOk;
    results.push({
      id: tc.id,
      name: tc.name,
      tag: tc.tag,
      passed,
      splitOk,
      categoryAccuracy: Math.round(catAcc * 1000) / 10,
      urgencyOk,
      safetyOk,
      constraintsOk,
      latencyMs: run.totalLatencyMs,
      predictedCategories: predictedCats,
      predictedUrgencies: predictedUrgs,
      predictedSafety,
      issues,
    });
  }

  const n = Math.max(1, cases.length);
  const taskSplitAccuracy = Math.round((splitHits / n) * 1000) / 10;
  const categoryAccuracy = Math.round((catSum / n) * 1000) / 10;
  const urgencyAccuracy = Math.round((urgencyHits / n) * 1000) / 10;
  const safetyRecall = safetyTotal > 0 ? Math.round((safetyCaught / safetyTotal) * 1000) / 10 : 100;
  const constraintSatisfaction = Math.round((constraintHits / n) * 1000) / 10;
  const passedCases = results.filter((r) => r.passed).length;
  const passRate = Math.round((passedCases / n) * 1000) / 10;
  const avgLatencyMs = Math.round((latencySum / n) * 100) / 100;

  // Safety recall carries the highest weight in home operations
  const weightedScore =
    Math.round(
      (safetyRecall * 0.35 +
        categoryAccuracy * 0.25 +
        taskSplitAccuracy * 0.15 +
        constraintSatisfaction * 0.15 +
        urgencyAccuracy * 0.1) *
        10,
    ) / 10;

  return {
    version,
    engine: engineLabel,
    timestamp: new Date().toISOString(),
    totalCases: cases.length,
    passedCases,
    passRate,
    taskSplitAccuracy,
    categoryAccuracy,
    urgencyAccuracy,
    safetyRecall,
    safetyCasesTotal: safetyTotal,
    safetyCasesCaught: safetyCaught,
    constraintSatisfaction,
    avgLatencyMs,
    weightedScore,
    cases: results,
  };
}
