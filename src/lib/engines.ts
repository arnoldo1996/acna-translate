/**
 * Translation adapters for ACNA Translate.
 *
 * Pattern borrowed from LOCI: one small adapter per source behind a shared
 * interface, so the reading grid never knows which engine produced a cell.
 * Every adapter declares its source id, name, licence note and whether it
 * needs a key. Keys and endpoints live in localStorage on this device only.
 */
import { chunkLong, hashKey } from './segment';
import { langByIso } from './languages';

export type EngineId = 'mymemory' | 'libretranslate' | 'vambo' | 'openai' | 'ollama' | 'nllb' | 'opus' | 'azure';

export interface EngineSettings {
  email: string;
  libreUrl: string;
  libreKey: string;
  vamboKey: string;
  openaiUrl: string;
  openaiModel: string;
  openaiKey: string;
  ollamaUrl: string;
  ollamaModel: string;
  azureKey: string;
  azureRegion: string;
  chatModel: string;
}

export const DEFAULT_SETTINGS: EngineSettings = {
  email: '',
  libreUrl: 'https://libretranslate.com',
  libreKey: '',
  vamboKey: '',
  openaiUrl: 'https://api.openai.com/v1',
  openaiModel: 'gpt-4o-mini',
  openaiKey: '',
  ollamaUrl: 'http://localhost:11434',
  ollamaModel: 'translategemma:4b',
  azureKey: '',
  azureRegion: '',
  chatModel: 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC',
};

export const ENGINES: { id: EngineId; name: string; blurb: string; needsKey: boolean; licence: string }[] = [
  { id: 'mymemory', name: 'MyMemory (no key needed)', blurb: 'Works straight away in the browser. Translation memory plus machine translation, wide language cover. Anonymous limit is 5,000 characters a day. Add an email below to raise it to 50,000 a day.', needsKey: false, licence: 'MyMemory terms of service' },
  { id: 'vambo', name: 'Vambo AI cloud', blurb: 'Vambo AI translation API, built for African languages. Paste a Vambo Studio key below. The app sends the three letter codes Vambo documents.', needsKey: true, licence: 'Vambo AI API terms' },
  { id: 'libretranslate', name: 'LibreTranslate (self hosted or hosted)', blurb: 'Open source translation server. Point it at your own instance or a hosted one and add a key if your instance asks for one.', needsKey: false, licence: 'LibreTranslate AGPL', },
  { id: 'openai', name: 'Any OpenAI compatible cloud', blurb: 'Any cloud that speaks the OpenAI chat format: OpenAI, OpenRouter, Mistral, Groq and similar. Set the base URL, model and key.', needsKey: true, licence: 'Provider terms' },
  { id: 'ollama', name: 'Ollama on this computer', blurb: 'Local models through Ollama on this computer. Pull a translation model there first, then name it below. Start Ollama with OLLAMA_HOST=0.0.0.0 and allow this origin if the browser blocks it.', needsKey: false, licence: 'Model licence depends on the model' },
  { id: 'nllb', name: 'On device NLLB 200', blurb: 'Meta NLLB 200 distilled 600M running in this browser through Transformers.js. About 600 MB downloads once and then works offline. Best for privacy, slowest on a weak device. Non commercial licence, see the model card.', needsKey: false, licence: 'CC BY-NC 4.0 (Meta NLLB)' },
  { id: 'opus', name: 'On device Opus MT per pair', blurb: 'Small Helsinki-NLP MarianMT models, one per language pair, running in this browser. Each pair downloads once (roughly 100 to 450 MB) and then works offline. Only pairs published as browser models can be used, and the cell will tell you if yours is not one of them.', needsKey: false, licence: 'Apache 2.0 or CC BY 4.0 (Helsinki-NLP)' },
  { id: 'azure', name: 'Microsoft Azure Translator cloud', blurb: 'a hosted translator with wide language support. Paste a Translator key and optional region, then translate. Sent only to Microsoft.', needsKey: true, licence: 'Microsoft terms' },
];

const CACHE_KEY = 'acna-translate-cache-v1';
type Cache = Record<string, string>;
function readCache(): Cache {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Cache; } catch { return {}; }
}
function writeCache(c: Cache) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch { /* full: keep going without cache */ }
}
export function clearCache() { localStorage.removeItem(CACHE_KEY); }

export interface TranslateArgs {
  engine: EngineId;
  settings: EngineSettings;
  source: string;
  target: string;
  text: string;
  signal?: AbortSignal;
  onProgress?: (note: string) => void;
}

