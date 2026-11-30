// Server-side extraction with Gemini (Interactions API, plain fetch, no SDK).
import { SYSTEM, schema, toParsed } from './extract.js';

// Later models are only tried when the earlier one is busy, rate limited or too slow.
export const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
const BUSY = new Set([429, 500, 503]);
const URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';

async function withBackups(attempt) {
  for (const [index, model] of GEMINI_MODELS.entries()) {
    try {
      return await attempt(model);
    } catch (error) {
      const retry = BUSY.has(error.status) || error.name === 'TimeoutError';
      if (!retry || index === GEMINI_MODELS.length - 1) throw error;
      console.warn(`${model} busy (${error.status ?? 'timeout'}), trying ${GEMINI_MODELS[index + 1]}`);
    }
  }
}

/** One structured reply, validated by the caller. */
export function geminiJson(apiKey, { system, input, schema: shape }, fetcher = fetch) {
  return withBackups(async (model) => {
    const response = await fetcher(URL, {
      method: 'POST',
      // The key goes in a header so it never shows up in a URL or access log.
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey, 'Api-Revision': '2026-05-20' },
      body: JSON.stringify({
        model,
        store: false,
        system_instruction: system,
        input,
        generation_config: { thinking_level: 'low' },
        response_format: { type: 'text', mime_type: 'application/json', schema: shape },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(`Gemini ${response.status}: ${body.error?.message ?? 'request failed'}`);
      throw Object.assign(error, { status: response.status });
    }
    if (body.status !== 'completed') throw new Error(`Gemini stopped: ${body.status}`);
    const text = (body.steps ?? [])
      .filter((step) => step.type === 'model_output')
      .flatMap((step) => step.content ?? [])
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('');
    return JSON.parse(text);
  });
}

export async function extractGemini(apiKey, transcript, items, fetcher = fetch) {
  const products = items.map((i) => `${i.id}: ${i.name}`).join('\n');
  const data = await geminiJson(apiKey, {
    system: SYSTEM,
    input: `Purchase order lines:\n${products}\n\nTranscript:\n<transcript>\n${transcript}\n</transcript>`,
    schema: schema(items),
  }, fetcher);
  return toParsed(data, items);
}

export const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

/** Speech to text. `vocabulary` biases recognition towards product names. */
export async function transcribeGemini(apiKey, wavBase64, vocabulary, fetcher = fetch) {
  const response = await fetcher(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey, 'Api-Revision': '2026-05-20' },
    body: JSON.stringify({
      model: TRANSCRIBE_MODEL,
      store: false,
      input: [{ type: 'audio', data: wavBase64, mime_type: 'audio/wav' }],
      // No language_codes: auto-detection handles Hindi and English mixed in one sentence.
      // Verbatim, so the model does not tidy away anything about quantities.
      generation_config: { transcription_config: { custom_vocabulary: vocabulary, mode: 'verbatim' } },
    }),
    signal: AbortSignal.timeout(45_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(`Gemini ${response.status}: ${body.error?.message ?? 'request failed'}`);
    throw Object.assign(error, { status: response.status });
  }
  if (body.status !== 'completed') throw new Error(`Gemini stopped: ${body.status}`);
  return (body.steps ?? [])
    .filter((step) => step.type === 'model_output')
    .flatMap((step) => step.content ?? [])
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join(' ')
    .trim();
}
