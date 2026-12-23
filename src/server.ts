import { existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  BlackoutWindow,
  DisruptionEvent,
  HomeLocation,
  LanguageCode,
  LLMConfig,
  PipelineVersion,
  TaskCategory,
  TaskUrgency,
} from './types.ts';
import { buildLocationSummary, formatProMessage, formatResidentMessage } from './agent/language.ts';
import { resolveEnvLLMConfig } from './agent/llm.ts';
import { runHomeOpsPipeline } from './agent/pipeline.ts';
import { replanForDisruption } from './agent/replanner.ts';
import { proSpeaksLanguage } from './agent/scheduler.ts';
import { rangesOverlap, toHHMM, toMinutes } from './agent/safety.ts';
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

    // Update household profile (name, city/neighborhood, preferred language, full location)
    if (method === 'PATCH' && pathname === '/api/settings') {
      const body = await readJSONBody<{
        householdName?: string;
        neighborhood?: string;
        preferredLanguage?: LanguageCode;
        location?: Partial<HomeLocation>;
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
      if (body.location) {
        const merged: HomeLocation = {
          label: (body.location.label ?? state.location?.label ?? state.householdName).trim().slice(0, 60),
          addressLine: (body.location.addressLine ?? '').trim().slice(0, 140),
          landmark: (body.location.landmark ?? '').trim().slice(0, 100),
          area: (body.location.area ?? '').trim().slice(0, 80),
          city: (body.location.city ?? state.neighborhood).trim().slice(0, 60),
          pincode: (body.location.pincode ?? '').trim().slice(0, 10),
          lat: typeof body.location.lat === 'number' ? body.location.lat : null,
          lng: typeof body.location.lng === 'number' ? body.location.lng : null,
          mapsUrl: '',
          source: body.location.source ?? 'manual',
        };
        merged.mapsUrl = buildLocationSummary(merged, state.householdName).mapsUrl;
        state.location = merged;
        if (merged.label) state.householdName = merged.label;
        if (merged.area || merged.city) {
          state.neighborhood = [merged.area, merged.city].filter(Boolean).join(', ');
        }
      }
      saveState(state);
      return sendJSON(res, 200, { state });
    }

    // Location search proxy (Nominatim when online + built-in Indian cities fallback)
    if (method === 'GET' && pathname === '/api/location/search') {
      const q = (url.searchParams.get('q') ?? '').trim();
      if (!q) return sendJSON(res, 200, { results: [] });

      const OFFLINE_PLACES = [
        { displayName: 'Koramangala, Bengaluru, Karnataka 560034', area: 'Koramangala', city: 'Bengaluru', pincode: '560034', lat: 12.9352, lng: 77.6245 },
        { displayName: 'Indiranagar, Bengaluru, Karnataka 560038', area: 'Indiranagar', city: 'Bengaluru', pincode: '560038', lat: 12.9784, lng: 77.6408 },
        { displayName: 'Whitefield, Bengaluru, Karnataka 560066', area: 'Whitefield', city: 'Bengaluru', pincode: '560066', lat: 12.9698, lng: 77.75 },
        { displayName: 'HSR Layout, Bengaluru, Karnataka 560102', area: 'HSR Layout', city: 'Bengaluru', pincode: '560102', lat: 12.9121, lng: 77.6446 },
        { displayName: 'Banjara Hills, Hyderabad, Telangana 500034', area: 'Banjara Hills', city: 'Hyderabad', pincode: '500034', lat: 17.4156, lng: 78.4347 },
        { displayName: 'Madhapur, Hyderabad, Telangana 500081', area: 'Madhapur', city: 'Hyderabad', pincode: '500081', lat: 17.4483, lng: 78.3915 },
        { displayName: 'Adyar, Chennai, Tamil Nadu 600020', area: 'Adyar', city: 'Chennai', pincode: '600020', lat: 13.0012, lng: 80.2565 },
        { displayName: 'Bandra West, Mumbai, Maharashtra 400050', area: 'Bandra West', city: 'Mumbai', pincode: '400050', lat: 19.0596, lng: 72.8295 },
        { displayName: 'Koregaon Park, Pune, Maharashtra 411001', area: 'Koregaon Park', city: 'Pune', pincode: '411001', lat: 18.5362, lng: 73.8939 },
        { displayName: 'Edappally, Kochi, Kerala 682024', area: 'Edappally', city: 'Kochi', pincode: '682024', lat: 10.0261, lng: 76.3125 },
        { displayName: 'Kadri, Mangaluru, Karnataka 575002', area: 'Kadri', city: 'Mangaluru', pincode: '575002', lat: 12.8886, lng: 74.8559 },
        { displayName: 'Salt Lake, Kolkata, West Bengal 700091', area: 'Salt Lake', city: 'Kolkata', pincode: '700091', lat: 22.5867, lng: 88.4178 },
        { displayName: 'Navrangpura, Ahmedabad, Gujarat 380009', area: 'Navrangpura', city: 'Ahmedabad', pincode: '380009', lat: 23.0365, lng: 72.5611 },
        { displayName: 'Model Town, Chandigarh 160015', area: 'Model Town', city: 'Chandigarh', pincode: '160015', lat: 30.7333, lng: 76.7794 },
        { displayName: 'Saheed Nagar, Bhubaneswar, Odisha 751007', area: 'Saheed Nagar', city: 'Bhubaneswar', pincode: '751007', lat: 20.2906, lng: 85.8453 },
        { displayName: 'Panaji, Goa 403001', area: 'Panaji', city: 'Goa', pincode: '403001', lat: 15.4909, lng: 73.8278 },
      ];

      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3500);
        const r = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=in&limit=6&q=${encodeURIComponent(q)}`,
          {
            headers: { 'User-Agent': 'HomeOpsAI-LocalDemo/1.0' },
            signal: ctrl.signal,
          },
        );
        clearTimeout(timer);
        if (r.ok) {
          const raw = (await r.json()) as {
            display_name: string;
            lat: string;
            lon: string;
            address?: Record<string, string>;
          }[];
          const results = raw.map((item) => ({
            displayName: item.display_name,
            area: item.address?.suburb || item.address?.neighbourhood || item.address?.road || '',
            city: item.address?.city || item.address?.town || item.address?.state_district || '',
            pincode: item.address?.postcode || '',
            lat: Number(item.lat),
            lng: Number(item.lon),
          }));
          if (results.length > 0) return sendJSON(res, 200, { results, source: 'nominatim' });
        }
      } catch {
        // Gracefully fall back to curated Indian neighborhoods when offline
      }

      const ql = q.toLowerCase();
      const filtered = OFFLINE_PLACES.filter((p) => p.displayName.toLowerCase().includes(ql));
      return sendJSON(res, 200, { results: filtered, source: 'local_directory' });
    }

    // Specific manual booking (customer picks exact time, duration, trade, and optional worker)
    if (method === 'POST' && pathname === '/api/schedule/manual') {
      const body = await readJSONBody<{
        title?: string;
        category?: TaskCategory;
        urgency?: TaskUrgency;
        start?: string;
        durationMinutes?: number;
        proId?: string;
      }>(req);

      const title = (body.title ?? '').trim();
      const category = (body.category ?? 'cleaning') as TaskCategory;
      const urgency = (body.urgency ?? 'medium') as TaskUrgency;
      const start = body.start ?? '10:00';
      const duration = Math.max(15, Math.min(240, Number(body.durationMinutes ?? 60)));

      if (!title) return sendJSON(res, 400, { error: 'Please describe the issue or task.' });
      if (!/^\d{2}:\d{2}$/.test(start)) return sendJSON(res, 400, { error: 'Invalid start time.' });

      const state = loadState();
      const startMin = toMinutes(start);
      const endMin = startMin + duration;
      const end = toHHMM(endMin);

      // Check blackout warning
      const hitBlackout = state.blackouts.find((b) =>
        rangesOverlap(startMin, endMin, toMinutes(b.start), toMinutes(b.end)),
      );
      if (hitBlackout && urgency !== 'critical') {
        return sendJSON(res, 409, {
          error: `Selected time ${start}–${end} overlaps your busy block "${hitBlackout.label}" (${hitBlackout.start}–${hitBlackout.end}). Pick another time or remove the busy block.`,
        });
      }

      let pickedPro = body.proId ? state.professionals.find((p) => p.id === body.proId && p.available) : undefined;
      let dispatchTier: 'language_matched' | 'fallback_any_language' | 'unassigned' = 'unassigned';

      if (pickedPro) {
        const clash = state.schedule.find(
          (s) => s.proId === pickedPro!.id && s.status !== 'completed' && rangesOverlap(startMin, endMin, toMinutes(s.start) - 15, toMinutes(s.end) + 15),
        );
        if (clash) {
          return sendJSON(res, 409, {
            error: `${pickedPro.name} is already booked from ${clash.start}–${clash.end}. Choose another slot or leave worker on Auto-assign.`,
          });
        }
        dispatchTier = proSpeaksLanguage(pickedPro, state.preferredLanguage) ? 'language_matched' : 'fallback_any_language';
      } else {
        // Auto-pick best skilled free worker at exact requested time (language-first!)
        const candidates = state.professionals.filter((p) => {
          if (!p.available || !p.skills.includes(category)) return false;
          if (toMinutes(p.shiftStart) > startMin || toMinutes(p.shiftEnd) < endMin) return false;
          return !state.schedule.some(
            (s) => s.proId === p.id && s.status !== 'completed' && rangesOverlap(startMin, endMin, toMinutes(s.start) - 15, toMinutes(s.end) + 15),
          );
        });
        const langFirst = candidates.filter((p) => proSpeaksLanguage(p, state.preferredLanguage));
        pickedPro = (langFirst[0] ?? candidates[0]);
        dispatchTier = langFirst[0] ? 'language_matched' : candidates[0] ? 'fallback_any_language' : 'unassigned';
      }

      const taskId = `manual-${randomUUID().slice(0, 6)}`;
      const loc = buildLocationSummary(state.location, state.householdName);
      const otp = pickedPro ? String(1000 + (Math.floor(Math.random() * 9000))) : null;
      const cost = pickedPro ? Math.ceil(((pickedPro.hourlyRateInr || 299) * duration) / 60 / 10) * 10 : 0;

      const scheduledItem = {
        taskId,
        title,
        category,
        urgency,
        status: (pickedPro ? (urgency === 'critical' ? 'escalated' : 'scheduled') : 'unassigned') as 'scheduled' | 'escalated' | 'unassigned',
        proId: pickedPro?.id ?? null,
        proName: pickedPro?.name ?? null,
        proLanguage: pickedPro?.preferredLanguage ?? null,
        residentLanguage: state.preferredLanguage,
        dispatchTier,
        start,
        end,
        estimatedMinutes: duration,
        estimatedCostInr: cost,
        arrivalOtp: otp,
        safetyFlags: [],
        safetyOverride: false,
        conflictsAvoided: ['Booked at customer-selected exact time'],
        scoreBreakdown: null,
        reasoning: pickedPro
          ? `Specifically booked for ${start}–${end} (${dispatchTier === 'language_matched' ? 'matched customer language' : 'available specialist'}).`
          : `No skilled worker free at exact time ${start}–${end}.`,
        residentMessage: formatResidentMessage(state.preferredLanguage, {
          isCritical: urgency === 'critical',
          proName: pickedPro?.name ?? null,
          title,
          category,
          urgency,
          start,
          end,
          estimatedCostInr: cost,
          arrivalOtp: otp,
        }),
        proMessage: pickedPro
          ? formatProMessage(pickedPro.preferredLanguage, {
              isCritical: urgency === 'critical',
              proFirstName: pickedPro.name.split(' ')[0]!,
              locationLabel: loc.label,
              mapsUrl: loc.mapsUrl,
              title,
              start,
              end,
              estimatedMinutes: duration,
              safetyFlags: [],
            })
          : null,
        createdAt: new Date().toISOString(),
      };

      state.schedule.push(scheduledItem);
      state.schedule.sort((a, b) => a.start.localeCompare(b.start));
      saveState(state);
      return sendJSON(res, 201, { item: scheduledItem, state });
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
