<div align="center">

<img src="docs/banner.svg" alt="HomeOps AI Banner" width="100%" />

<br />

[![TypeScript](https://img.shields.io/badge/TypeScript-Native_Node-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-10B981?style=for-the-badge)](package.json)
[![Tests](https://img.shields.io/badge/Tests-15%2F15_Passing-22C55E?style=for-the-badge)](tests/core.test.ts)
[![Evals](https://img.shields.io/badge/Eval_Score-99.7%2F100-F59E0B?style=for-the-badge)](data/eval-dataset.json)
[![Languages](https://img.shields.io/badge/Indian_Languages-15-6366F1?style=for-the-badge)](src/agent/language.ts)

**Household operations & dispatch agent for Indian homes.**  
Turns messy multilingual requests into safe, conflict-free schedules — with deterministic safety/fraud guardrails, language-first worker priority, area-based fixed pricing, 2-OTP payments, and a 34-case eval lab.

[Architecture](#-architecture) · [Features](#-features) · [Evals](#-eval-benchmark) · [Quick Start](#-quick-start)

</div>

---

## Architecture

<p align="center">
  <img src="docs/architecture.svg" alt="End-to-End System Flow Architecture" width="100%" />
</p>

> **Core design choice:** Let AI handle messy human intent (Gemini / OpenAI-compatible / Ollama, with offline fallback). Keep **safety, fraud checks, pricing, and scheduling constraints** deterministic.

---

## Features

- **15 Indian Languages:** Full-UI switching + script/code-mix detection (English, Hindi, Kannada, Telugu, Tamil, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Odia, Assamese, Urdu with RTL, Konkani, Tulu) and native-language WhatsApp drafts.
- **Language-First Dispatch:** Tier-1 prioritizes skilled workers speaking the customer's language; Tier-2 falls back to the best available specialist if none are free.
- **Safety & Fraud Guardrails:** Force-escalates gas leaks, burning smells, sparks, smoke, and shocks (beats prompt injections); blocks gift-card scams, OTP theft, phishing links, gibberish spam, and rapid-fire duplicate bursts.
- **Fixed Area-Aware Pricing:** Standard `₹/hr` rates per task scaled by location tier — **Metro (`1.0×`)**, **Tier-2 City (`0.8×`)**, **Town (`0.65×`)**, and **Village (`0.5×`)** *(e.g. Plumbing ₹350/hr metro → ₹170/hr village; Electrical ₹400/hr → ₹200/hr)*.
- **Worker Approval & 2-OTP Payments:** New workers apply (`Pending`) until ops approves and issues an official **`WRK-` ID & password**. Visits use **Arrival OTP** + **Completion OTP** (Notification Bell) to unlock a demo UPI/Card/Cash checkout and receipt (`90%` worker / `10%` fee).
- **Location & Re-planning:** GPS, neighborhood search, or manual landmark + auto Google Maps links in worker messages; minimum-disruption replanner for cancellations and overruns.

---

## Eval Benchmark

<p align="center">
  <img src="docs/evals-chart.svg" alt="34-Case Golden Eval Suite Comparison" width="100%" />
</p>

`v1-naive` (`43.0/100`, `1/14` safety recall) vs `v2-guardrailed` (**`99.7/100`**, **`14/14` safety recall**, `34/34` pass). A 34-case golden set checks **regression safety and guardrail invariants**, not universal NLU perfection — connect a live LLM for broader unseen phrasing.

---

## Security & Production Scale

- **Implemented locally:** Salted `scrypt` password hashing, `AES-256-GCM` bank/UPI encryption at rest, masked API responses (`••••1000`), `HttpOnly; SameSite=Strict` sessions, CSP/security headers, and `120 req/min` rate limiting.
- **Next for 100k+ users in production:** PostgreSQL (transactional locking), Redis (sessions, queues, distributed rate limits), AWS KMS/Vault, Razorpay Route / Cashfree (PCI-DSS payouts — current QR is **demo sandbox**), MSG91/Twilio OTPs, and OR-Tools routing with live traffic.

---

## Quick Start

Requires **Node.js ≥ 22.18** *(native TypeScript — zero `npm install` needed)*.

```bash
git clone https://github.com/siddusid73/homesops-ai.git
cd homesops-ai
npm start        # http://127.0.0.1:3000
npm run eval     # 34-case golden eval suite
npm test         # 15 unit, security & pricing tests
```

- **Customer Demo:** `demo@homeops.local` / `homeops-demo` *(or Create Account)*
- **Worker Demo:** `WRK-1001`–`WRK-1020` / `homeops-demo` *(or Apply as Worker → approve in Workers & Busy Hours)*
- **Live AI (optional):** Click **Built-in Local Mode** in the top bar to connect **Gemini** or an **OpenAI-compatible / Ollama** endpoint *(API keys stay in browser memory only)*.

---

<div align="center">

Built with **TypeScript**, **Node.js**, and **AI-assisted engineering** · MIT License

</div>
