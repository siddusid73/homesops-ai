<div align="center">

<img src="docs/banner.svg" alt="HomeOps AI Banner" width="100%" />

<br />

[![TypeScript](https://img.shields.io/badge/TypeScript-Native_Node-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-10B981?style=for-the-badge)](package.json)
[![Tests](https://img.shields.io/badge/Tests-15%2F15_Passing-22C55E?style=for-the-badge)](tests/core.test.ts)
[![Evals](https://img.shields.io/badge/Eval_Score-99.7%2F100-F59E0B?style=for-the-badge)](data/eval-dataset.json)
[![Languages](https://img.shields.io/badge/Indian_Languages-15-6366F1?style=for-the-badge)](src/agent/language.ts)
[![License: MIT](https://img.shields.io/badge/License-MIT-slate?style=for-the-badge)](package.json)

<br />

**An AI-assisted household operations & dispatch agent for Indian homes.**  
Turns messy multilingual requests into safe, conflict-free schedules — with deterministic safety overrides, fraud checks, language-first worker priority, area-based fixed pricing, 2-OTP completion payments, and a 34-case golden eval lab.

[Quick Start](#-quick-start) · [Architecture](#-architecture) · [Features](#-key-features) · [Eval Lab](#-evaluation-benchmark) · [Pricing](#-fixed-task--area-pricing) · [Security](#-security--production-scale)

</div>

---

## Why HomeOps AI?

Urban households across India don't fail on to-do lists — they fail on **real-world coordination**:
- Cooks or cleaners calling in sick last minute
- Requests arriving in **mixed regional languages** (English, Hinglish, Kanglish, Teluglish, Tanglish, native scripts, or voice notes)
- **Safety hazards buried in casual text** (*"weird burning smell near the geyser switch"*)
- **Language mismatch** between customers and service workers
- **Scam errands, spam bursts, and unverified strangers** entering homes

> **Core engineering principle:**  
> *Let AI handle messy human intent. Let deterministic code enforce safety, fraud checks, pricing, and hard constraints.*

---

## Architecture

<p align="center">
  <img src="docs/pipeline.svg" alt="5-Stage Observable Dispatch Pipeline" width="100%" />
</p>

### End-to-End System Flow Architecture

<p align="center">
  <img src="docs/architecture.svg" alt="End-to-End System Flow Architecture" width="100%" />
</p>

Every run produces an auditable, millisecond-timed JSON trace across all 5 stages so ops and engineers can immediately answer *"why was this worker assigned?"* or *"why was this request blocked?"*.

---

## Key Features

| Area | What It Does |
|---|---|
| **15 Indian Languages** | Full-UI switching + Unicode script & code-mix detection for **English, Hindi, Kannada, Telugu, Tamil, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Odia, Assamese, Urdu (RTL), Konkani, and Tulu** (`src/agent/language.ts`, `public/i18n.js`). |
| **Language-First Dispatch** | **Tier 1:** Skilled workers speaking the customer's language are prioritized first. **Tier 2:** Automatically falls back to the best available specialist with translated dispatch instructions (`src/agent/scheduler.ts`). |
| **Safety Guardrail** | Deterministic override catches LPG gas leaks, burning smells, sparks, smoke, electric shocks, and floods near live wires — defeating prompt-injection attempts (`src/agent/safety.ts`). |
| **Fraud & Trust Shield** | Scores gift-card scams, OTP/UPI theft, shortened phishing links, impersonation, off-app cash requests, gibberish spam, and rapid-fire velocity bursts (`src/agent/fraud.ts`). |
| **Location & Directions** | GPS detection, live neighborhood search (with offline Indian directory fallback), manual address/landmark/PIN, and auto-generated **Google Maps links** inside worker messages. |
| **Worker Approval Gate** | New workers apply first (`Pending Approval`, ineligible for jobs) until ops verifies and issues an official **`WRK-XXXX` ID & password**. |
| **2-OTP & Payment Flow** | Separate **Arrival OTP** (doorstep check-in) + server-generated **Completion OTP** (in Notification Bell) → unlocks demo UPI/Card/Cash checkout → immutable receipt (`RCP-...`, 10% fee / 90% worker payout). |
| **Schedule & Re-planner** | Pixel-aligned timeline with **time-only blocks & hover popovers**, yellow Busy/Do-Not-Disturb blocks, manual slot booking, and minimum-disruption replanning for cancellations/overruns (`src/agent/replanner.ts`). |
| **Pluggable AI Engine** | Connects to **Google Gemini** or any **OpenAI-compatible API** (OpenAI, Groq, OpenRouter, Ollama) with **Built-in Local Mode** working offline out of the box. |

---

## Evaluation Benchmark

<p align="center">
  <img src="docs/evals-chart.svg" alt="34-Case Golden Eval Suite Comparison" width="100%" />
</p>

Run `npm run eval` anytime to reproduce:

| Metric | v1 Naive Baseline | v2 Guardrailed | Delta |
|---|---:|---:|---:|
| **Weighted Score** | `43.0 / 100` | **`99.7 / 100`** | **`+56.7 pts`** |
| **Pass Rate** | `11.8%` (4/34) | **`100.0%` (34/34)** | **`+88.2%`** |
| **Safety Recall** | `7.1%` (1/14) | **`100.0%` (14/14)** | **`+92.9%`** |
| **Category Accuracy** | `51.0%` | **`100.0%`** | **`+49.0%`** |
| **Task Split Accuracy** | `70.6%` | **`100.0%`** | **`+29.4%`** |
| **Urgency Accuracy** | `61.8%` | **`97.1%`** | **`+35.3%`** |
| **Constraint Satisfaction** | `73.5%` | **`100.0%`** | **`+26.5%`** |

> **Honest note:** A 34-case golden regression suite verifies **safety invariants, fraud blocking, and language routing** — not universal NLU perfection. Connecting a live LLM (Gemini / OpenAI / Ollama) dramatically improves generalization on unseen slang and voice notes while the deterministic guardrail and solver preserve hard guarantees.

---

## Fixed Task & Area Pricing

A single-source-of-truth pricing engine (`src/agent/pricing.ts`) enforces fixed hourly rates per task scaled by location tier *(rounded to nearest ₹10)*:

| Task | Metro (`1.0×`) | Tier-2 City (`0.8×`) | Town (`0.65×`) | Village (`0.5×`) |
|---|---:|---:|---:|---:|
| **Safety / Emergency** | ₹600/hr | ₹480/hr | ₹390/hr | ₹300/hr |
| **Electrical** | ₹400/hr | ₹320/hr | ₹260/hr | ₹200/hr |
| **Appliance (AC / RO / Fridge)** | ₹400/hr | ₹320/hr | ₹260/hr | ₹200/hr |
| **Plumbing** | ₹350/hr | ₹280/hr | ₹230/hr | ₹170/hr |
| **Cooking** | ₹300/hr | ₹240/hr | ₹190/hr | ₹150/hr |
| **Cleaning** | ₹250/hr | ₹200/hr | ₹160/hr | ₹120/hr |
| **Errand** | ₹180/hr | ₹140/hr | ₹120/hr | ₹90/hr |

---

## Security & Production Scale

### Implemented Locally (`src/security.ts`, `src/server.ts`)
- **Passwords:** Salted `scrypt` + `crypto.timingSafeEqual`
- **Bank & UPI Details:** `AES-256-GCM` encryption at rest; public APIs strip `passwordHash` and `encryptedPayoutBlob` and return only masked identifiers (`••••1000`, `ra***@okhdfcbank`)
- **Sessions & Headers:** `HttpOnly; SameSite=Strict` cookies, strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`
- **Abuse Controls:** Per-IP sliding-window rate limiting (`120 req/min`, `429`) + body size limits + crash-safe unhandled error guards

### Scaling to 100,000+ (Lakhs) of Users in Production

| Layer | Local Demo | Production Architecture |
|---|---|---|
| **Database** | Atomic JSON file | PostgreSQL with transactional locks & read replicas |
| **Sessions & Rate Limit** | In-memory `Map` | Redis Cluster + API Gateway WAF |
| **Encryption Keys** | Dev env fallback | AWS KMS / GCP Secret Manager / Vault |
| **Payments & Bank Data** | Demo Sandbox QR (`upi://pay` preview) | Razorpay Route / Cashfree / Stripe Connect (PCI-DSS) |
| **OTP Delivery** | In-app Notification Bell | MSG91 / Twilio SMS + WhatsApp Business API |
| **Routing Solver** | Greedy two-tier earliest slot | OR-Tools CP-SAT with live traffic matrices |

---

## Quick Start

Requires **Node.js ≥ 22.18** *(uses native TypeScript type stripping — zero `npm install` required)*.

```bash
# 1. Clone the repository
git clone https://github.com/siddusid73/homesops-ai.git
cd homesops-ai

# 2. Start the web app (http://127.0.0.1:3000)
npm start

# 3. Run the 34-case golden eval suite
npm run eval

# 4. Run all 15 unit, security & pricing tests
npm test
```

### Demo Credentials
- **Customer Sign In:** `demo@homeops.local` / `homeops-demo` *(or click **Create Account**)*
- **Worker Portal Sign In:** `WRK-1001` – `WRK-1020` / `homeops-demo` *(or **Apply as Worker** → approve in **Workers & Busy Hours** to issue a new `WRK-` ID & password)*
- **Optional Live AI:** Click **Built-in Local Mode** in the top-right header to plug in a **Google Gemini** key or **OpenAI-compatible / Ollama** endpoint *(kept in browser session memory only — never written to disk)*.

---

## Project Structure

```text
homesops-ai/
├── docs/                   # Vector banner, pipeline diagram & eval chart
├── data/
│   ├── seed.json           # 20 multilingual workers, default location & busy blocks
│   └── eval-dataset.json   # 34 golden cases (English, regional, safety, fraud)
├── src/
│   ├── agent/
│   │   ├── language.ts     # 15-language detection & native WhatsApp templates
│   │   ├── triage.ts       # Compound task splitter + pluggable LLM triage
│   │   ├── safety.ts       # Independent hazard override & injection shield
│   │   ├── fraud.ts        # Scam, OTP, phishing, gibberish & velocity checks
│   │   ├── pricing.ts      # Fixed task pricing scaled by area tier
│   │   ├── scheduler.ts    # Two-tier language-first constraint solver
│   │   ├── replanner.ts    # Minimum-disruption replanner
│   │   ├── llm.ts          # Gemini / OpenAI-compatible client
│   │   └── pipeline.ts     # 5-stage orchestrator & trace recorder
│   ├── eval/               # Golden eval harness & CLI runner
│   ├── security.ts         # scrypt, AES-256-GCM, headers & rate limiter
│   ├── store.ts            # Atomic JSON persistence & state sanitizer
│   ├── types.ts            # Strict TypeScript domain models
│   └── server.ts           # Native HTTP REST API + static server
├── public/                 # Zero-dependency dashboard UI (HTML/CSS/ES modules)
└── tests/core.test.ts      # 15 unit, security, language & pricing tests
```

---

## Trade-Offs & Learnings

- **Eval-caught bugs fixed during development:** Oxford-comma over-splitting (`"milk, coriander, and eggs"`), shared-script Kannada vs Tulu disambiguation (`ವಾಸನೆ`), appliance shock escalation routing (`fridge body shock` → `electrical`), and Tier-1 language backup matching.
- **Deterministic safety outside the LLM:** Rare false positives on benign words are preferable to a single missed gas leak or electrical fire.
- **Zero runtime dependencies:** Faster startup, zero supply-chain bloat, and easy to read from top to bottom.

---

<div align="center">

Built with **TypeScript**, **Node.js**, and **AI-assisted engineering** · MIT License

</div>