export async function translateSegment(args: TranslateArgs): Promise<string> {
  const { engine, settings, source, target, text, signal } = args;
  if (source === target) return text;
  const cache = readCache();
  const cacheKey = hashKey(`${engine}|${source}|${target}|${settings.openaiModel}|${settings.ollamaModel}|${text}`);
  if (cache[cacheKey]) return cache[cacheKey];

  let out = '';
  if (engine === 'mymemory') out = await viaMyMemory(text, source, target, settings, signal);
  else if (engine === 'libretranslate') out = await viaLibre(text, source, target, settings, signal);
  else if (engine === 'vambo') out = await viaVambo(text, source, target, settings, signal);
  else if (engine === 'openai') out = await viaChatLLM(text, source, target, settings, 'openai', signal);
  else if (engine === 'ollama') out = await viaChatLLM(text, source, target, settings, 'ollama', signal);
  else if (engine === 'nllb') out = await viaNllb(text, source, target, args.onProgress, signal);
  else if (engine === 'opus') out = await viaOpus(text, source, target, args.onProgress, signal);
  else if (engine === 'azure') out = await viaAzure(text, source, target, settings, signal);

  out = out.trim();
  if (out) { const c = readCache(); c[cacheKey] = out; writeCache(c); }
  return out;
}

async function assertOk(res: Response, label: string) {
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.text()).slice(0, 240); } catch { /* ignore */ }
    throw new Error(`${label} failed with status ${res.status}. ${detail}`);
  }
}

async function viaMyMemory(text: string, source: string, target: string, s: EngineSettings, signal?: AbortSignal): Promise<string> {
  const parts: string[] = [];
  for (const chunk of chunkLong(text, 420)) {
    const url = new URL('https://api.mymemory.translated.net/get');
    url.searchParams.set('q', chunk);
    url.searchParams.set('langpair', `${source}|${target}`);
    url.searchParams.set('mt', '1');
    if (s.email.trim()) url.searchParams.set('de', s.email.trim());
    const res = await fetch(url.toString(), { signal });
    await assertOk(res, 'MyMemory');
    const data = await res.json();
    if (data.quotaFinished) throw new Error('MyMemory daily limit reached. Add an email in engine settings or pick another engine.');
    const t = data?.responseData?.translatedText;
    if (!t || /^INVALID/i.test(t)) throw new Error(`MyMemory could not translate ${source} to ${target}. Try another engine for this pair.`);
    parts.push(t);
  }
  return parts.join(' ');
}

async function viaLibre(text: string, source: string, target: string, s: EngineSettings, signal?: AbortSignal): Promise<string> {
  const base = s.libreUrl.trim().replace(/\/$/, '');
  // LibreTranslate only accepts a source for some pairs; "auto" is safe when enabled.
  const res = await fetch(`${base}/translate`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', ...(s.libreKey.trim() ? { Authorization: `Bearer ${s.libreKey.trim()}` } : {}) },
    body: JSON.stringify({ q: text, source, target, format: 'text' }),
  });
  await assertOk(res, 'LibreTranslate');
  const data = await res.json();
  if (!data?.translatedText) throw new Error('LibreTranslate returned no translation. Check the target language is enabled on that instance.');
  return data.translatedText;
}

