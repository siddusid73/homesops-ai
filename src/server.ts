import { existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  AppState,
  BlackoutWindow,
  DisruptionEvent,
  HomeLocation,
  LanguageCode,
  LLMConfig,
  PaymentRecord,
  PipelineVersion,
  TaskCategory,
  TaskUrgency,
} from './types.ts';
import { buildLocationSummary, formatProMessage, formatResidentMessage } from './agent/language.ts';
import { resolveEnvLLMConfig } from './agent/llm.ts';
import { runHomeOpsPipeline } from './agent/pipeline.ts';
import { calculateTaskPrice, getFixedHourlyRate } from './agent/pricing.ts';
import { replanForDisruption } from './agent/replanner.ts';
import { proSpeaksLanguage } from './agent/scheduler.ts';
import { rangesOverlap, toHHMM, toMinutes } from './agent/safety.ts';
import { runEvalSuite } from './eval/harness.ts';
import {
  applySecurityHeaders,
  checkRateLimit,
  decryptSensitive,
  encryptSensitive,
  generateSecureOtp,
  generateSessionToken,
  hashPassword,
  maskAccountNumber,
  maskUpiId,
  verifyPassword,
} from './security.ts';
import { ROOT_DIR, loadState, resetState, sanitizePublicState, saveState } from './store.ts';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const PUBLIC_DIR = join(ROOT_DIR, 'public');
const MAX_BODY_BYTES = 1_000_000;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const PLATFORM_FEE_RATE = 0.1;

// In-memory sessions (production equivalent: Redis session store)
const workerSessions = new Map<string, { proId: string; expiresAt: number }>();
const customerSessions = new Map<string, { customerId: string; expiresAt: number }>();

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function sendJSON(res: ServerResponse, status: number, payload: unknown, extraHeaders?: Record<string, string>): void {
  applySecurityHeaders(res);
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(extraHeaders ?? {}),
  });
  res.end(body);
}

function parseCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  const header = req.headers.cookie ?? '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function getAuthenticatedProId(req: IncomingMessage): string | null {
  const cookies = parseCookies(req);
  const authHeader = req.headers.authorization ?? '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = cookies.homeops_worker_session || bearer;
  if (!token) return null;
  const session = workerSessions.get(token);
  if (!session || Date.now() > session.expiresAt) {
    workerSessions.delete(token);
    return null;
  }
  return session.proId;
}

function getAuthenticatedCustomerId(req: IncomingMessage): string | null {
  const cookies = parseCookies(req);
  const token = cookies.homeops_customer_session;
  if (!token) return null;
  const session = customerSessions.get(token);
  if (!session || Date.now() > session.expiresAt) {
    customerSessions.delete(token);
    return null;
  }
  return session.customerId;
}

