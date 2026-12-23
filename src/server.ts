import { existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  BlackoutWindow,
  DisruptionEvent,
  LanguageCode,
  LLMConfig,
  PipelineVersion,
} from './types.ts';
import { resolveEnvLLMConfig } from './agent/llm.ts';
import { runHomeOpsPipeline } from './agent/pipeline.ts';
import { replanForDisruption } from './agent/replanner.ts';
import { runEvalSuite } from './eval/harness.ts';
import { ROOT_DIR, loadState, resetState, saveState } from './store.ts';

const PORT = Number(process.env.PORT ?? 3000);
const PUBLIC_DIR = join(ROOT_DIR, 'public');
const MAX_BODY_BYTES = 1_000_000;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function sendJSON(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJSONBody<T>(req: IncomingMessage): Promise<T> {
  return new Promise((resolvePromise, reject) => {
    let total = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request payload too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf-8');
        resolvePromise((raw ? JSON.parse(raw) : {}) as T);
      } catch {
        reject(new Error('Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

function resolveRequestLLMConfig(override?: Partial<LLMConfig>): LLMConfig {
  const envCfg = resolveEnvLLMConfig();
  if (!override || !override.provider) return envCfg;
  if (override.provider === 'local') return { provider: 'local' };
  return {
    provider: override.provider,
    apiKey: override.apiKey?.trim() || envCfg.apiKey,
    baseUrl: override.baseUrl?.trim() || envCfg.baseUrl,
    model: override.model?.trim() || envCfg.model,
  };
}

function serveStatic(reqPath: string, res: ServerResponse): boolean {
  const target = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolvedPath = resolve(PUBLIC_DIR, normalize(target));
  if (!resolvedPath.startsWith(PUBLIC_DIR) || !existsSync(resolvedPath)) {
    return false;
  }
  const ext = extname(resolvedPath).toLowerCase();
  const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  res.end(readFileSync(resolvedPath));
  return true;
}

const server = createServer(async (req, res) => {
  const method = req.method ?? 'GET';
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const pathname = url.pathname;

  try {
    // Health & state
    if (method === 'GET' && pathname === '/api/health') {
      const envCfg = resolveEnvLLMConfig();
      return sendJSON(res, 200, {
        status: 'ok',
        defaultEngine: envCfg.provider,
        timestamp: new Date().toISOString(),
      });
    }

    if (method === 'GET' && pathname === '/api/state') {
      return sendJSON(res, 200, loadState());
    }

    if (method === 'POST' && pathname === '/api/reset') {
      return sendJSON(res, 200, resetState());
    }

    // Run 4-stage AI dispatch pipeline (preview or commit)
    if (method === 'POST' && pathname === '/api/dispatch') {
      const body = await readJSONBody<{
        message?: string;
        commit?: boolean;
        version?: PipelineVersion;
        preferredLanguage?: LanguageCode;
        llmConfig?: Partial<LLMConfig>;
      }>(req);

      const message = (body.message ?? '').trim();
      if (!message) {
        return sendJSON(res, 400, { error: 'Please enter a household request message.' });
      }
      if (message.length > 2000) {
        return sendJSON(res, 400, { error: 'Message must be 2000 characters or fewer.' });
      }

      const state = loadState();
      const version: PipelineVersion = body.version === 'v1-naive' ? 'v1-naive' : 'v2-guardrailed';
      const llmConfig = resolveRequestLLMConfig(body.llmConfig);
      const result = await runHomeOpsPipeline(
        message,
        state,
        llmConfig,
        version,
        body.preferredLanguage ?? state.preferredLanguage,
      );

      if (body.commit) {
        state.schedule = [...state.schedule, ...result.assignments].sort((a, b) =>
          a.start.localeCompare(b.start),
        );
      }
      state.traces = [result, ...state.traces].slice(0, 25);
      saveState(state);

      return sendJSON(res, 200, { result, state });
    }

    // Commit an already-previewed assignment list
    if (method === 'POST' && pathname === '/api/schedule/commit') {
      const body = await readJSONBody<{ runId?: string }>(req);
      const state = loadState();
      const run = state.traces.find((t) => t.runId === body.runId);
      if (!run) {
        return sendJSON(res, 404, { error: 'Trace run not found.' });
      }
      const existingIds = new Set(state.schedule.map((s) => s.taskId));
      const newOnes = run.assignments.filter((a) => !existingIds.has(a.taskId));
      state.schedule = [...state.schedule, ...newOnes].sort((a, b) =>
        a.start.localeCompare(b.start),
      );
      saveState(state);
      return sendJSON(res, 200, { added: newOnes.length, state });
    }

    // Mark task complete or delete
    if (method === 'PATCH' && pathname.startsWith('/api/schedule/')) {
      const taskId = decodeURIComponent(pathname.replace('/api/schedule/', ''));
      const body = await readJSONBody<{ status?: 'completed' | 'scheduled' }>(req);
      const state = loadState();
      const item = state.schedule.find((s) => s.taskId === taskId);
      if (!item) return sendJSON(res, 404, { error: 'Task not found.' });
      if (body.status === 'completed' || body.status === 'scheduled') {
        item.status = body.status;
      }
      saveState(state);
      return sendJSON(res, 200, { state });
    }

    if (method === 'DELETE' && pathname.startsWith('/api/schedule/')) {
      const taskId = decodeURIComponent(pathname.replace('/api/schedule/', ''));
      const state = loadState();
      state.schedule = state.schedule.filter((s) => s.taskId !== taskId);
      saveState(state);
      return sendJSON(res, 200, { state });
    }

    // Disruption replanner
    if (method === 'POST' && pathname === '/api/replan') {
      const body = await readJSONBody<DisruptionEvent & { commit?: boolean }>(req);
      if (!body.type) return sendJSON(res, 400, { error: 'Disruption event type is required.' });
      const state = loadState();
      const replan = replanForDisruption(state, body);
      if (body.commit !== false) {
        state.schedule = replan.updatedSchedule;
        saveState(state);
      }
      return sendJSON(res, 200, { replan, state });
    }

    // Manage blackout windows
    if (method === 'POST' && pathname === '/api/blackouts') {
      const body = await readJSONBody<Partial<BlackoutWindow>>(req);
      if (!body.label || !body.start || !body.end) {
        return sendJSON(res, 400, { error: 'label, start, and end are required.' });
      }
      if (body.start >= body.end) {
        return sendJSON(res, 400, { error: 'Blackout start time must be earlier than end time.' });
      }
      const state = loadState();
      const blackout: BlackoutWindow = {
        id: `blk-${randomUUID().slice(0, 6)}`,
        label: body.label.trim().slice(0, 60),
        start: body.start,
        end: body.end,
        reason: (body.reason ?? 'Household quiet / do-not-disturb block').trim().slice(0, 120),
      };
      state.blackouts.push(blackout);
      saveState(state);
      return sendJSON(res, 201, { blackout, state });
    }

    if (method === 'DELETE' && pathname.startsWith('/api/blackouts/')) {
      const id = decodeURIComponent(pathname.replace('/api/blackouts/', ''));
      const state = loadState();
      state.blackouts = state.blackouts.filter((b) => b.id !== id);
      saveState(state);
      return sendJSON(res, 200, { state });
    }

    // Toggle professional availability
    if (method === 'PATCH' && pathname.startsWith('/api/pros/')) {
      const id = decodeURIComponent(pathname.replace('/api/pros/', ''));
      const body = await readJSONBody<{ available?: boolean }>(req);
      const state = loadState();
      const pro = state.professionals.find((p) => p.id === id);
      if (!pro) return sendJSON(res, 404, { error: 'Professional not found.' });
      pro.available = Boolean(body.available);
      saveState(state);
      return sendJSON(res, 200, { state });
    }

    // Update household profile (name, city/neighborhood, preferred language)
    if (method === 'PATCH' && pathname === '/api/settings') {
      const body = await readJSONBody<{
        householdName?: string;
        neighborhood?: string;
        preferredLanguage?: LanguageCode;
      }>(req);
      const state = loadState();
      if (typeof body.householdName === 'string' && body.householdName.trim()) {
        state.householdName = body.householdName.trim().slice(0, 60);
      }
      if (typeof body.neighborhood === 'string' && body.neighborhood.trim()) {
        state.neighborhood = body.neighborhood.trim().slice(0, 60);
      }
      if (body.preferredLanguage) {
        state.preferredLanguage = body.preferredLanguage;
      }
      saveState(state);
      return sendJSON(res, 200, { state });
    }

    // Golden AI Evaluation Suite (v1 naive vs v2 guardrailed / live LLM)
    if (method === 'POST' && pathname === '/api/eval/run') {
      const body = await readJSONBody<{ llmConfig?: Partial<LLMConfig> }>(req);
      const llmConfig = resolveRequestLLMConfig(body.llmConfig);
      const baseline = await runEvalSuite('v1-naive', { provider: 'local' });
      const candidate = await runEvalSuite('v2-guardrailed', llmConfig);
      return sendJSON(res, 200, { baseline, candidate });
    }

    // Static assets
    if (method === 'GET' && serveStatic(pathname, res)) {
      return;
    }

    sendJSON(res, 404, { error: 'Not found.' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    sendJSON(res, 500, { error: message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  const envCfg = resolveEnvLLMConfig();
  console.log(`\n🚀 HomeOps AI running at http://127.0.0.1:${PORT}`);
  console.log(`   Default triage engine: ${envCfg.provider}`);
  console.log(`   Press Ctrl+C to stop.\n`);
});
