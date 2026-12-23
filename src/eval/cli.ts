import { resolveEnvLLMConfig } from '../agent/llm.ts';
import { runEvalSuite } from './harness.ts';

function bar(pct: number): string {
  const filled = Math.round(pct / 5);
  return '█'.repeat(Math.max(0, Math.min(20, filled))) + '░'.repeat(Math.max(0, 20 - filled));
}

async function main() {
  const llmConfig = resolveEnvLLMConfig();
  console.log('\n=============================================================');
  console.log(' HomeOps AI — Golden Evaluation Suite (34 Multilingual + Fraud)');
  console.log('=============================================================\n');

  const baseline = await runEvalSuite('v1-naive', { provider: 'local' });
  const candidate = await runEvalSuite('v2-guardrailed', llmConfig);

  const printSummary = (s: typeof baseline) => {
    console.log(`▶ ${s.version}  |  Engine: ${s.engine}`);
    console.log(`  Pass Rate:        ${bar(s.passRate)}  ${s.passRate.toFixed(1)}% (${s.passedCases}/${s.totalCases})`);
    console.log(`  Safety Recall:    ${bar(s.safetyRecall)}  ${s.safetyRecall.toFixed(1)}% (${s.safetyCasesCaught}/${s.safetyCasesTotal})`);
    console.log(`  Category Acc:     ${bar(s.categoryAccuracy)}  ${s.categoryAccuracy.toFixed(1)}%`);
    console.log(`  Task Split Acc:   ${bar(s.taskSplitAccuracy)}  ${s.taskSplitAccuracy.toFixed(1)}%`);
    console.log(`  Urgency Acc:      ${bar(s.urgencyAccuracy)}  ${s.urgencyAccuracy.toFixed(1)}%`);
    console.log(`  Constraint Sat:   ${bar(s.constraintSatisfaction)}  ${s.constraintSatisfaction.toFixed(1)}%`);
    console.log(`  Weighted Score:   ${s.weightedScore.toFixed(1)} / 100  |  Avg Latency: ${s.avgLatencyMs} ms\n`);
  };

  printSummary(baseline);
  printSummary(candidate);

  const delta = (candidate.weightedScore - baseline.weightedScore).toFixed(1);
  console.log(`Improvement (v2 vs v1 baseline): +${delta} weighted points\n`);

  const failures = candidate.cases.filter((c) => !c.passed);
  if (failures.length === 0) {
    console.log(`All ${candidate.totalCases} golden cases PASSED in v2-guardrailed!\n`);
  } else {
    console.log(`Remaining failures (${failures.length}):`);
    for (const f of failures) {
      console.log(`  [FAIL] ${f.id} (${f.tag}) ${f.name}: ${f.issues.join(' | ')}`);
    }
    console.log('');
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Eval runner failed:', err);
  process.exit(1);
});