function buildCustomerProfile(state: AppState, customerId: string) {
  const acct = state.customerAccounts?.find((c) => c.id === customerId);
  if (!acct) return null;
  const myBookings = state.schedule.filter((s) => s.customerId === customerId);
  const myTaskIds = new Set(myBookings.map((b) => b.taskId));
  const myPayments = (state.payments ?? []).filter((p) => myTaskIds.has(p.taskId));
  return {
    id: acct.id,
    name: acct.name,
    email: acct.email,
    phoneMasked: acct.phoneMasked,
    preferredLanguage: acct.preferredLanguage,
    bookingsCount: myBookings.length,
    totalPaidInr: myPayments.reduce((sum, p) => sum + p.grossAmountInr, 0),
    createdAt: acct.createdAt,
  };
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

function buildWorkerPortalPayload(state: AppState, proId: string) {
  const pro = state.professionals.find((p) => p.id === proId);
  const acct = state.workerAccounts?.find((a) => a.proId === proId);
  if (!pro || !acct) return null;

  let upiId = '';
  try {
    const dec = JSON.parse(decryptSensitive(acct.encryptedPayoutBlob)) as { upiId?: string };
    upiId = dec.upiId ?? '';
  } catch {
    upiId = '';
  }

  const jobs = state.schedule.filter((s) => s.proId === proId);
  const payments = (state.payments ?? []).filter((p) => p.proId === proId);
  const notifications = (state.notifications ?? []).filter((n) => n.audience === 'worker' && n.proId === proId).slice(0, 20);
  const totalEarnedInr = payments.reduce((sum, p) => sum + p.workerNetInr, 0);
  const pendingInr = jobs
    .filter((j) => j.status === 'awaiting_payment' || (j.status !== 'completed' && j.paymentStatus !== 'paid'))
    .reduce((sum, j) => sum + Math.round((j.estimatedCostInr || 0) * (1 - PLATFORM_FEE_RATE)), 0);

  return {
    pro,
    account: {
      workerCode: acct.workerCode,
      verificationStatus: acct.verificationStatus ?? 'approved',
      email: acct.email,
      accountHolder: acct.accountHolder,
      accountMasked: acct.accountMasked,
      ifscMasked: acct.ifscMasked,
      upiMasked: acct.upiMasked,
      upiDeepLinkBase: upiId ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(pro.name)}&cu=INR` : '',
      updatedAt: acct.updatedAt,
    },
    earnings: {
      totalEarnedInr,
      pendingInr,
      completedCount: payments.length,
      activeJobsCount: jobs.filter((j) => j.status !== 'completed').length,
      platformFeePct: Math.round(PLATFORM_FEE_RATE * 100),
    },
    jobs,
    payments,
    notifications,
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
  applySecurityHeaders(res);
  res.writeHead(200, { 'Content-Type': mime });
  res.end(readFileSync(resolvedPath));
  return true;
}

const server = createServer(async (req, res) => {
  const method = req.method ?? 'GET';
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const pathname = url.pathname;

  // Per-IP sliding-window rate limit for API traffic
  if (pathname.startsWith('/api/')) {
    const ip = String(req.socket.remoteAddress ?? 'local');
    const rl = checkRateLimit(ip, 120, 60_000);
    if (!rl.allowed) {
      return sendJSON(
        res,
        429,
        { error: `Too many requests. Please retry in ${rl.resetInSec}s.` },
        { 'Retry-After': String(rl.resetInSec) },
      );
    }
  }

  try {
    if (method === 'GET' && pathname === '/api/health') {
      const envCfg = resolveEnvLLMConfig();
      return sendJSON(res, 200, {
        status: 'ok',
        defaultEngine: envCfg.provider,
        security: {
          passwordHashing: 'scrypt',
          payoutEncryption: 'aes-256-gcm',
          rateLimitPerMin: 120,
          headersEnabled: true,
        },
        timestamp: new Date().toISOString(),
      });
    }

    if (method === 'GET' && pathname === '/api/state') {
      return sendJSON(res, 200, sanitizePublicState(loadState()));
    }

    if (method === 'POST' && pathname === '/api/reset') {
      return sendJSON(res, 200, sanitizePublicState(resetState()));
    }

    // Customer Sign-Up / Login / Logout (salted scrypt + HttpOnly SameSite=Strict cookie)
    if (method === 'POST' && pathname === '/api/customer/signup') {
      const body = await readJSONBody<{
        name?: string;
        email?: string;
        phone?: string;
        password?: string;
        preferredLanguage?: LanguageCode;
      }>(req);
      const name = (body.name ?? '').trim();
      const email = (body.email ?? '').trim().toLowerCase();
      const password = body.password ?? '';
      if (!name || name.length < 2) return sendJSON(res, 400, { error: 'Please enter your full name.' });
      if (!email.includes('@') || !email.includes('.')) return sendJSON(res, 400, { error: 'Please enter a valid email address.' });
      if (password.length < 6) return sendJSON(res, 400, { error: 'Password must be at least 6 characters.' });

      const state = loadState();
      state.customerAccounts = state.customerAccounts ?? [];
      if (state.customerAccounts.some((c) => c.email === email)) {
        return sendJSON(res, 409, { error: 'An account with this email already exists. Please sign in.' });
      }
      const digits = (body.phone ?? '').replace(/\D/g, '');
      const phoneMasked = digits.length >= 4 ? `+91 ••••• ${digits.slice(-4)}` : 'Not added';
      const customerId = `cust-${randomUUID().slice(0, 8)}`;
      state.customerAccounts.push({
        id: customerId,
        name: name.slice(0, 60),
        email: email.slice(0, 120),
        phoneMasked,
        passwordHash: hashPassword(password),
        preferredLanguage: body.preferredLanguage ?? state.preferredLanguage ?? 'en',
        createdAt: new Date().toISOString(),
      });
      saveState(state);

      const token = generateSessionToken();
      customerSessions.set(token, { customerId, expiresAt: Date.now() + SESSION_TTL_MS });
      return sendJSON(
        res,
        201,
        { customer: buildCustomerProfile(state, customerId), state: sanitizePublicState(state) },
        { 'Set-Cookie': `homeops_customer_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7200` },
      );
    }

    if (method === 'POST' && pathname === '/api/customer/login') {
      const body = await readJSONBody<{ email?: string; password?: string }>(req);
      const email = (body.email ?? '').trim().toLowerCase();
      const state = loadState();
      const acct = state.customerAccounts?.find((c) => c.email === email);
      if (!acct || !body.password || !verifyPassword(body.password, acct.passwordHash)) {
        return sendJSON(res, 401, { error: 'Invalid email or password.' });
      }
      const token = generateSessionToken();
      customerSessions.set(token, { customerId: acct.id, expiresAt: Date.now() + SESSION_TTL_MS });
      return sendJSON(
        res,
        200,
        { customer: buildCustomerProfile(state, acct.id), state: sanitizePublicState(state) },
        { 'Set-Cookie': `homeops_customer_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7200` },
      );
    }

    if (method === 'POST' && pathname === '/api/customer/logout') {
      const cookies = parseCookies(req);
      if (cookies.homeops_customer_session) customerSessions.delete(cookies.homeops_customer_session);
      return sendJSON(
        res,
        200,
        { ok: true },
        { 'Set-Cookie': 'homeops_customer_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' },
      );
    }

    if (method === 'GET' && pathname === '/api/customer/me') {
      const customerId = getAuthenticatedCustomerId(req);
      if (!customerId) return sendJSON(res, 401, { error: 'Not signed in.' });
      const profile = buildCustomerProfile(loadState(), customerId);
      if (!profile) return sendJSON(res, 404, { error: 'Account not found.' });
      return sendJSON(res, 200, { customer: profile });
    }

    // Worker Application / Sign-Up (starts PENDING APPROVAL — not eligible for jobs until ops issues Worker ID & password!)
    if (method === 'POST' && pathname === '/api/worker/signup') {
      const body = await readJSONBody<{
        name?: string;
        email?: string;
        phone?: string;
        role?: string;
        skills?: TaskCategory[];
        preferredLanguage?: LanguageCode;
        languages?: string[];
        hourlyRateInr?: number;
        upiId?: string;
      }>(req);

      const name = (body.name ?? '').trim();
      const email = (body.email ?? '').trim().toLowerCase();
      const skills = Array.isArray(body.skills) && body.skills.length > 0 ? body.skills : (['cleaning'] as TaskCategory[]);
      if (!name || name.length < 2) return sendJSON(res, 400, { error: 'Please enter your full name.' });
      if (!email.includes('@')) return sendJSON(res, 400, { error: 'Please enter a valid email address.' });

      const state = loadState();
      state.workerAccounts = state.workerAccounts ?? [];
      if (state.workerAccounts.some((w) => w.email === email)) {
        return sendJSON(res, 409, { error: 'An application with this email already exists.' });
      }

      const proId = `pro-${randomUUID().slice(0, 6)}`;
      const prefLang = body.preferredLanguage ?? 'en';
      const upiId = (body.upiId ?? '').trim() || `${name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 10) || 'worker'}@upi`;
      const langs = Array.isArray(body.languages) && body.languages.length > 0 ? body.languages : ['English'];
      const digits = (body.phone ?? '').replace(/\D/g, '');

      const fixedRate = getFixedHourlyRate(skills[0] ?? 'cleaning', state.location).hourlyRateInr;
      // Locked until approved: available=false & verified=false!
      state.professionals.push({
        id: proId,
        name: name.slice(0, 60),
        role: (body.role ?? 'Service Specialist Applicant').trim().slice(0, 70),
        skills,
        rating: 5.0,
        completedJobs: 0,
        shiftStart: '08:00',
        shiftEnd: '20:00',
        distanceKm: 1.5,
        languages: langs,
        preferredLanguage: prefLang,
        available: false,
        verified: false,
        phoneMask: digits.length >= 4 ? `+91 ••••• ${digits.slice(-4)}` : '+91 ••••• NEW',
        hourlyRateInr: fixedRate,
      });

      // Temporary locked password hash — replaced with official issued password upon ops approval
      const lockedPass = generateSessionToken();
      state.workerAccounts.push({
        proId,
        workerCode: 'PENDING',
        email,
        passwordHash: hashPassword(lockedPass),
        verificationStatus: 'pending',
        accountHolder: name.slice(0, 60),
        ifscMasked: 'Pending',
        accountMasked: '••••',
        upiMasked: maskUpiId(upiId),
        encryptedPayoutBlob: encryptSensitive(JSON.stringify({ accountNumber: '', ifsc: '', upiId })),
        updatedAt: new Date().toISOString(),
      });
      saveState(state);

      return sendJSON(res, 201, {
        status: 'pending_approval',
        message: 'Application submitted! Once our team verifies you, we will issue your official Worker ID and password so you can sign in and start accepting jobs.',
        state: sanitizePublicState(state),
      });
    }

    // Ops Approval: verify applicant, issue official Worker ID + Password, and enable dispatch eligibility
    if (method === 'POST' && pathname.match(/^\/api\/worker\/[^/]+\/approve$/)) {
      const proId = decodeURIComponent(pathname.split('/')[3]!);
      const state = loadState();
      const acct = state.workerAccounts?.find((w) => w.proId === proId);
      const pro = state.professionals.find((p) => p.id === proId);
      if (!acct || !pro) return sendJSON(res, 404, { error: 'Worker application not found.' });

      const nextNum = 1001 + (state.workerAccounts?.filter((w) => w.verificationStatus === 'approved').length ?? 20);
      const workerCode = `WRK-${nextNum}`;
      const issuedPassword = `HM-${generateSecureOtp()}`;

      acct.workerCode = workerCode;
      acct.verificationStatus = 'approved';
      acct.passwordHash = hashPassword(issuedPassword);
      acct.updatedAt = new Date().toISOString();
      pro.available = true;
      pro.verified = true;
      saveState(state);

      return sendJSON(res, 200, {
        approved: { proId, name: pro.name, workerCode, issuedPassword },
        state: sanitizePublicState(state),
      });
    }

    // Worker Auth (accepts official Worker ID e.g. WRK-1001 or proId; blocks pending applicants!)
    if (method === 'POST' && pathname === '/api/worker/login') {
      const body = await readJSONBody<{ workerCode?: string; proId?: string; password?: string }>(req);
      const state = loadState();
      const lookupCode = (body.workerCode ?? '').trim().toUpperCase();
      const acct = state.workerAccounts?.find(
        (a) => (lookupCode && a.workerCode.toUpperCase() === lookupCode) || (body.proId && a.proId === body.proId),
      );
      if (!acct) return sendJSON(res, 401, { error: 'Worker ID not found. Please apply first and wait for approval.' });
      if (acct.verificationStatus === 'pending') {
        return sendJSON(res, 403, { error: 'Your account is still pending verification. Only approved workers with an issued Worker ID & password can sign in.' });
      }
      if (!body.password || !verifyPassword(body.password, acct.passwordHash)) {
        return sendJSON(res, 401, { error: 'Invalid Worker ID or password.' });
      }
      const token = generateSessionToken();
      workerSessions.set(token, { proId: acct.proId, expiresAt: Date.now() + SESSION_TTL_MS });
      return sendJSON(
        res,
        200,
        { portal: buildWorkerPortalPayload(state, acct.proId) },
        { 'Set-Cookie': `homeops_worker_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7200` },
      );
    }

    if (method === 'POST' && pathname === '/api/worker/logout') {
      const cookies = parseCookies(req);
      if (cookies.homeops_worker_session) workerSessions.delete(cookies.homeops_worker_session);
      return sendJSON(
        res,
        200,
        { ok: true },
        { 'Set-Cookie': 'homeops_worker_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' },
      );
    }

    if (method === 'GET' && pathname === '/api/worker/me') {
      const proId = getAuthenticatedProId(req);
      if (!proId) return sendJSON(res, 401, { error: 'Not signed in.' });
      const portal = buildWorkerPortalPayload(loadState(), proId);
      if (!portal) return sendJSON(res, 404, { error: 'Worker account not found.' });
      return sendJSON(res, 200, { portal });
    }

    if (method === 'PATCH' && pathname === '/api/worker/payout') {
      const proId = getAuthenticatedProId(req);
      if (!proId) return sendJSON(res, 401, { error: 'Sign in as a worker to update payout details.' });
      const body = await readJSONBody<{
        accountHolder?: string;
        accountNumber?: string;
        ifsc?: string;
        upiId?: string;
      }>(req);

      const acctNum = (body.accountNumber ?? '').replace(/\s+/g, '');
      const ifsc = (body.ifsc ?? '').trim().toUpperCase();
      const upiId = (body.upiId ?? '').trim();
      if (!upiId.includes('@') && acctNum.length < 8) {
        return sendJSON(res, 400, { error: 'Provide a valid UPI ID (name@bank) or bank account number (8+ digits).' });
      }

      const state = loadState();
      const acct = state.workerAccounts?.find((a) => a.proId === proId);
      if (!acct) return sendJSON(res, 404, { error: 'Worker account not found.' });

      const existing = JSON.parse(decryptSensitive(acct.encryptedPayoutBlob)) as {
        accountNumber?: string;
        ifsc?: string;
        upiId?: string;
      };
      const updatedPlain = {
        accountNumber: acctNum || existing.accountNumber || '',
        ifsc: ifsc || existing.ifsc || '',
        upiId: upiId || existing.upiId || '',
      };

      acct.accountHolder = (body.accountHolder ?? acct.accountHolder).trim().slice(0, 80);
      acct.accountMasked = maskAccountNumber(updatedPlain.accountNumber);
      acct.ifscMasked = updatedPlain.ifsc ? `${updatedPlain.ifsc.slice(0, 4)}••••${updatedPlain.ifsc.slice(-2)}` : acct.ifscMasked;
      acct.upiMasked = maskUpiId(updatedPlain.upiId);
      acct.encryptedPayoutBlob = encryptSensitive(JSON.stringify(updatedPlain));
      acct.updatedAt = new Date().toISOString();
      saveState(state);

      return sendJSON(res, 200, { portal: buildWorkerPortalPayload(state, proId) });
    }

    // Two-OTP Job Lifecycle & Secure Payment Endpoints
    if (method === 'POST' && pathname.match(/^\/api\/schedule\/[^/]+\/verify-arrival$/)) {
      const taskId = decodeURIComponent(pathname.split('/')[3]!);
      const body = await readJSONBody<{ otp?: string }>(req);
      const state = loadState();
      const task = state.schedule.find((s) => s.taskId === taskId);
      if (!task) return sendJSON(res, 404, { error: 'Visit not found.' });
      if (!task.arrivalOtp || String(body.otp ?? '').trim() !== task.arrivalOtp) {
        return sendJSON(res, 400, { error: 'Incorrect Arrival OTP. Ask the customer for the 4-digit OTP on their booking card.' });
      }
      task.arrivalVerified = true;
      task.status = 'in_progress';
      state.notifications = state.notifications ?? [];
      state.notifications.unshift({
        id: `ntf-${randomUUID().slice(0, 8)}`,
        audience: 'customer',
        title: 'Worker Arrived (OTP Verified)',
        body: `${task.proName ?? 'Worker'} verified arrival OTP and started "${task.title}".`,
        taskId: task.taskId,
        read: false,
        createdAt: new Date().toISOString(),
      });
      saveState(state);
      return sendJSON(res, 200, { state: sanitizePublicState(state), task });
    }

    if (method === 'POST' && pathname.match(/^\/api\/schedule\/[^/]+\/request-completion$/)) {
      const taskId = decodeURIComponent(pathname.split('/')[3]!);
      const state = loadState();
      const task = state.schedule.find((s) => s.taskId === taskId);
      if (!task) return sendJSON(res, 404, { error: 'Visit not found.' });
      const completionOtp = generateSecureOtp();
      task.completionOtp = completionOtp;
      task.paymentStatus = 'pending';
      state.notifications = state.notifications ?? [];
      state.notifications.unshift({
        id: `ntf-${randomUUID().slice(0, 8)}`,
        audience: 'customer',
        title: 'Work Finished — Completion OTP Ready',
        body: `Inspect "${task.title}" by ${task.proName ?? 'your worker'}. Enter Completion OTP ${completionOtp} to unlock payment (₹${task.estimatedCostInr || 299}).`,
        otpCode: completionOtp,
        taskId: task.taskId,
        read: false,
        createdAt: new Date().toISOString(),
      });
      saveState(state);
      return sendJSON(res, 200, { state: sanitizePublicState(state), task });
    }

    if (method === 'POST' && pathname.match(/^\/api\/schedule\/[^/]+\/verify-completion$/)) {
      const taskId = decodeURIComponent(pathname.split('/')[3]!);
      const body = await readJSONBody<{ otp?: string }>(req);
      const state = loadState();
      const task = state.schedule.find((s) => s.taskId === taskId);
      if (!task) return sendJSON(res, 404, { error: 'Visit not found.' });
      if (!task.completionOtp || String(body.otp ?? '').trim() !== task.completionOtp) {
        return sendJSON(res, 400, { error: 'Incorrect Completion OTP. Check your Notification Bell for the 4-digit code.' });
      }
      task.completionVerified = true;
      task.status = 'awaiting_payment';
      saveState(state);

      // Prepare payment checkout payload using masked UPI (and real upi://pay link in test preview)
      const acct = state.workerAccounts?.find((a) => a.proId === task.proId);
      let upiId = 'homeops-demo@upi';
      if (acct) {
        try {
          const dec = JSON.parse(decryptSensitive(acct.encryptedPayoutBlob)) as { upiId?: string };
          if (dec.upiId) upiId = dec.upiId;
        } catch {
          upiId = 'homeops-demo@upi';
        }
      }
      const amount = task.estimatedCostInr || 299;
      const upiLink = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(task.proName ?? 'HomeOps Pro')}&am=${amount}&cu=INR&tn=${encodeURIComponent(`HomeOps ${task.taskId}`)}`;

      return sendJSON(res, 200, {
        state: sanitizePublicState(state),
        checkout: {
          taskId: task.taskId,
          title: task.title,
          proName: task.proName,
          amountInr: amount,
          upiMasked: acct?.upiMasked ?? 'ho***@upi',
          upiLink,
          mode: 'demo_sandbox',
        },
      });
    }

    if (method === 'POST' && pathname.match(/^\/api\/schedule\/[^/]+\/pay$/)) {
      const taskId = decodeURIComponent(pathname.split('/')[3]!);
      const body = await readJSONBody<{ method?: 'upi_qr' | 'card_demo' | 'cash' }>(req);
      const state = loadState();
      const task = state.schedule.find((s) => s.taskId === taskId);
      if (!task) return sendJSON(res, 404, { error: 'Visit not found.' });
      if (!task.completionVerified && task.status !== 'awaiting_payment') {
        return sendJSON(res, 400, { error: 'Please verify the Completion OTP before making payment.' });
      }
      if (task.paymentStatus === 'paid') {
        return sendJSON(res, 409, { error: 'This visit is already paid.' });
      }

      const gross = Math.max(1, task.estimatedCostInr || 299);
      const fee = Math.round(gross * PLATFORM_FEE_RATE);
      const net = gross - fee;
      const receiptId = `RCP-${randomUUID().slice(0, 8).toUpperCase()}`;
      const methodUsed = body.method === 'card_demo' || body.method === 'cash' ? body.method : 'upi_qr';

      const payment: PaymentRecord = {
        receiptId,
        taskId: task.taskId,
        taskTitle: task.title,
        proId: task.proId ?? 'unassigned',
        proName: task.proName ?? 'HomeOps Partner',
        grossAmountInr: gross,
        platformFeeInr: fee,
        workerNetInr: net,
        method: methodUsed,
        status: 'paid',
        paidAt: new Date().toISOString(),
      };

      task.status = 'completed';
      task.paymentStatus = 'paid';
      task.receiptId = receiptId;
      state.payments = [payment, ...(state.payments ?? [])];
      state.notifications = state.notifications ?? [];
      state.notifications.unshift({
        id: `ntf-${randomUUID().slice(0, 8)}`,
        audience: 'customer',
        title: 'Payment Receipt Issued',
        body: `Paid ₹${gross} via ${methodUsed.toUpperCase()} for "${task.title}". Receipt ${receiptId}.`,
        taskId: task.taskId,
        read: false,
        createdAt: payment.paidAt,
      });
      if (task.proId) {
        state.notifications.unshift({
          id: `ntf-${randomUUID().slice(0, 8)}`,
          audience: 'worker',
          proId: task.proId,
          title: `Payment Credited: ₹${net}`,
          body: `Received net ₹${net} (gross ₹${gross}, 10% platform fee ₹${fee}) for "${task.title}". Receipt ${receiptId}.`,
          taskId: task.taskId,
          read: false,
          createdAt: payment.paidAt,
        });
      }
      saveState(state);
      return sendJSON(res, 200, { payment, state: sanitizePublicState(state) });
    }

    if (method === 'POST' && pathname === '/api/notifications/read') {
      const state = loadState();
      (state.notifications ?? []).forEach((n) => {
        if (n.audience === 'customer') n.read = true;
      });
      saveState(state);
      return sendJSON(res, 200, { state: sanitizePublicState(state) });
    }

    // Run 5-stage AI dispatch pipeline
    if (method === 'POST' && pathname === '/api/dispatch') {
      const body = await readJSONBody<{
        message?: string;
        commit?: boolean;
        version?: PipelineVersion;
        preferredLanguage?: LanguageCode;
        llmConfig?: Partial<LLMConfig>;
      }>(req);

      const message = (body.message ?? '').trim();
      if (!message) return sendJSON(res, 400, { error: 'Please enter a household request message.' });
      if (message.length > 2000) return sendJSON(res, 400, { error: 'Message must be 2000 characters or fewer.' });

      const state = loadState();
      const version: PipelineVersion = body.version === 'v1-naive' ? 'v1-naive' : 'v2-guardrailed';
      const llmConfig = resolveRequestLLMConfig(body.llmConfig);
      const result = await runHomeOpsPipeline(message, state, llmConfig, version, body.preferredLanguage ?? state.preferredLanguage);

      const customerId = getAuthenticatedCustomerId(req);
      if (body.commit && result.fraudAction === 'allow') {
        const tagged = result.assignments.map((a) => ({ ...a, customerId: customerId ?? 'cust-demo' }));
        state.schedule = [...state.schedule, ...tagged].sort((a, b) => a.start.localeCompare(b.start));
      }
      state.traces = [result, ...state.traces].slice(0, 25);
      saveState(state);
      return sendJSON(res, 200, { result, state: sanitizePublicState(state) });
    }

    if (method === 'POST' && pathname === '/api/schedule/commit') {
      const body = await readJSONBody<{ runId?: string }>(req);
      const state = loadState();
      const run = state.traces.find((t) => t.runId === body.runId);
      if (!run) return sendJSON(res, 404, { error: 'Trace run not found.' });
      if (run.fraudAction !== 'allow') return sendJSON(res, 403, { error: 'Blocked/held requests cannot be committed.' });
      const existingIds = new Set(state.schedule.map((s) => s.taskId));
      const customerId = getAuthenticatedCustomerId(req) ?? 'cust-demo';
      const newOnes = run.assignments.filter((a) => !existingIds.has(a.taskId)).map((a) => ({ ...a, customerId }));
      state.schedule = [...state.schedule, ...newOnes].sort((a, b) => a.start.localeCompare(b.start));
      saveState(state);
      return sendJSON(res, 200, { added: newOnes.length, state: sanitizePublicState(state) });
    }

    if (method === 'PATCH' && pathname.startsWith('/api/schedule/')) {
      const taskId = decodeURIComponent(pathname.replace('/api/schedule/', ''));
      const body = await readJSONBody<{ status?: 'completed' | 'scheduled' }>(req);
      const state = loadState();
      const item = state.schedule.find((s) => s.taskId === taskId);
      if (!item) return sendJSON(res, 404, { error: 'Task not found.' });
      if (body.status === 'completed' || body.status === 'scheduled') item.status = body.status;
      saveState(state);
      return sendJSON(res, 200, { state: sanitizePublicState(state) });
    }

    if (method === 'DELETE' && pathname.startsWith('/api/schedule/')) {
      const taskId = decodeURIComponent(pathname.replace('/api/schedule/', ''));
      const state = loadState();
      state.schedule = state.schedule.filter((s) => s.taskId !== taskId);
      saveState(state);
      return sendJSON(res, 200, { state: sanitizePublicState(state) });
    }

    if (method === 'POST' && pathname === '/api/replan') {
      const body = await readJSONBody<DisruptionEvent & { commit?: boolean }>(req);
      if (!body.type) return sendJSON(res, 400, { error: 'Disruption event type is required.' });
      const state = loadState();
      const replan = replanForDisruption(state, body);
      if (body.commit !== false) {
        state.schedule = replan.updatedSchedule;
        saveState(state);
      }
      return sendJSON(res, 200, { replan, state: sanitizePublicState(state) });
    }

    if (method === 'POST' && pathname === '/api/blackouts') {
      const body = await readJSONBody<Partial<BlackoutWindow>>(req);
      if (!body.label || !body.start || !body.end) return sendJSON(res, 400, { error: 'label, start, and end are required.' });
      if (body.start >= body.end) return sendJSON(res, 400, { error: 'Start time must be earlier than end time.' });
      const state = loadState();
      const blackout: BlackoutWindow = {
        id: `blk-${randomUUID().slice(0, 6)}`,
        label: body.label.trim().slice(0, 60),
        start: body.start,
        end: body.end,
        reason: (body.reason ?? 'Quiet / busy block').trim().slice(0, 120),
      };
      state.blackouts.push(blackout);
      saveState(state);
      return sendJSON(res, 201, { blackout, state: sanitizePublicState(state) });
    }

    if (method === 'DELETE' && pathname.startsWith('/api/blackouts/')) {
      const id = decodeURIComponent(pathname.replace('/api/blackouts/', ''));
      const state = loadState();
      state.blackouts = state.blackouts.filter((b) => b.id !== id);
      saveState(state);
      return sendJSON(res, 200, { state: sanitizePublicState(state) });
    }

    if (method === 'PATCH' && pathname.startsWith('/api/pros/')) {
      const id = decodeURIComponent(pathname.replace('/api/pros/', ''));
      const body = await readJSONBody<{ available?: boolean }>(req);
      const state = loadState();
      const pro = state.professionals.find((p) => p.id === id);
      if (!pro) return sendJSON(res, 404, { error: 'Worker not found.' });
      pro.available = Boolean(body.available);
      saveState(state);
      return sendJSON(res, 200, { state: sanitizePublicState(state) });
    }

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
      if (body.preferredLanguage) state.preferredLanguage = body.preferredLanguage;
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
          tierOverride: body.location.tierOverride,
        };
        merged.mapsUrl = buildLocationSummary(merged, state.householdName).mapsUrl;
        state.location = merged;
        if (merged.label) state.householdName = merged.label;
        if (merged.area || merged.city) state.neighborhood = [merged.area, merged.city].filter(Boolean).join(', ');
      }
      saveState(state);
      return sendJSON(res, 200, { state: sanitizePublicState(state) });
    }

    if (method === 'GET' && pathname === '/api/location/search') {
      const q = (url.searchParams.get('q') ?? '').trim();
      if (!q) return sendJSON(res, 200, { results: [] });
      const OFFLINE_PLACES = [
        { displayName: 'Koramangala, Bengaluru, Karnataka 560034', area: 'Koramangala', city: 'Bengaluru', pincode: '560034', lat: 12.9352, lng: 77.6245 },
        { displayName: 'Indiranagar, Bengaluru, Karnataka 560038', area: 'Indiranagar', city: 'Bengaluru', pincode: '560038', lat: 12.9784, lng: 77.6408 },
        { displayName: 'Whitefield, Bengaluru, Karnataka 560066', area: 'Whitefield', city: 'Bengaluru', pincode: '560066', lat: 12.9698, lng: 77.75 },
        { displayName: 'Banjara Hills, Hyderabad, Telangana 500034', area: 'Banjara Hills', city: 'Hyderabad', pincode: '500034', lat: 17.4156, lng: 78.4347 },
        { displayName: 'Adyar, Chennai, Tamil Nadu 600020', area: 'Adyar', city: 'Chennai', pincode: '600020', lat: 13.0012, lng: 80.2565 },
        { displayName: 'Bandra West, Mumbai, Maharashtra 400050', area: 'Bandra West', city: 'Mumbai', pincode: '400050', lat: 19.0596, lng: 72.8295 },
        { displayName: 'Koregaon Park, Pune, Maharashtra 411001', area: 'Koregaon Park', city: 'Pune', pincode: '411001', lat: 18.5362, lng: 73.8939 },
        { displayName: 'Edappally, Kochi, Kerala 682024', area: 'Edappally', city: 'Kochi', pincode: '682024', lat: 10.0261, lng: 76.3125 },
        { displayName: 'Kadri, Mangaluru, Karnataka 575002', area: 'Kadri', city: 'Mangaluru', pincode: '575002', lat: 12.8886, lng: 74.8559 },
        { displayName: 'Salt Lake, Kolkata, West Bengal 700091', area: 'Salt Lake', city: 'Kolkata', pincode: '700091', lat: 22.5867, lng: 88.4178 },
      ];
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3500);
        const r = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=in&limit=6&q=${encodeURIComponent(q)}`,
          { headers: { 'User-Agent': 'HomeOpsAI-LocalDemo/1.0' }, signal: ctrl.signal },
        );
        clearTimeout(timer);
        if (r.ok) {
          const raw = (await r.json()) as { display_name: string; lat: string; lon: string; address?: Record<string, string> }[];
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
        // Fallback when offline
      }
      const ql = q.toLowerCase();
      return sendJSON(res, 200, { results: OFFLINE_PLACES.filter((p) => p.displayName.toLowerCase().includes(ql)), source: 'local_directory' });
    }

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
      const hitBlackout = state.blackouts.find((b) => rangesOverlap(startMin, endMin, toMinutes(b.start), toMinutes(b.end)));
      if (hitBlackout && urgency !== 'critical') {
        return sendJSON(res, 409, { error: `Time ${start}–${end} overlaps "${hitBlackout.label}" (${hitBlackout.start}–${hitBlackout.end}).` });
      }

      let pickedPro = body.proId ? state.professionals.find((p) => p.id === body.proId && p.available) : undefined;
      let dispatchTier: 'language_matched' | 'fallback_any_language' | 'unassigned' = 'unassigned';
      if (pickedPro) {
        const clash = state.schedule.find(
          (s) => s.proId === pickedPro!.id && s.status !== 'completed' && rangesOverlap(startMin, endMin, toMinutes(s.start) - 15, toMinutes(s.end) + 15),
        );
        if (clash) return sendJSON(res, 409, { error: `${pickedPro.name} is booked ${clash.start}–${clash.end}.` });
        dispatchTier = proSpeaksLanguage(pickedPro, state.preferredLanguage) ? 'language_matched' : 'fallback_any_language';
      } else {
        const candidates = state.professionals.filter((p) => {
          if (!p.available || !p.skills.includes(category)) return false;
          if (toMinutes(p.shiftStart) > startMin || toMinutes(p.shiftEnd) < endMin) return false;
          return !state.schedule.some((s) => s.proId === p.id && s.status !== 'completed' && rangesOverlap(startMin, endMin, toMinutes(s.start) - 15, toMinutes(s.end) + 15));
        });
        const langFirst = candidates.filter((p) => proSpeaksLanguage(p, state.preferredLanguage));
        pickedPro = langFirst[0] ?? candidates[0];
        dispatchTier = langFirst[0] ? 'language_matched' : candidates[0] ? 'fallback_any_language' : 'unassigned';
      }

      const taskId = `manual-${randomUUID().slice(0, 6)}`;
      const loc = buildLocationSummary(state.location, state.householdName);
      const otp = pickedPro ? generateSecureOtp() : null;
      const price = calculateTaskPrice(category, duration, state.location, urgency === 'critical');
      const cost = pickedPro ? price.totalInr : 0;

      const scheduledItem = {
        taskId,
        customerId: getAuthenticatedCustomerId(req) ?? 'cust-demo',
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
        paymentStatus: 'unpaid' as const,
        safetyFlags: [],
        safetyOverride: false,
        conflictsAvoided: ['Booked at customer-selected exact time'],
        scoreBreakdown: null,
        reasoning: pickedPro
          ? `Specifically booked for ${start}–${end} (Fixed ${price.tierLabel} rate ₹${price.hourlyRateInr}/hr → ₹${cost}).`
          : `No worker free at ${start}–${end}.`,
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
      return sendJSON(res, 201, { item: scheduledItem, state: sanitizePublicState(state) });
    }

    if (method === 'POST' && pathname === '/api/eval/run') {
      const body = await readJSONBody<{ llmConfig?: Partial<LLMConfig> }>(req);
      const llmConfig = resolveRequestLLMConfig(body.llmConfig);
      const baseline = await runEvalSuite('v1-naive', { provider: 'local' });
      const candidate = await runEvalSuite('v2-guardrailed', llmConfig);
      return sendJSON(res, 200, { baseline, candidate });
    }

    if (method === 'GET' && serveStatic(pathname, res)) return;
    sendJSON(res, 404, { error: 'Not found.' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    sendJSON(res, 500, { error: message });
  }
});

// Prevent crashes from unexpected async failures
process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));
process.on('uncaughtException', (err) => console.error('Uncaught exception:', err));

server.listen(PORT, HOST, () => {
  console.log(`\n🚀 HomeOps AI running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log('   Security: scrypt passwords · AES-256-GCM bank/UPI encryption · CSP · 120 req/min rate limit');
  console.log('   Press Ctrl+C to stop.\n');
});
