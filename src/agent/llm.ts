import type { LLMConfig } from '../types.ts';

export interface LLMCallResult {
  text: string;
  providerLabel: string;
}

export function resolveEnvLLMConfig(): LLMConfig {
  const providerRaw = (process.env.LLM_PROVIDER ?? 'local').toLowerCase();
  if (providerRaw === 'gemini' && process.env.GEMINI_API_KEY) {
    return {
      provider: 'gemini',
      apiKey: process.env.GEMINI_API_KEY,
      model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    };
  }
  if (providerRaw === 'openai' && process.env.OPENAI_API_KEY) {
    return {
      provider: 'openai',
      apiKey: process.env.OPENAI_API_KEY,
      baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    };
  }
  return { provider: 'local' };
}

export function isLiveLLMConfigured(cfg?: LLMConfig): boolean {
  if (!cfg || cfg.provider === 'local') return false;
  if (cfg.provider === 'gemini') return Boolean(cfg.apiKey && cfg.apiKey.trim().length > 0);
  if (cfg.provider === 'openai') {
    // Allow blank API key for local Ollama endpoints
    const isLocalOllama = Boolean(cfg.baseUrl && /localhost|127\.0\.0\.1/.test(cfg.baseUrl));
    return isLocalOllama || Boolean(cfg.apiKey && cfg.apiKey.trim().length > 0);
  }
  return false;
}

export async function generateJSONWithLLM(
  systemPrompt: string,
  userPrompt: string,
  cfg: LLMConfig,
  timeoutMs = 15000,
): Promise<LLMCallResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (cfg.provider === 'gemini') {
      const model = cfg.model || 'gemini-3.5-flash-lite';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey ?? '')}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Gemini API ${res.status}: ${body.slice(0, 180)}`);
      }
      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      if (!text) throw new Error('Gemini API returned empty response.');
      return { text, providerLabel: `Gemini (${model})` };
    }

    if (cfg.provider === 'openai') {
      const base = (cfg.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
      const model = cfg.model || 'gpt-4o-mini';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`OpenAI-compatible API ${res.status}: ${body.slice(0, 180)}`);
      }
      const data = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const text = data.choices?.[0]?.message?.content ?? '';
      if (!text) throw new Error('OpenAI-compatible API returned empty response.');
      return { text, providerLabel: `OpenAI-compat (${model})` };
    }

    throw new Error('No live LLM provider configured.');
  } finally {
    clearTimeout(timer);
  }
}

export function extractJSONBlock(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) return JSON.parse(fenced[1].trim());
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error('Failed to parse JSON from LLM output.');
  }
}
