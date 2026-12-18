/**
 * Pure Gemini AI helper utilities (model fallback list, history normalization, error formatting).
 */

export const DEFAULT_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
];

/**
 * Builds an ordered, deduplicated list of candidate Gemini model names.
 * Places configuredModel first when provided.
 */
export function getGeminiModelCandidates(configuredModel = '') {
  const trimmed = typeof configuredModel === 'string' ? configuredModel.trim() : '';
  const raw = trimmed ? [trimmed, ...DEFAULT_GEMINI_MODELS] : [...DEFAULT_GEMINI_MODELS];
  const seen = new Set();
  const candidates = [];

  for (const name of raw) {
    if (name && !seen.has(name)) {
      seen.add(name);
      candidates.push(name);
    }
  }

  return candidates;
}

/**
 * Normalizes chat history for Gemini `startChat`:
 * - Keeps only 'user' / 'model' entries with non-empty text
 * - Ensures history starts with 'user'
 * - Collapses consecutive identical roles
 * - Ensures history ends with 'model' so the upcoming `sendMessage` ('user') alternates cleanly
 */
export function normalizeGeminiHistory(history = []) {
  const raw = (Array.isArray(history) ? history : [])
    .filter((item) => item && (item.role === 'user' || item.role === 'model'))
    .map((item) => {
      const parts = Array.isArray(item.parts)
        ? item.parts.filter((p) => p && typeof p.text === 'string' && p.text.trim().length > 0)
        : typeof item.text === 'string' && item.text.trim().length > 0
          ? [{ text: item.text.trim() }]
          : [];
      return {
        role: item.role,
        parts,
      };
    })
    .filter((item) => item.parts.length > 0);

  while (raw.length > 0 && raw[0].role !== 'user') {
    raw.shift();
  }

  const normalized = [];
  for (const entry of raw) {
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === entry.role) {
      prev.parts = [...prev.parts, ...entry.parts];
    } else {
      normalized.push({ role: entry.role, parts: [...entry.parts] });
    }
  }

  while (normalized.length > 0 && normalized[normalized.length - 1].role !== 'model') {
    normalized.pop();
  }

  return normalized;
}

/**
 * Checks whether an error indicates an invalid/missing API key (should NOT retry other models).
 */
export function isInvalidKeyError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid') ||
    msg.includes('invalid api key') ||
    msg.includes('permission_denied') ||
    msg.includes('missing api key')
  );
}

/**
 * Determines whether a Gemini error warrants trying the next fallback model.
 */
export function isModelFallbackError(error) {
  if (!error || isInvalidKeyError(error)) return false;
  const msg = String(error?.message || error || '').toLowerCase();
  const status = Number(error?.status || error?.code || 0);

  if (status === 404 || status === 429 || status === 503) return true;

  return (
    msg.includes('404') ||
    msg.includes('not found') ||
    msg.includes('is not supported') ||
    msg.includes('deprecated') ||
    msg.includes('429') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('503') ||
    msg.includes('overloaded') ||
    msg.includes('unavailable')
  );
}

/**
 * Checks whether a 400 error is likely caused by function-calling / tool schema rejection.
 */
export function isToolUnsupportedError(error) {
  if (!error || isInvalidKeyError(error)) return false;
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('tool') ||
    msg.includes('function') ||
    msg.includes('schema') ||
    msg.includes('declaration')
  );
}

/**
 * Produces an actionable Portuguese error message distinguishing key, quota, model, and network issues.
 */
export function formatGeminiError(error, hasApiKey = true) {
  if (!hasApiKey) {
    return 'Chave VITE_GEMINI_API_KEY não configurada. Adicione sua chave do Google AI Studio no arquivo .env (ou nas variáveis do deploy) e reinicie o servidor.';
  }

  const msg = String(error?.message || error || '');
  const lower = msg.toLowerCase();

  if (isInvalidKeyError(error) || lower.includes('403') || lower.includes('forbidden')) {
    return 'Chave VITE_GEMINI_API_KEY inválida ou sem permissão. Verifique a chave no Google AI Studio e as restrições de domínio/API.';
  }

  if (lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return 'Limite de requisições ou cota da API Gemini atingido no momento. Aguarde alguns instantes e tente novamente.';
  }

  if (lower.includes('404') || lower.includes('not found')) {
    return 'Nenhum modelo Gemini configurado está disponível para essa chave. Verifique o acesso ao Gemini 2.5 Flash no Google AI Studio.';
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network')
  ) {
    return 'Falha de conexão com a API do Gemini. Verifique sua internet, bloqueadores de anúncio ou firewall.';
  }

  const shortDetail = msg.replace(/\s+/g, ' ').trim().slice(0, 140);
  return shortDetail
    ? `Erro ao conectar com o assistente (${shortDetail}).`
    : 'Erro ao conectar com o assistente. Tente novamente.';
}
