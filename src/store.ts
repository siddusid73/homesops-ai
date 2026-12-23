import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppState, EvalCase } from './types.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = join(__dirname, '..');
const DATA_DIR = join(ROOT_DIR, 'data');
const SEED_PATH = join(DATA_DIR, 'seed.json');
const STATE_PATH = join(DATA_DIR, 'state.json');
const EVAL_PATH = join(DATA_DIR, 'eval-dataset.json');

export function loadSeedState(): AppState {
  const raw = readFileSync(SEED_PATH, 'utf-8');
  return JSON.parse(raw) as AppState;
}

export function loadState(): AppState {
  if (!existsSync(STATE_PATH)) {
    const seed = loadSeedState();
    saveState(seed);
    return seed;
  }
  try {
    const raw = readFileSync(STATE_PATH, 'utf-8');
    return JSON.parse(raw) as AppState;
  } catch {
    const seed = loadSeedState();
    saveState(seed);
    return seed;
  }
}

export function saveState(state: AppState): void {
  if (!existsSync(DATA_DIR)) {
    mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STATE_PATH}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
  renameSync(tmpPath, STATE_PATH);
}

export function resetState(): AppState {
  const seed = loadSeedState();
  saveState(seed);
  return seed;
}

export function loadEvalDataset(): EvalCase[] {
  const raw = readFileSync(EVAL_PATH, 'utf-8');
  return JSON.parse(raw) as EvalCase[];
}
