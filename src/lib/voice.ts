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

/**
 * Neural voices for a language, ranked for how clean they tend to sound.
 * A high label alone is a poor guide: large multi speaker audiobook and
 * crowdsourced sets rank high on paper and sound rough in practice, so
 * single speaker studio voices come first and those sets sink to the
 * bottom of the list while staying available to pick by hand.
 */
function voiceScore(v: PiperVoice): number {
  let score = qualityRank(v.quality) * 100;
  if (v.speakers === 1) score += 15;
  if (v.speakers > 20) score -= 60;
  if (/libritts|vctk|l2arctic|arctic|multi/i.test(v.id)) score -= 80;
  return score;
}

export function piperFor(catalog: PiperVoice[], iso: string): PiperVoice[] {
  const primary = iso.toLowerCase().split('-')[0];
  return catalog
    .filter((v) => v.family === primary)
    .sort((a, b) => voiceScore(b) - voiceScore(a) || a.speakers - b.speakers || a.id.localeCompare(b.id));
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
        // One provider serves both routes: published voices from the official
        // collection, and voices the user trained and imported on this device
        // (voice ids starting with local: resolve from IndexedDB).
        const provider = {
          fetch: async (voiceId: string) => {
            if (voiceId.startsWith('local:')) {
              const rec = await idbGet('voices', voiceId.slice(6));
              if (!rec) throw new Error('That imported voice is no longer on this device. Import it again in Voice studio.');
              return [JSON.parse(rec.configText), await rec.onnx.arrayBuffer()];
            }
            const parts = voiceId.split('-');
            const base = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/';
            const path = `${parts[0].split('_')[0]}/${parts.join('/')}/${parts.join('-')}`;
            const [cfgRes, bufRes] = await Promise.all([fetch(`${base}${path}.onnx.json`), fetch(`${base}${path}.onnx`)]);
            if (!cfgRes.ok || !bufRes.ok) throw new Error(`Voice ${voiceId} could not be downloaded (${cfgRes.ok ? bufRes.status : cfgRes.status}).`);
            return [await cfgRes.json(), await bufRes.arrayBuffer()];
          },
          list: async () => fetchPiperCatalog(),
          destroy() { /* nothing to release */ },
        };
        return new mod.PiperWebEngine({ voiceProvider: provider });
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

// ---------- on device storage for Voice studio ----------
// Recordings and imported trained voices live in IndexedDB on this device.
// Nothing is uploaded anywhere by this app.

export interface ImportedVoice {
  id: string;
  name: string;
  lang: string;
  onnx: Blob;
  configText: string;
  speakers: number;
  createdAt: string;
}

export interface VoiceTake {
  id: string;
  promptText: string;
  wav: Blob;
  duration: number;
  createdAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('acna-voice-studio-v1', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('voices')) db.createObjectStore('voices', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('takes')) db.createObjectStore('takes', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Storage unavailable in this browser.'));
  });
}

export async function idbPut(store: string, value: any): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not save on this device.'));
  });
}

export async function idbGet(store: string, id: string): Promise<any> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not read on this device.'));
  });
}

export async function idbAll(store: string): Promise<any[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result ?? []);
    req.onerror = () => reject(req.error ?? new Error('Could not read on this device.'));
  });
}

export async function idbDelete(store: string, id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not delete on this device.'));
  });
}

/**
 * Convert a microphone recording (webm, mp4 or wav) to a mono 22050 Hz PCM16
 * WAV blob, the format the Piper trainer expects. Falls back to encoding at
 * the recorded rate if resampling is unavailable.
 */
export async function recordingToWav22050(bytes: ArrayBuffer): Promise<Blob> {
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  const probe = new Ctx();
  let decoded: AudioBuffer;
  try { decoded = await probe.decodeAudioData(bytes.slice(0)); }
  finally { void probe.close().catch(() => undefined); }
  try {
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * 22050)), 22050);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    const gain = offline.createGain();
    gain.gain.value = 1;
    source.connect(gain).connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return encodePcm16Wav(rendered);
  } catch {
    return encodePcm16Wav(decoded);
  }
}

export function encodePcm16Wav(buffer: AudioBuffer): Blob {
  const channels = Math.min(1, buffer.numberOfChannels);
  const rate = buffer.sampleRate;
  const frames = buffer.length;
  const out = new ArrayBuffer(44 + frames * 2);
  const view = new DataView(out);
  const writeStr = (off: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF'); view.setUint32(4, 36 + frames * 2, true); writeStr(8, 'WAVE');
  writeStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, channels, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * 2, true); view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true);
  writeStr(36, 'data'); view.setUint32(40, frames * 2, true);
  const ch0 = buffer.getChannelData(0);
  let pos = 44;
  for (let i = 0; i < frames; i++) {
    const s = Math.max(-1, Math.min(1, ch0[i]));
    view.setInt16(pos, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    pos += 2;
  }
  return new Blob([out], { type: 'audio/wav' });
}

export function rmsLevel(buffer: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
  return Math.sqrt(sum / Math.max(1, buffer.length));
}
