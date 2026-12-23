<div align="center">

<img src="docs/banner.svg" alt="HomeOps AI Banner" width="100%" />

<br />

[![Live Demo](https://img.shields.io/badge/Live_Demo-Open_App-10B981?style=for-the-badge&logo=render&logoColor=white)](https://homeops-ai-4vf0.onrender.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-Native_Node-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-10B981?style=for-the-badge)](package.json)
[![Tests](https://img.shields.io/badge/Tests-16%2F16_Passing-22C55E?style=for-the-badge)](tests/core.test.ts)
[![Evals](https://img.shields.io/badge/Eval_Score-99.7%2F100-F59E0B?style=for-the-badge)](data/eval-dataset.json)
[![Languages](https://img.shields.io/badge/Indian_Languages-15-6366F1?style=for-the-badge)](src/agent/language.ts)
[![License: MIT](https://img.shields.io/badge/License-MIT-slate?style=for-the-badge)](package.json)

**An AI-assisted household operations & dispatch agent for Indian homes.**  
Turns messy multilingual requests into safe, conflict-free schedules — with safety & fraud guardrails, language-first worker priority, area-based fixed pricing, 2-OTP payments, and a 36-case golden eval suite.

[Live Demo](https://homeops-ai-4vf0.onrender.com) · [Architecture](#-architecture) · [Features](#-features) · [Pricing](#-fixed-task--area-pricing) · [Evals](#-evaluation-benchmark) · [Security](#-security--production-scale) · [Quick Start](#-quick-start)

</div>

---

## Architecture

### End-to-End System Flow

<p align="center">
  <img src="docs/architecture.svg" alt="End-to-End System Flow Architecture" width="100%" />
</p>

### 5-Stage Dispatch Pipeline

<p align="center">
  <img src="docs/pipeline.svg" alt="5-Stage Observable Dispatch Pipeline" width="100%" />
</p>

> **Design principle:** Let AI handle messy human intent (Gemini / OpenAI-compatible / Ollama, with offline fallback). Keep **safety overrides, fraud checks, pricing, and scheduling constraints** deterministic.

---

## Features

| Module | What It Does |
|---|---|
| **15 Indian Languages** | Full-UI switching + Unicode script & code-mix detection for **English, Hindi, Kannada, Telugu, Tamil, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Odia, Assamese, Urdu (RTL), Konkani, and Tulu** (`src/agent/language.ts`, `public/i18n.js`). |
| **Language-First Dispatch** | **Tier 1:** Skilled workers speaking the customer's language are prioritized first. **Tier 2:** Falls back cleanly to the best available specialist with translated dispatch instructions (`src/agent/scheduler.ts`). |
| **Safety Guardrail** | Catches LPG gas leaks, burning smells, sparks, smoke, electric shocks, and floods near live wires — defeating prompt-injection attempts (`src/agent/safety.ts`). |
| **Fraud & Trust Shield** | Flags gift-card scams, OTP/UPI theft, shortened phishing links, impersonation, off-app cash requests, gibberish spam, and rapid-fire duplicate bursts before any worker is dispatched (`src/agent/fraud.ts`). |
| **Location & Directions** | GPS detection, neighborhood search (with offline Indian directory fallback), manual address/landmark/PIN, and auto **Google Maps links** inside worker dispatch messages. |
| **Worker Approval Gate** | New workers apply first (`Pending Approval`, ineligible for jobs) until ops verifies and issues an official **`WRK-XXXX` ID & password**. |
| **2-OTP & Payment Flow** | **Arrival OTP** (doorstep check-in) + server-generated **Completion OTP** (Notification Bell) → unlocks demo UPI/Card/Cash checkout → immutable receipt (`RCP-...`, 90% worker / 10% platform fee). |
| **Timeline & Re-planner** | Pixel-aligned timeline with time-only blocks, hover popovers, Busy/Do-Not-Disturb blocks, manual slot booking, and minimum-disruption replanning for cancellations/overruns (`src/agent/replanner.ts`). |
| **Voice Input & Live AI** | Browser Speech Recognition tuned to the active Indian language + optional live **Gemini / OpenAI-compatible / Ollama** engine (session-only keys). |

---

## Fixed Task & Area Pricing

Fixed hourly rates per task (`src/agent/pricing.ts`), automatically scaled by location tier *(rounded to nearest ₹10)*:

| Task | Metro (`1.0×`) | Tier-2 City (`0.8×`) | Town (`0.65×`) | Village (`0.5×`) |
|---|---:|---:|---:|---:|
| **Pest Control (Bedbugs / Roaches)** | ₹800/hr | ₹640/hr | ₹520/hr | ₹400/hr |
| **Safety / Emergency** | ₹600/hr | ₹480/hr | ₹390/hr | ₹300/hr |
| **Electrical** | ₹400/hr | ₹320/hr | ₹260/hr | ₹200/hr |
| **Appliance (AC / RO / Fridge)** | ₹400/hr | ₹320/hr | ₹260/hr | ₹200/hr |
| **Plumbing** | ₹350/hr | ₹280/hr | ₹230/hr | ₹170/hr |
| **Cooking** | ₹300/hr | ₹240/hr | ₹190/hr | ₹150/hr |
| **Cleaning** | ₹250/hr | ₹200/hr | ₹160/hr | ₹120/hr |
| **Errand** | ₹180/hr | ₹140/hr | ₹120/hr | ₹90/hr |

---

## Evaluation Benchmark

<p align="center">
  <img src="docs/evals-chart.svg" alt="36-Case Golden Eval Suite Comparison" width="100%" />
</p>

Run `npm run eval` to reproduce (`v1-naive` vs `v2-guardrailed`):
- **Weighted Score:** `42.1 → 99.7 / 100` (`+57.6 pts`)
- **Pass Rate:** `4/36 → 36/36` (`100%`) · **Safety Recall:** `1/14 → 14/14` (`100%`)
- **Urgency Accuracy:** `63.9% → 97.2%` · **Constraint Satisfaction:** `69.4% → 100%`

> *Caveat:* This 34-case golden suite verifies regression safety, fraud blocking, and routing invariants — connect a live LLM for broader unseen slang and voice-note transcripts.

---

## Security & Production Scale

| Layer | Implemented Locally | Production Stack (100k+ Users) |
|---|---|---|
| **Auth & Passwords** | Salted `scrypt` + `timingSafeEqual` + `HttpOnly; SameSite=Strict` cookies | OAuth / Phone OTP + Redis session store |
| **Bank & UPI Data** | `AES-256-GCM` at rest; masked API responses (`••••1000`) | AWS KMS / Vault + Razorpay Route / Cashfree (PCI-DSS) |
| **API Protection** | CSP, `X-Frame-Options: DENY`, `nosniff`, `120 req/min` rate limit | API Gateway WAF + distributed Redis rate limiting |
| **Database & Queue** | Atomic JSON file (`data/state.json`) | PostgreSQL (transactional locks) + worker queues |
| **OTP & Routing** | In-app Notification Bell + greedy two-tier solver | MSG91 / Twilio / WhatsApp API + OR-Tools routing |

---

## Quick Start

Requires **Node.js ≥ 22.18** *(native TypeScript — zero `npm install` needed)*.

```bash
git clone https://github.com/siddusid73/homesops-ai.git
cd homesops-ai
npm start        # Web app at http://127.0.0.1:3000
npm run eval     # 36-case golden evaluation suite
npm test         # 16 unit, security & pricing tests
```

### Demo Credentials
- **Customer Sign In:** `demo@homeops.local` / `homeops-demo` *(or **Create Account**)*
- **Worker Portal:** `WRK-1001` – `WRK-1023` / `homeops-demo` *(or **Apply as Worker** → approve in **Workers & Busy Hours** to issue a new `WRK-` ID & password)*
- **Optional Live AI:** Click **Built-in Local Mode** in the top bar to connect **Gemini** or an **OpenAI-compatible / Ollama** endpoint *(keys stay in browser memory only)*.

---

## Key Files

```text
homesops-ai/
├── docs/           # Banner, architecture, pipeline & eval SVG visuals
├── data/           # 23 multilingual workers seed & 34-case eval dataset
├── src/
│   ├── agent/      # language, triage, safety, fraud, pricing, scheduler, replanner, llm, pipeline
│   ├── eval/       # Golden eval harness & CLI runner
│   ├── security.ts # scrypt, AES-256-GCM, headers & rate limiter
│   ├── store.ts    # Atomic JSON persistence & response sanitizer
│   └── server.ts   # Native HTTP REST API + static server
├── public/         # Zero-dependency dashboard UI (HTML/CSS/ES modules)
└── tests/          # 15 unit, security, language & pricing tests
```

---

<div align="center">

Built with **TypeScript**, **Node.js**, and **AI-assisted engineering** · MIT License

</div>
