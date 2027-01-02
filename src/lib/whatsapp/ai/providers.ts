/**
 * The AI services behind the Smart Bot, in the order they are tried. When none can answer, the menu bot does.
 * A service without a key is skipped. Both accept the same kind of request. No secrets here: the browser loads this too.
 */
export type Provider = 'gemini' | 'groq'

interface ProviderInfo {
  name: string
  baseUrl: string
  /** Where the key is stored in crm_settings, and the server setting used when none is saved. */
  setting: string
  env: string
  keyFormat: RegExp
  keyHint: string
  placeholder: string
  keyPage: string
}

export const PROVIDERS: Record<Provider, ProviderInfo> = {
  gemini: {
    name: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', setting: 'gemini_api_key', env: 'GEMINI_API_KEY',
    keyFormat: /^(?:AQ\.|AIza)[\w.-]{20,400}$/, keyHint: 'It starts with AQ. or AIza and has no spaces.', placeholder: 'AQ....',
    keyPage: 'https://aistudio.google.com/api-keys',
  },
  groq: {
    name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', setting: 'groq_api_key', env: 'GROQ_API_KEY',
    keyFormat: /^gsk_[A-Za-z0-9]{20,200}$/, keyHint: 'It starts with gsk_ and has no spaces.', placeholder: 'gsk_...',
    keyPage: 'https://console.groq.com/keys',
  },
}

/**
 * Tried in order, best first. Each model has its own daily limit, so the next one takes over when one runs out. More keys of the
 * same service would not help: keys of one account share its limits, and Groq's usage policy forbids using several
 * accounts to get around them.
 * Gemini 3.1 is last: in our Telugu and Hindi test (2027-01-02) it was the weakest.
 */
export const BOT_MODELS: { provider: Provider; id: string }[] = [
  { provider: 'gemini', id: 'gemini-3.5-flash-lite' },
  { provider: 'groq', id: 'openai/gpt-oss-120b' },
  { provider: 'groq', id: 'qwen/qwen3.8-27b' },
  { provider: 'groq', id: 'openai/gpt-oss-20b' },
  { provider: 'gemini', id: 'gemini-3.1-flash-lite' },
]

export type BotKeys = Partial<Record<Provider, string>>

/** One chat request, with the settings each service needs. */
export function chatRequest({ provider, id }: typeof BOT_MODELS[number], key: string, messages: object[], responseFormat: object, timeoutMs: number): [string, RequestInit] {
  return [`${PROVIDERS[provider].baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model: id, messages, response_format: responseFormat,
      // Gemini counts its thinking in the same allowance, and Google advises leaving its temperature alone.
      ...(provider === 'gemini' ? { max_completion_tokens: 2_000, reasoning_effort: 'low' } : { max_completion_tokens: 900, temperature: 0.3 }),
      ...(id.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low', include_reasoning: false } : {}),
    }),
  }]
}

/** Google answers a wrong key with 400 instead of 401. */
export const isKeyRefused = (status: number, body: unknown) =>
  status === 401 || status === 403 || (status === 400 && /valid api key|invalid auth key|api_key_invalid|api key (?:not valid|expired)/i.test(JSON.stringify(body) ?? ''))

/** Out of requests until the daily reset, rather than only for this minute. */
export const isDayUsedUp = (status: number, body: unknown) =>
  status === 429 && /per_?day|quota_exceeded/i.test(JSON.stringify(body) ?? '')
