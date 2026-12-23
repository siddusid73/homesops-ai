import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppState, EvalCase, WorkerAccount } from './types.ts';
import { getRateCardForLocation } from './agent/pricing.ts';
import {
  encryptSensitive,
  hashPassword,
  maskAccountNumber,
  maskUpiId,
} from './security.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = join(__dirname, '..');
const DATA_DIR = join(ROOT_DIR, 'data');
const SEED_PATH = join(DATA_DIR, 'seed.json');
const STATE_PATH = join(DATA_DIR, 'state.json');
const EVAL_PATH = join(DATA_DIR, 'eval-dataset.json');

function ensureSecurityCollections(state: AppState): AppState {
  if (!state.notifications) state.notifications = [];
  if (!state.payments) state.payments = [];
  if (!state.customerAccounts) {
    state.customerAccounts = [
      {
        id: 'cust-demo',
        name: 'Demo Household',
        email: 'demo@homeops.local',
        phoneMasked: '+91 ••••• 9001',
        passwordHash: hashPassword('homeops-demo'),
        preferredLanguage: state.preferredLanguage ?? 'en',
        createdAt: new Date().toISOString(),
      },
    ];
  }
  if (!state.workerAccounts || state.workerAccounts.length === 0) {
    // Seed realistic encrypted worker payout accounts (demo password: "homeops-demo")
    const demoPassHash = hashPassword('homeops-demo');
    state.workerAccounts = state.professionals.map((pro, idx): WorkerAccount => {
      const fakeAcct = `50100293${String(1000 + idx * 73)}`;
      const fakeIfsc = `HDFC000${String(120 + idx).padStart(4, '0')}`;
      const handle = pro.name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 10);
      const fakeUpi = `${handle}@okhdfcbank`;
      return {
        proId: pro.id,
        workerCode: `WRK-${1001 + idx}`,
        email: `${handle}@workers.homeops.local`,
        passwordHash: demoPassHash,
        verificationStatus: 'approved',
        accountHolder: pro.name,
        ifscMasked: `${fakeIfsc.slice(0, 4)}••••${fakeIfsc.slice(-2)}`,
        accountMasked: maskAccountNumber(fakeAcct),
        upiMasked: maskUpiId(fakeUpi),
        encryptedPayoutBlob: encryptSensitive(
          JSON.stringify({ accountNumber: fakeAcct, ifsc: fakeIfsc, upiId: fakeUpi }),
        ),
        updatedAt: new Date().toISOString(),
      };
    });
  }
  return state;
}

export function loadSeedState(): AppState {
  const raw = readFileSync(SEED_PATH, 'utf-8');
  return ensureSecurityCollections(JSON.parse(raw) as AppState);
}

export function loadState(): AppState {
  if (!existsSync(STATE_PATH)) {
    const seed = loadSeedState();
    saveState(seed);
    return seed;
  }
  try {
    const raw = readFileSync(STATE_PATH, 'utf-8');
    return ensureSecurityCollections(JSON.parse(raw) as AppState);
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

/**
 * Strips all password hashes, encrypted bank blobs, and internal secrets
 * before returning state to any public client endpoint.
 */
export function sanitizePublicState(state: AppState) {
  return {
    householdName: state.householdName,
    neighborhood: state.neighborhood,
    location: state.location,
    preferredLanguage: state.preferredLanguage,
    currentTime: state.currentTime,
    professionals: state.professionals,
    blackouts: state.blackouts,
    schedule: state.schedule,
    traces: state.traces,
    payments: state.payments ?? [],
    notifications: (state.notifications ?? []).filter((n) => n.audience === 'customer').slice(0, 25),
    workerAccountSummaries: (state.workerAccounts ?? []).map((w) => ({
      proId: w.proId,
      workerCode: w.workerCode,
      verificationStatus: w.verificationStatus ?? 'approved',
      email: w.email,
      accountHolder: w.accountHolder,
      accountMasked: w.accountMasked,
      upiMasked: w.upiMasked,
      ifscMasked: w.ifscMasked,
    })),
    pendingWorkers: (state.workerAccounts ?? [])
      .filter((w) => w.verificationStatus === 'pending')
      .map((w) => {
        const p = state.professionals.find((x) => x.id === w.proId);
        return {
          proId: w.proId,
          name: w.accountHolder,
          email: w.email,
          role: p?.role ?? 'Specialist',
          skills: p?.skills ?? [],
          languages: p?.languages ?? [],
          hourlyRateInr: p?.hourlyRateInr ?? 299,
          appliedAt: w.updatedAt,
        };
      }),
    registeredCustomerCount: (state.customerAccounts ?? []).length,
    rateCard: getRateCardForLocation(state.location),
  };
}
