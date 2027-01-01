/**
 * Voice adapters for ACNA Translate.
 * Two routes behind one small interface:
 * 1. Piper neural voices running on device through piper-tts-web.
 *    Models download once from the official rhasspy/piper-voices collection
 *    on Hugging Face and are then cached by the browser.
 * 2. Device voices through the Web Speech API, as a fallback everywhere.
 * Piper coverage is uneven today: Afrikaans, isiXhosa, Sesotho, Setswana,
 * English, Swahili, French, Spanish, German and Portuguese have neural
 * voices here. isiZulu does not have a Piper voice yet, so it falls back.
 */
import { hashKey } from './segment';

export interface PiperVoice { id: string; label: string; speakers: number; quality: string; family: string }

let catalogCache: PiperVoice[] | null = null;

/**
 * Fetch the live Piper voice catalogue instead of shipping a fixed list.
 * The catalogue is the official rhasspy/piper-voices voices.json.
 */
export async function fetchPiperCatalog(): Promise<PiperVoice[]> {
  if (catalogCache) return catalogCache;
  const res = await fetch('https://huggingface.co/rhasspy/piper-voices/resolve/main/voices.json');
  if (!res.ok) throw new Error('Could not load the Piper voice catalogue. Check your connection, or use device voices.');
  const data: Record<string, any> = await res.json();
  catalogCache = Object.values(data).map((v: any) => ({
    id: v.key,
    label: `${v.name} (${v.language?.code ?? ''})`,
    speakers: v.num_speakers ?? 1,
    quality: v.quality ?? 'medium',
    family: v.language?.family ?? '',
  }));
  return catalogCache;
}

const qualityRank = (q: string) => (q === 'high' ? 3 : q === 'medium' ? 2 : q === 'low' ? 1 : 0);

/** Neural voices for a language, best quality first. Empty when none exist yet. */
export function piperFor(catalog: PiperVoice[], iso: string): PiperVoice[] {
  const primary = iso.toLowerCase().split('-')[0];
  return catalog
    .filter((v) => v.family === primary)
    .sort((a, b) => qualityRank(b.quality) - qualityRank(a.quality) || b.speakers - a.speakers || a.id.localeCompare(b.id));
}

export function loadSystemVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) { resolve([]); return; }
    const first = window.speechSynthesis.getVoices();
    if (first.length) { resolve(first); return; }
    const timer = setTimeout(() => resolve(window.speechSynthesis.getVoices()), 1200);
    window.speechSynthesis.addEventListener('voiceschanged', function onChange() {
      window.speechSynthesis.removeEventListener('voiceschanged', onChange);
      clearTimeout(timer);
      resolve(window.speechSynthesis.getVoices());
    });
  });
}

export function systemVoicesFor(iso: string, voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const primary = iso.toLowerCase().split('-')[0];
  const exact = voices.filter((v) => v.lang.toLowerCase().replace('_', '-') === iso.toLowerCase());
  const byPrimary = voices.filter((v) => v.lang.toLowerCase().replace('_', '-').split('-')[0] === primary);
  const rest = voices.filter((v) => !exact.includes(v) && !byPrimary.includes(v));
  return [...exact, ...byPrimary, ...rest];
}

export function pickSystemVoice(iso: string, voices: SpeechSynthesisVoice[], preferredUri?: string): SpeechSynthesisVoice | undefined {
  if (preferredUri) { const hit = voices.find((v) => v.voiceURI === preferredUri); if (hit) return hit; }
  return systemVoicesFor(iso, voices).find((v) => v.lang.toLowerCase().replace('_', '-').split('-')[0] === iso.toLowerCase().split('-')[0]);
}

export function speakSystem(text: string, opts: { iso: string; voice?: SpeechSynthesisVoice; rate: number; pitch: number }): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!('speechSynthesis' in window)) { reject(new Error('This browser has no device voices. Try the neural voice route.')); return; }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = opts.voice?.lang ?? opts.iso;
    if (opts.voice) u.voice = opts.voice;
    u.rate = opts.rate;
    u.pitch = opts.pitch;
    u.onend = () => resolve();
    u.onerror = (e) => (e.error === 'canceled' || e.error === 'interrupted' ? resolve() : reject(new Error(`Device voice stopped (${e.error}).`)));
    window.speechSynthesis.speak(u);
  });
}

export function cancelSystem() { try { window.speechSynthesis.cancel(); } catch { /* nothing playing */ } }
export function pauseSystem() { try { window.speechSynthesis.pause(); } catch { /* not playing */ } }
export function resumeSystem() { try { window.speechSynthesis.resume(); } catch { /* not paused */ } }

// Piper on device. Loaded lazily so the main bundle stays small and the
// wasm runtime and voice models only download when someone presses play.
let piperEngine: any = null;
let piperLoading: Promise<any> | null = null;
const wavCache = new Map<string, Blob>();

export async function piperWav(text: string, voiceId: string, speaker = 0, onNote?: (n: string) => void): Promise<Blob> {
  const key = hashKey(`${voiceId}|${speaker}|${text}`);
  const hit = wavCache.get(key);
  if (hit) return hit;
  if (!piperEngine) {
    if (!piperLoading) {
      onNote?.('Loading the neural voice engine. First play downloads the voice once, then it stays on this device.');
      piperLoading = (async () => {
        // @ts-ignore piper-tts-web ships no types we rely on
        const mod: any = await import('piper-tts-web');
        return new mod.PiperWebEngine();
      })();
    }
    piperEngine = await piperLoading;
  }
  onNote?.(`Synthesizing with ${voiceId}. The first play downloads this voice once.`);
  const res: any = await piperEngine.generate(text, voiceId, speaker);
  const blob: Blob = res?.file ?? res;
  if (!(blob instanceof Blob)) throw new Error('The neural voice returned no audio. Try a device voice for this language.');
  wavCache.set(key, blob);
  return blob;
}

export function playBlob(blob: Blob, rate: number): { audio: HTMLAudioElement; done: Promise<void> } {
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.playbackRate = rate;
  const done = new Promise<void>((resolve, reject) => {
    audio.addEventListener('ended', () => { URL.revokeObjectURL(url); resolve(); }, { once: true });
    audio.addEventListener('error', () => { URL.revokeObjectURL(url); reject(new Error('Audio playback failed in this browser.')); }, { once: true });
  });
  void audio.play().catch(() => { /* surfaced through the error event or the caller */ });
  return { audio, done };
}
