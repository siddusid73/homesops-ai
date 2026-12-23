export type TaskCategory =
  | 'plumbing'
  | 'electrical'
  | 'cleaning'
  | 'cooking'
  | 'appliance'
  | 'errand'
  | 'pest_control'
  | 'safety';

export type TaskUrgency = 'critical' | 'high' | 'medium' | 'low';

export type TimeWindow = 'asap' | 'morning' | 'afternoon' | 'evening' | 'any';

export type EngineMode = 'local' | 'gemini' | 'openai';

export type PipelineVersion = 'v1-naive' | 'v2-guardrailed';

export type LanguageCode =
  | 'en'
  | 'hi'
  | 'kn'
  | 'te'
  | 'ta'
  | 'ml'
  | 'mr'
  | 'bn'
  | 'gu'
  | 'pa'
  | 'or'
  | 'as'
  | 'ur'
  | 'kok'
  | 'tcu';

export interface HomeLocation {
  label: string;
  addressLine: string;
  landmark: string;
  area: string;
  city: string;
  pincode: string;
  lat: number | null;
  lng: number | null;
  mapsUrl: string;
  source: 'gps' | 'search' | 'manual';
  tierOverride?: 'metro' | 'tier2' | 'town' | 'village';
}

export interface LLMConfig {
  provider: EngineMode;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export interface Professional {
  id: string;
  name: string;
  role: string;
  skills: TaskCategory[];
  rating: number;
  completedJobs: number;
  shiftStart: string; // "HH:MM"
  shiftEnd: string;   // "HH:MM"
  distanceKm: number;
  languages: string[];
  preferredLanguage: LanguageCode;
  available: boolean;
  phoneMask: string;
  hourlyRateInr: number;
  verified?: boolean;
}

export interface BlackoutWindow {
  id: string;
  label: string;
  start: string; // "HH:MM"
  end: string;   // "HH:MM"
  reason: string;
}

export interface ExtractedTask {
  id: string;
  title: string;
  originalSnippet: string;
  category: TaskCategory;
  urgency: TaskUrgency;
  estimatedMinutes: number;
  requiredSkills: TaskCategory[];
  preferredWindow: TimeWindow;
  safetyFlags: string[];
  safetyOverride: boolean;
  confidence: number;
  reasoning: string;
  needsHumanReview: boolean;
  escalationAdvice?: string;
}

export interface ScoreBreakdown {
  skillMatch: number;
  proximity: number;
  rating: number;
  loadBalance: number;
  languageBonus: number;
  total: number;
}

export interface CustomerAccount {
  id: string;
  name: string;
  email: string;
  phoneMasked: string;
  passwordHash: string; // scrypt salt:hash (never returned in API responses!)
  preferredLanguage: LanguageCode;
  createdAt: string;
}

export interface WorkerAccount {
  proId: string;
  workerCode: string; // e.g. WRK-1001 (issued ONLY after approval!)
  email: string;
  passwordHash: string; // scrypt salt:hash (never exposed to API responses!)
  verificationStatus: 'pending' | 'approved';
  accountHolder: string;
  ifscMasked: string;
  accountMasked: string;
  upiMasked: string;
  encryptedPayoutBlob: string; // AES-256-GCM encrypted JSON of real bank/UPI info
  updatedAt: string;
}

export interface PaymentRecord {
  receiptId: string;
  taskId: string;
  taskTitle: string;
  proId: string;
  proName: string;
  grossAmountInr: number;
  platformFeeInr: number;
  workerNetInr: number;
  method: 'upi_qr' | 'card_demo' | 'cash';
  status: 'paid';
  paidAt: string;
}

export interface AppNotification {
  id: string;
  audience: 'customer' | 'worker';
  proId?: string;
  title: string;
  body: string;
  otpCode?: string;
  taskId?: string;
  read: boolean;
  createdAt: string;
}

export interface ScheduledTask {
  taskId: string;
  customerId?: string | null;
  title: string;
  category: TaskCategory;
  urgency: TaskUrgency;
  status: 'scheduled' | 'in_progress' | 'awaiting_payment' | 'escalated' | 'unassigned' | 'completed';
  proId: string | null;
  proName: string | null;
  proLanguage: LanguageCode | null;
  residentLanguage: LanguageCode;
  dispatchTier: 'language_matched' | 'fallback_any_language' | 'unassigned';
  start: string; // "HH:MM"
  end: string;   // "HH:MM"
  estimatedMinutes: number;
  estimatedCostInr: number;
  arrivalOtp: string | null;
  arrivalVerified?: boolean;
  completionOtp?: string | null;
  completionVerified?: boolean;
  paymentStatus?: 'unpaid' | 'pending' | 'paid';
  receiptId?: string | null;
  safetyFlags: string[];
  safetyOverride: boolean;
  conflictsAvoided: string[];
  scoreBreakdown: ScoreBreakdown | null;
  reasoning: string;
  escalationAdvice?: string;
  residentMessage: string;
  proMessage: string | null;
  createdAt: string;
}

export interface TraceStage {
  stage: 'intake' | 'safety_guardrail' | 'fraud_check' | 'scheduler' | 'comms';
  label: string;
  durationMs: number;
  status: 'ok' | 'warning' | 'escalated';
  summary: string;
  data: unknown;
}

export interface PipelineResult {
  runId: string;
  inputMessage: string;
  engineUsed: string;
  version: PipelineVersion;
  detectedLanguage: LanguageCode;
  detectedLanguageLabel: string;
  languageDetectionMethod: string;
  createdAt: string;
  totalLatencyMs: number;
  promptInjectionDetected: boolean;
  fraudRiskScore: number;
  fraudRiskLevel: 'low' | 'medium' | 'high';
  fraudAction: 'allow' | 'hold_for_verification' | 'block_for_review';
  fraudReasons: string[];
  tasks: ExtractedTask[];
  assignments: ScheduledTask[];
  summary: string;
  residentDigest: string;
  trace: TraceStage[];
  fallbackNotice?: string;
}

export interface DisruptionEvent {
  type: 'pro_cancelled' | 'task_overrun' | 'urgent_drop_in';
  proId?: string;
  taskId?: string;
  extraMinutes?: number;
  message?: string;
}

export interface ReplanChange {
  taskId: string;
  title: string;
  changeType: 'reassigned' | 'shifted' | 'escalated' | 'added' | 'unassigned' | 'unchanged';
  before: { proName: string | null; start: string; end: string; status: string } | null;
  after: { proName: string | null; start: string; end: string; status: string };
  reason: string;
}

export interface ReplanResult {
  event: DisruptionEvent;
  summary: string;
  affectedCount: number;
  unchangedCount: number;
  changes: ReplanChange[];
  residentMessage: string;
  proMessages: { proName: string; message: string }[];
  updatedSchedule: ScheduledTask[];
}

export interface AppState {
  householdName: string;
  neighborhood: string;
  location: HomeLocation;
  preferredLanguage: LanguageCode;
  currentTime: string; // "HH:MM"
  professionals: Professional[];
  blackouts: BlackoutWindow[];
  schedule: ScheduledTask[];
  traces: PipelineResult[];
  workerAccounts?: WorkerAccount[];
  customerAccounts?: CustomerAccount[];
  payments?: PaymentRecord[];
  notifications?: AppNotification[];
}

export interface EvalCase {
  id: string;
  name: string;
  tag: 'simple' | 'compound' | 'hinglish' | 'regional' | 'safety' | 'constraint' | 'adversarial' | 'fraud';
  input: string;
  expectedTaskCount: number;
  expectedCategories: TaskCategory[];
  expectedMaxUrgency: TaskUrgency;
  mustTriggerSafety: boolean;
  mustFlagFraud?: boolean;
  expectedLanguage?: LanguageCode;
  expectedWindow?: TimeWindow;
  blackoutCheck?: boolean;
  notes: string;
}

export interface EvalCaseResult {
  id: string;
  name: string;
  tag: EvalCase['tag'];
  passed: boolean;
  splitOk: boolean;
  categoryAccuracy: number;
  urgencyOk: boolean;
  safetyOk: boolean;
  constraintsOk: boolean;
  latencyMs: number;
  predictedCategories: TaskCategory[];
  predictedUrgencies: TaskUrgency[];
  predictedSafety: boolean;
  issues: string[];
}

export interface EvalSummary {
  version: string;
  engine: string;
  timestamp: string;
  totalCases: number;
  passedCases: number;
  passRate: number;
  taskSplitAccuracy: number;
  categoryAccuracy: number;
  urgencyAccuracy: number;
  safetyRecall: number;
  safetyCasesTotal: number;
  safetyCasesCaught: number;
  constraintSatisfaction: number;
  avgLatencyMs: number;
  weightedScore: number;
  cases: EvalCaseResult[];
}