async function viaVambo(text: string, source: string, target: string, s: EngineSettings, signal?: AbortSignal): Promise<string> {
  if (!s.vamboKey.trim()) throw new Error('Add a Vambo AI API key in engine settings first. Get one in Vambo Studio.');
  const parts: string[] = [];
  for (const chunk of chunkLong(text, 900)) {
    const res = await fetch('https://api.vambo.ai/v1/translate', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.vamboKey.trim()}` },
      body: JSON.stringify({
        text: chunk,
        source: langByIso(source).vambo ?? source,
        target: langByIso(target).vambo ?? target,
      }),
    });
    await assertOk(res, 'Vambo AI');
    const data = await res.json();
    const t = data?.output ?? data?.translation ?? data?.translatedText ?? data?.text ?? data?.result;
    if (!t) throw new Error('Vambo AI returned no translation. Check both language codes are enabled on your Vambo account.');
    parts.push(t);
  }
  return parts.join(' ');
}

function chatPrompt(text: string, source: string, target: string): { system: string; user: string } {
  return {
    system: `You are a professional translator. Translate the user text from ${langByIso(source).name} (${source}) into ${langByIso(target).name} (${target}). Reply with the translation only. No notes, no quotes, no explanation. Preserve paragraph breaks.`,
    user: text,
  };
}

async function viaChatLLM(text: string, source: string, target: string, s: EngineSettings, kind: 'openai' | 'ollama', signal?: AbortSignal): Promise<string> {
  const { system, user } = chatPrompt(text, source, target);
  if (kind === 'ollama') {
    const base = s.ollamaUrl.trim().replace(/\/$/, '');
    const res = await fetch(`${base}/api/chat`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: s.ollamaModel.trim() || 'translategemma:4b', stream: false, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    await assertOk(res, 'Ollama');
    const data = await res.json();
    const t = data?.message?.content ?? data?.response;
    if (!t) throw new Error('Ollama returned nothing. Check the model name and that Ollama is running.');
    return t;
  }
  const base = s.openaiUrl.trim().replace(/\/$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', ...(s.openaiKey.trim() ? { Authorization: `Bearer ${s.openaiKey.trim()}` } : {}) },
    body: JSON.stringify({ model: s.openaiModel.trim() || 'gpt-4o-mini', temperature: 0.2, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
  });
  await assertOk(res, 'OpenAI compatible endpoint');
  const data = await res.json();
  const t = data?.choices?.[0]?.message?.content;
  if (!t) throw new Error('That endpoint returned no translation. Check the model name.');
  return t;
}

// On device NLLB through Transformers.js, loaded lazily so the main bundle stays small.
let nllbPipe: any = null;
let nllbLoading: Promise<any> | null = null;
async function viaNllb(text: string, source: string, target: string, onProgress?: (n: string) => void, signal?: AbortSignal): Promise<string> {
  const srcFlores = langByIso(source).flores;
  const tgtFlores = langByIso(target).flores;
  if (!srcFlores || !tgtFlores) throw new Error(`On device NLLB has no code for ${source} or ${target}. Pick another engine for this pair.`);
  if (signal?.aborted) throw new Error('Stopped');
  // @ts-ignore dynamic browser only dependency
  const transformers: any = await import('@xenova/transformers');
  if (!nllbPipe) {
    if (!nllbLoading) {
      onProgress?.('Downloading the on device model once. This can take a few minutes on a slow connection.');
      nllbLoading = transformers.pipeline('translation', 'Xenova/nllb-200-distilled-600M', {
        quantized: true,
        progress_callback: (p: any) => { if (p?.status === 'progress') onProgress?.(`Downloading on device model ${Math.round(p.progress ?? 0)}%`); },
      });
    }
    nllbPipe = await nllbLoading;
  }
  const parts: string[] = [];
  for (const chunk of chunkLong(text, 900)) {
    if (signal?.aborted) throw new Error('Stopped');
    const res: any = await nllbPipe(chunk, { src_lang: srcFlores, tgt_lang: tgtFlores, max_new_tokens: 512 });
    parts.push(Array.isArray(res) ? res[0]?.translation_text ?? '' : res?.translation_text ?? '');
  }
  return parts.join(' ');
}

async function viaAzure(text: string, source: string, target: string, s: EngineSettings, signal?: AbortSignal): Promise<string> {
  if (!s.azureKey.trim()) throw new Error('Add an Azure Translator key in engine settings first.');
  const host = s.azureRegion.trim()
    ? `${s.azureRegion.trim()}.api.cognitive.microsofttranslator.com`
    : 'api.cognitive.microsofttranslator.com';
  const url = `https://${host}/translate?api-version=3.0&from=${encodeURIComponent(source)}&to=${encodeURIComponent(target)}`;
  const parts: string[] = [];
  for (const chunk of chunkLong(text, 4000)) {
    const res = await fetch(url, {
      method: 'POST', signal,
      headers: {
        'Content-Type': 'application/json',
        'Ocp-Apim-Subscription-Key': s.azureKey.trim(),
        ...(s.azureRegion.trim() ? { 'Ocp-Apim-Subscription-Region': s.azureRegion.trim() } : {}),
      },
      body: JSON.stringify([{ Text: chunk }]),
    });
    await assertOk(res, 'Azure Translator');
    const data: any = await res.json();
    const t = data?.[0]?.translations?.[0]?.text;
    if (!t) throw new Error('Azure Translator returned no translation for this pair. Check the key, region and language support.');
    parts.push(t);
  }
  return parts.join(' ');
}

// Helsinki Opus-MT per pair models in the browser. Model ids follow the
// Xenova naming on Hugging Face; a pair with no published browser model
// fails with a clear message instead of guessing.
const opusCode = (iso: string) => {
  const p = iso.toLowerCase().split('-')[0];
  return p === 'ja' ? 'jap' : p;
};
const opusPipes = new Map<string, Promise<any>>();
async function viaOpus(text: string, source: string, target: string, onProgress?: (n: string) => void, signal?: AbortSignal): Promise<string> {
  const modelId = `Xenova/opus-mt-${opusCode(source)}-${opusCode(target)}`;
  if (signal?.aborted) throw new Error('Stopped');
  // @ts-ignore dynamic browser only dependency
  const transformers: any = await import('@xenova/transformers');
  if (!opusPipes.has(modelId)) {
    onProgress?.(`Downloading the ${modelId} model once for this pair.`);
    opusPipes.set(modelId, transformers.pipeline('translation', modelId, {
      quantized: true,
      progress_callback: (p: any) => { if (p?.status === 'progress') onProgress?.(`Downloading ${modelId} ${Math.round(p.progress ?? 0)}%`); },
    }));
  }
  let pipe: any;
  try { pipe = await opusPipes.get(modelId); }
  catch { opusPipes.delete(modelId); throw new Error(`No browser Opus MT model is published for this pair (${modelId}). Pick another engine for it.`); }
  const parts: string[] = [];
  for (const chunk of chunkLong(text, 900)) {
    if (signal?.aborted) throw new Error('Stopped');
    const res: any = await pipe(chunk, { max_new_tokens: 512 });
    parts.push(Array.isArray(res) ? res[0]?.translation_text ?? '' : res?.translation_text ?? '');
  }
  return parts.join(' ');
}

/**
 * Conversation partner for the Learning studio, using a chat model when the
 * chosen engine is one (Ollama locally, or any OpenAI compatible cloud).
 * Returns null for translation only engines, so the caller can fall back to
 * lines from the document itself. History is carried in the target language.
 */
export async function converse(args: {
  engine: EngineId;
  settings: EngineSettings;
  myLang: string;
  targetLang: string;
  history: { role: 'user' | 'assistant'; text: string }[];
  model?: string;
  onNote?: (note: string) => void;
}): Promise<string | null> {
  const { engine, settings, myLang, targetLang, history, model, onNote } = args;
  const system = `You are a friendly conversation partner helping someone who speaks ${langByIso(myLang).name} learn ${langByIso(targetLang).name}. Keep replies short, one or two simple natural sentences. Reply only in ${langByIso(targetLang).name}. No translations and no explanations.`;
  if (engine === 'ollama') {
    const base = settings.ollamaUrl.trim().replace(/\/$/, '');
    const res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: settings.ollamaModel.trim() || 'translategemma:4b', stream: false, messages: [{ role: 'system', content: system }, ...history] }),
    });
    await assertOk(res, 'Ollama conversation');
    const data = await res.json();
    return (data?.message?.content ?? data?.response ?? '').trim() || null;
  }
  if (engine === 'openai') {
    const base = settings.openaiUrl.trim().replace(/\/$/, '');
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(settings.openaiKey.trim() ? { Authorization: `Bearer ${settings.openaiKey.trim()}` } : {}) },
      body: JSON.stringify({ model: settings.openaiModel.trim() || 'gpt-4o-mini', temperature: 0.6, messages: [{ role: 'system', content: system }, ...history] }),
    });
    await assertOk(res, 'Conversation endpoint');
    const data = await res.json();
    return (data?.choices?.[0]?.message?.content ?? '').trim() || null;
  }

  // Every other engine choice gets a live partner that runs on this device
  // through WebLLM. The model downloads once and then talks offline.
  const modelId = model || 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC';
  // @ts-ignore webllm ships its own types but loads lazily here
  const webllm: any = await import('@mlc-ai/web-llm');
  if (!webllmEngine || webllmModel !== modelId) {
    if (webllmEngine) { try { await webllmEngine.unload(); } catch { /* already gone */ } webllmEngine = null; }
    onNote?.(`Downloading the conversation partner once (about a gigabyte with runtime). This happens once, then it works offline.`);
    webllmEngine = await webllm.CreateMLCEngine(modelId, {
      initProgressCallback: (p: any) => { if (p?.text) onNote?.(String(p.text)); },
    });
    webllmModel = modelId;
  }
  const messages = history.length
    ? [{ role: 'system', content: system }, ...history]
    : [{ role: 'system', content: system }, { role: 'user', content: `Greet me in ${langByIso(targetLang).name} and start a friendly short conversation. Ask me one simple question I can answer.` }];
  const reply = await webllmEngine.chat.completions.create({ messages, temperature: 0.7, max_tokens: 140 });
  const textOut = reply?.choices?.[0]?.message?.content;
  return typeof textOut === 'string' && textOut.trim() ? textOut.trim() : null;
}

let webllmEngine: any = null;
let webllmModel = '';
