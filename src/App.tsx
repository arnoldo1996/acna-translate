import { useEffect, useMemo, useRef, useState } from 'react';
import Logo from './components/Logo';
import LearningStudio from './components/LearningStudio';
import { LANG_LIST, langByIso, presetByGroup } from './lib/languages';
import { DEFAULT_SETTINGS, ENGINES, clearCache, converse, translateSegment, type EngineId, type EngineSettings } from './lib/engines';
import { detectLanguage, splitSegments } from './lib/segment';
import { download, stripTimedText, toCsv, toMd, toTxt } from './lib/export';
import { cancelSystem, fetchPiperCatalog, idbAll, idbDelete, idbPut, pauseSystem, pickSystemVoice, piperFor, piperWav, playBlob, recordingToWav22050, resumeSystem, rmsLevel, speakSystem, systemVoicesFor, loadSystemVoices, type ImportedVoice, type PiperVoice, type VoiceTake } from './lib/voice';

const STORE_KEY = 'acna-translate-ui-v1';
const DOCS_KEY = 'acna-translate-docs-v1';
const SAMPLE = `Welcome to your neighbourhood. This noticeboard is open to everyone who lives here.

Please post your business, offer a skill, or ask for a hand when you need one. Talk directly to the person who can help. There is no sign up fee and no middleman.

If you see something that does not belong here, please report it so the community can keep this place safe for all of us. Thank you for looking after one another.`;

interface SavedDoc { id: number; title: string; text: string; sourceLang: string; targets: string[]; engine: EngineId; at: string }
interface UiState {
  sourceText: string; docTitle: string; sourceLang: string; targets: string[]; engine: EngineId;
  settings: EngineSettings; theme: string; colsMode: string; fontSize: number; includeSource: boolean;
  voiceMode: 'piper' | 'system'; rate: number; pitch: number;
  systemVoiceByLang: Record<string, string>; piperByLang: Record<string, { id: string; speaker: number }>;
  tab: string;
}
type TabId = 'translate' | 'learning' | 'voice' | 'settings';
interface PlayItem { lang: string; text: string; seg: number; label: string }

function loadUi(): UiState {
  const fallback: UiState = {
    sourceText: '', docTitle: '', sourceLang: LANG_LIST[0].iso, targets: [], engine: 'mymemory',
    settings: DEFAULT_SETTINGS, theme: 'control', colsMode: 'fill', fontSize: 16, includeSource: true,
    voiceMode: 'piper', rate: 1, pitch: 1, systemVoiceByLang: {}, piperByLang: {}, tab: 'translate',
  };
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw) as Partial<UiState>;
    const tab = p.tab === 'voice' || p.tab === 'settings' || p.tab === 'learning' || p.tab === 'translate' ? p.tab : 'translate';
    return { ...fallback, ...p, tab, settings: { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) }, systemVoiceByLang: p.systemVoiceByLang ?? {}, piperByLang: p.piperByLang ?? {} };
  } catch { return fallback; }
}
function loadDocs(): SavedDoc[] {
  try { return JSON.parse(localStorage.getItem(DOCS_KEY) ?? '[]') as SavedDoc[]; } catch { return []; }
}

export default function App() {
  const initial = useMemo(loadUi, []);
  const [theme, setTheme] = useState(initial.theme);
  const [sourceText, setSourceText] = useState(initial.sourceText);
  const [docTitle, setDocTitle] = useState(initial.docTitle);
  const [sourceLang, setSourceLang] = useState(initial.sourceLang);
  const [targets, setTargets] = useState<string[]>(initial.targets);
  const [engine, setEngine] = useState<EngineId>(initial.engine);
  const [settings, setSettings] = useState<EngineSettings>(initial.settings);
  const [colsMode, setColsMode] = useState(initial.colsMode);
  const [fontSize, setFontSize] = useState(initial.fontSize);
  const [includeSource, setIncludeSource] = useState(initial.includeSource);
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<TabId>(initial.tab as TabId);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, note: '' });
  const [status, setStatus] = useState('');
  const [results, setResults] = useState<Record<string, Record<number, string>>>({});
  const [errors, setErrors] = useState<Record<string, Record<number, string>>>({});
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [docs, setDocs] = useState<SavedDoc[]>(loadDocs);
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Voice state and playback
  const [voiceMode, setVoiceMode] = useState<'piper' | 'system'>(initial.voiceMode);
  const [rate, setRate] = useState(initial.rate);
  const [pitch, setPitch] = useState(initial.pitch);
  const [systemVoices, setSystemVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [systemVoiceByLang, setSystemVoiceByLang] = useState<Record<string, string>>(initial.systemVoiceByLang);
  const [piperCatalog, setPiperCatalog] = useState<PiperVoice[] | null>(null);
  const [piperByLang, setPiperByLang] = useState<Record<string, { id: string; speaker: number }>>(initial.piperByLang);
  const [voiceNote, setVoiceNote] = useState('');
  const [nowPlaying, setNowPlaying] = useState<PlayItem | null>(null);
  const [paused, setPaused] = useState(false);
  const [repeatOn, setRepeatOn] = useState(false);
  const [slowOn, setSlowOn] = useState(false);
  const [focusLang, setFocusLang] = useState<string | null>(null);
  // Voice studio: record prompts, export a Piper training dataset, import a trained voice back.
  const [takes, setTakes] = useState<VoiceTake[]>([]);
  const [importedVoices, setImportedVoices] = useState<ImportedVoice[]>([]);
  const [customPrompts, setCustomPrompts] = useState<string[]>([]);
  const [newPrompt, setNewPrompt] = useState('');
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [recElapsed, setRecElapsed] = useState(0);
  const [recLevel, setRecLevel] = useState(0);
  const [studioVoiceName, setStudioVoiceName] = useState('');
  const [studioLang, setStudioLang] = useState(initial.sourceLang);
  const [studioEspeak, setStudioEspeak] = useState('');
  const [importOnnx, setImportOnnx] = useState<File | null>(null);
  const [importJson, setImportJson] = useState<File | null>(null);
  const recRef = useRef<{ recorder: MediaRecorder; stream: MediaStream; ctx: AudioContext; timer: number; promptId: string; promptText: string; startedAt: number } | null>(null);
  const playToken = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pausedRef = useRef(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const ui: UiState = { sourceText, docTitle, sourceLang, targets, engine, settings, theme, colsMode, fontSize, includeSource, voiceMode, rate, pitch, systemVoiceByLang, piperByLang, tab: activeTab };
    try { localStorage.setItem(STORE_KEY, JSON.stringify(ui)); } catch { /* keep working */ }
  }, [theme, sourceText, docTitle, sourceLang, targets, engine, settings, colsMode, fontSize, includeSource, voiceMode, rate, pitch, systemVoiceByLang, piperByLang, activeTab]);

  useEffect(() => { void loadSystemVoices().then(setSystemVoices); }, []);
  useEffect(() => {
    void idbAll('takes').then((rows) => setTakes(rows as VoiceTake[])).catch(() => undefined);
    void idbAll('voices').then((rows) => setImportedVoices(rows as ImportedVoice[])).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (piperCatalog) return;
    fetchPiperCatalog().then(setPiperCatalog).catch((e: any) => setVoiceNote(e?.message ?? 'Voice catalogue unavailable.'));
  }, [piperCatalog]);

  const segments = useMemo(() => splitSegments(sourceText), [sourceText]);
  const visibleTargets = targets.filter((t) => t !== sourceLang);
  const colCountAll = visibleTargets.length + (includeSource ? 1 : 0);
  const wordCount = sourceText.trim() ? sourceText.trim().split(/\s+/).length : 0;
  const speakMinutes = Math.max(1, Math.round(wordCount / 150));

  const [fillCols, setFillCols] = useState(3);
  useEffect(() => {
    const compute = () => setFillCols(Math.max(1, Math.floor((window.innerWidth - 48) / 280)));
    compute();
    window.addEventListener('resize', compute);
    return () => window.removeEventListener('resize', compute);
  }, []);
  const colsCount = Math.max(1, colsMode === 'fill' ? Math.min(colCountAll || 1, fillCols) : Math.min(colCountAll || 1, Number(colsMode) || 2));
  const allCols: string[] = [...(includeSource ? [sourceLang] : []), ...visibleTargets];
  const blocks: string[][] = [];
  for (let i = 0; i < allCols.length; i += colsCount) blocks.push(allCols.slice(i, i + colsCount));

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return LANG_LIST.filter((l) => !targets.includes(l.iso)).slice(0, 12);
    return LANG_LIST.filter((l) => !targets.includes(l.iso) && (`${l.name} ${l.native} ${l.iso}`.toLowerCase().includes(q))).slice(0, 12);
  }, [query, targets]);

  function addLang(iso: string) { if (!targets.includes(iso)) setTargets((t) => [...t, iso]); setQuery(''); }
  function removeLang(iso: string) { setTargets((t) => t.filter((x) => x !== iso)); if (focusLang === iso) setFocusLang(null); }
  function addRandomLang() {
    const pool = LANG_LIST.filter((l) => !targets.includes(l.iso) && l.iso !== sourceLang);
    if (!pool.length) { setStatus('Every language in the catalogue is already on the page.'); return; }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    addLang(pick.iso);
    setStatus(`${pick.native} joined the page.`);
  }
  function setEng(key: keyof EngineSettings, value: string) { setSettings((s) => ({ ...s, [key]: value })); }

  async function onFile(file: File) {
    const text = await file.text();
    setSourceText(stripTimedText(text, file.name));
    setDocTitle(file.name.replace(/\.[^.]+$/, ''));
    setStatus(`Imported ${file.name}. Choose languages, then press Translate.`);
    setResults({}); setErrors({});
  }

  function saveDoc() {
    if (!sourceText.trim()) { setStatus('Nothing to save yet. Add text first.'); return; }
    const doc: SavedDoc = { id: Date.now(), title: docTitle.trim() || 'Untitled document', text: sourceText, sourceLang, targets: visibleTargets, engine, at: new Date().toISOString().slice(0, 10) };
    const next = [doc, ...docs].slice(0, 12);
    setDocs(next);
    try { localStorage.setItem(DOCS_KEY, JSON.stringify(next)); } catch { /* storage full */ }
    setStatus(`Saved on this device as ${doc.title}.`);
  }
  function openDoc(d: SavedDoc) {
    stopPlayback();
    setSourceText(d.text); setDocTitle(d.title); setSourceLang(d.sourceLang); setTargets(d.targets); setEngine(d.engine);
    setResults({}); setErrors({}); setStatus(`Opened ${d.title}. Press Translate to fill the page again.`);
  }
  function deleteDoc(id: number) {
    const next = docs.filter((d) => d.id !== id);
    setDocs(next);
    try { localStorage.setItem(DOCS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  }

  // ---------- playback ----------
  function setPausedBoth(v: boolean) { pausedRef.current = v; setPaused(v); }
  function stopPlayback() {
    playToken.current += 1;
    cancelSystem();
    try { audioRef.current?.pause(); } catch { /* ignore */ }
    audioRef.current = null;
    setNowPlaying(null);
    setPausedBoth(false);
  }
  function pausePlayback() { setPausedBoth(true); pauseSystem(); try { audioRef.current?.pause(); } catch { /* ignore */ } }
  function resumePlayback() { setPausedBoth(false); resumeSystem(); try { void audioRef.current?.play(); } catch { /* ignore */ } }

  function chosenPiper(iso: string) {
    const opts = piperCatalog ? piperFor(piperCatalog, iso) : [];
    const saved = piperByLang[iso];
    if (saved?.id.startsWith('local:')) {
      const rec = importedVoices.find((v) => `local:${v.id}` === saved.id && v.lang === iso);
      if (rec) return { voice: { id: saved.id, label: `Your voice - ${rec.name}`, speakers: rec.speakers, quality: 'custom', family: iso } as PiperVoice, speaker: saved.speaker, opts };
    }
    const hit = saved ? opts.find((v) => v.id === saved.id) : undefined;
    return { voice: hit ?? opts[0], speaker: hit ? saved!.speaker : 0, opts };
  }

  async function playItems(items: PlayItem[]) {
    const clean = items.filter((i) => i.text.trim());
    if (!clean.length) { setStatus('Nothing to play there yet.'); return; }
    stopPlayback();
    const token = ++playToken.current;
    setVoiceNote('');
    const effectiveRate = rate * (slowOn ? 0.6 : 1);
    do {
      for (const item of clean) {
        if (playToken.current !== token) return;
        setNowPlaying(item);
        try {
          const { voice, speaker } = chosenPiper(item.lang);
          if (voiceMode === 'piper' && voice) {
            const blob = await piperWav(item.text, voice.id, speaker, setVoiceNote);
            if (playToken.current !== token) return;
            const { audio, done } = playBlob(blob, effectiveRate);
            audioRef.current = audio;
            if (pausedRef.current) audio.pause();
            await done;
            audioRef.current = null;
          } else {
            const sysVoice = pickSystemVoice(item.lang, systemVoices, systemVoiceByLang[item.lang]);
            await speakSystem(item.text, { iso: item.lang, voice: sysVoice, rate: effectiveRate, pitch });
          }
        } catch (e: any) {
          if (playToken.current !== token) return;
          setStatus(e?.message ?? 'Playback failed for that voice.');
          setNowPlaying(null);
          return;
        }
      }
    } while (repeatOn && playToken.current === token);
    if (playToken.current === token) { setNowPlaying(null); setPausedBoth(false); }
  }

  function colItems(code: string): PlayItem[] {
    return segments.map((seg, i) => ({
      lang: code, seg: i, label: `${langByIso(code).name} segment ${i + 1}`,
      text: code === sourceLang && includeSource ? seg : results[code]?.[i] ?? '',
    }));
  }
  function pageItems(): PlayItem[] {
    const items: PlayItem[] = [];
    segments.forEach((seg, i) => {
      if (includeSource) items.push({ lang: sourceLang, text: seg, seg: i, label: `Source segment ${i + 1}` });
      for (const t of visibleTargets) items.push({ lang: t, text: results[t]?.[i] ?? '', seg: i, label: `${langByIso(t).name} segment ${i + 1}` });
    });
    return items;
  }
  async function downloadSegmentWav(code: string, segIdx: number, text: string) {
    const { voice, speaker } = chosenPiper(code);
    if (!voice) { setStatus('No neural voice is available for that language yet, so there is no audio file to download.'); return; }
    try {
      const blob = await piperWav(text, voice.id, speaker, setVoiceNote);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `${code}-segment-${segIdx + 1}.wav`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch (e: any) { setStatus(e?.message ?? 'Could not make audio for that segment.'); }
  }

  // ---------- Voice studio ----------
  const studioPrompts = useMemo(() => [
    ...segments.map((text, i) => ({ id: `seg-${i}`, text })),
    ...customPrompts.map((text, i) => ({ id: `custom-${i}`, text })),
  ], [segments, customPrompts]);
  const takeFor = (p: { id: string; text: string }) => takes.find((t) => t.id === p.id && t.promptText === p.text);
  const studioTakes = studioPrompts.map(takeFor).filter(Boolean) as VoiceTake[];
  const studioSeconds = studioTakes.reduce((a, t) => a + (t.duration || 0), 0);

  async function startRecording(promptId: string, promptText: string) {
    if (recRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx: AudioContext = new Ctx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || '';
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const startedAt = Date.now();
      const timer = window.setInterval(() => {
        setRecElapsed((Date.now() - startedAt) / 1000);
        const buf = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(buf);
        setRecLevel(Math.min(1, rmsLevel(buf) * 4));
      }, 120);
      recorder.onstop = () => {
        window.clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => undefined);
        recRef.current = null;
        setRecordingId(null); setRecElapsed(0); setRecLevel(0);
        void (async () => {
          try {
            const raw = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
            const wav = await recordingToWav22050(await raw.arrayBuffer());
            const take: VoiceTake = { id: promptId, promptText, wav, duration: (Date.now() - startedAt) / 1000, createdAt: new Date().toISOString() };
            await idbPut('takes', take);
            setTakes((prev) => [...prev.filter((t) => t.id !== promptId), take]);
            setStatus(`Saved that take (${take.duration.toFixed(1)} seconds). Keep going, or listen back before you move on.`);
          } catch (e: any) { setStatus(e?.message ?? 'That recording could not be saved. Try again.'); }
        })();
      };
      recRef.current = { recorder, stream, ctx, timer, promptId, promptText, startedAt };
      recorder.start();
      setRecordingId(promptId);
    } catch { setStatus('Microphone access was blocked or no microphone is available. Allow microphone access in the browser, then try again.'); }
  }
  function stopRecording() { try { recRef.current?.recorder.stop(); } catch { /* already stopped */ } }
  function playTake(take: VoiceTake) {
    const url = URL.createObjectURL(take.wav);
    const a = new Audio(url);
    a.addEventListener('ended', () => URL.revokeObjectURL(url), { once: true });
    void a.play();
  }
  async function deleteTake(id: string) {
    await idbDelete('takes', id).catch(() => undefined);
    setTakes((prev) => prev.filter((t) => t.id !== id));
  }

  async function exportDataset() {
    if (!studioTakes.length) { setStatus('Record at least one line first.'); return; }
    try {
      const JSZip = (await import('jszip')).default;
      const zip = new JSZip();
      const audio = zip.folder('audio')!;
      const rows: string[] = [];
      studioTakes.forEach((take, i) => {
        const name = `${String(i + 1).padStart(4, '0')}.wav`;
        audio.file(name, take.wav);
        rows.push(`${name}|${take.promptText.replace(/\s+/g, ' ').replace(/\|/g, ' ')}`);
      });
      zip.file('metadata.csv', rows.join('\n') + '\n');
      zip.file('metadata.json', JSON.stringify({ voiceName: studioVoiceName || 'my-voice', language: studioLang, espeakVoice: studioEspeak || 'FILL_ME_IN', recordings: studioTakes.length, totalSeconds: Math.round(studioSeconds), sampleRate: 22050, format: 'mono PCM16 wav' }, null, 2));
      zip.file('TRAINING_README.txt', [
        'Training your voice with the open Piper model',
        '==============================================',
        '',
        'This dataset was recorded and exported from ACNA Translate Voice studio.',
        `Recordings: ${studioTakes.length}    Total audio: ${Math.round(studioSeconds)} seconds    Language: ${studioLang}`,
        '',
        'Training runs outside the browser, on a computer with a GPU. It takes time',
        '(often hours) and more clean audio makes a better voice. Twenty to thirty',
        'minutes is a sensible first target. An hour or more is better.',
        '',
        'Steps',
        '1. Install the open trainer (OHF-Voice piper1-gpl) and read its training guide:',
        '   https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/TRAINING.md',
        '2. Download a base checkpoint in the same quality (medium or high) from:',
        '   https://huggingface.co/datasets/rhasspy/piper-checkpoints',
        '3. Check the espeak-ng voice name for your language:',
        '   espeak-ng --voices',
        '   (Current: ' + (studioEspeak || 'not set yet, fill this in') + ')',
        '4. Fine-tune from that checkpoint. Current piper1-gpl (1.9+) renamed the module',
        '   to piper_tts. If your version differs, follow its own docs:',
        '',
        '   python3 -m piper_tts.train fit \\',
        `     --data.voice_name "${(studioVoiceName || 'my-voice').replace(/"/g, '')}" \\`,
        '     --data.csv_path /path/to/this/dataset/metadata.csv \\',
        '     --data.audio_dir /path/to/this/dataset/audio \\',
        '     --model.sample_rate 22050 \\',
        `     --data.espeak_voice "${studioEspeak || 'FILL_ME_IN'}" \\`,
        '     --data.cache_dir /path/to/cache \\',
        '     --data.config_path /path/to/write/config.json \\',
        '     --data.batch_size 32 \\',
        '     --ckpt_path /path/to/downloaded/base-checkpoint.ckpt',
        '',
        '5. Export the trained checkpoint to ONNX using the piper1-gpl export tool',
        '   described in its docs. You end up with two files, for example:',
        '   my-voice.onnx  and  my-voice.onnx.json',
        '6. Bring those two files back into ACNA Translate Voice studio (Import a',
        '   trained voice), assign the language, and it appears in the Voice panel.',
        '',
        'The recordings in audio/ are yours. Piper voices you train are yours to use',
        'under the licence of the base checkpoint you fine-tuned from.',
      ].join('\n'));
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `${(studioVoiceName || 'my-voice').replace(/[^\w-]+/g, '-').toLowerCase()}-training-dataset.zip`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      setStatus('Dataset downloaded. It contains your recordings, metadata.csv and step by step training notes.');
    } catch (e: any) { setStatus(e?.message ?? 'Dataset export failed.'); }
  }

  async function importTrainedVoice() {
    if (!importOnnx || !importJson) { setStatus('Pick both files: the .onnx model and its .onnx.json config.'); return; }
    try {
      const configText = await importJson.text();
      let config: any;
      try { config = JSON.parse(configText); } catch { throw new Error('That config file is not valid JSON. Pick the .onnx.json that goes with the model.'); }
      if (!config?.phoneme_id_map || !config?.audio?.sample_rate) throw new Error('That config does not look like a Piper voice config (missing phoneme map or sample rate). Export the voice again and pick its matching file pair.');
      const speakers = config.num_speakers ?? Object.keys(config.speaker_id_map ?? {}).length ?? 1;
      const rec: ImportedVoice = {
        id: (crypto as any).randomUUID ? crypto.randomUUID() : String(Date.now()),
        name: studioVoiceName.trim() || importOnnx.name.replace(/\.onnx$/, ''),
        lang: studioLang,
        onnx: importOnnx,
        configText,
        speakers: Math.max(1, speakers || 1),
        createdAt: new Date().toISOString(),
      };
      await idbPut('voices', rec);
      setImportedVoices((prev) => [...prev, rec]);
      setPiperByLang((s) => ({ ...s, [studioLang]: { id: `local:${rec.id}`, speaker: 0 } }));
      setVoiceMode('piper');
      setStatus(`${rec.name} is imported and selected for ${langByIso(studioLang).name}. Press Test voice in the Voice panel to hear it.`);
    } catch (e: any) { setStatus(e?.message ?? 'Import failed.'); }
  }
  async function deleteImportedVoice(id: string) {
    await idbDelete('voices', id).catch(() => undefined);
    setImportedVoices((prev) => prev.filter((v) => v.id !== id));
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (!typing && e.code === 'Space' && nowPlaying) { e.preventDefault(); if (pausedRef.current) resumePlayback(); else pausePlayback(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nowPlaying]);

  // ---------- translate ----------
  async function runTranslate() {
    stopPlayback();
    if (!segments.length) { setStatus('Add some text first, or load the sample.'); return; }
    if (!visibleTargets.length) { setStatus('Pick at least one language to translate into.'); return; }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true); setStatus(''); setErrors({});
    const total = segments.length * visibleTargets.length;
    let done = 0;
    setProgress({ done: 0, total, note: 'Starting' });
    for (const target of visibleTargets) {
      if (controller.signal.aborted) break;
      setResults((r) => ({ ...r, [target]: r[target] ?? {} }));
      let cursor = 0;
      const worker = async () => {
        while (cursor < segments.length) {
          if (controller.signal.aborted) return;
          const idx = cursor++;
          const seg = segments[idx];
          const key = `${target}:${idx}`;
          setPending((p) => ({ ...p, [key]: true }));
          try {
            const out = await translateSegment({ engine, settings, source: sourceLang, target, text: seg, signal: controller.signal, onProgress: (note) => setProgress((pr) => ({ ...pr, note })) });
            setResults((r) => ({ ...r, [target]: { ...(r[target] ?? {}), [idx]: out } }));
          } catch (e: any) {
            if (!controller.signal.aborted) setErrors((er) => ({ ...er, [target]: { ...(er[target] ?? {}), [idx]: e?.message ?? 'Translation failed' } }));
          } finally {
            setPending((p) => { const n = { ...p }; delete n[key]; return n; });
            done += 1;
            setProgress({ done, total, note: `${langByIso(target).name}: segment ${idx + 1} of ${segments.length}` });
          }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    }
    setBusy(false);
    if (!controller.signal.aborted) setStatus('Done. Edit any cell by hand, then export or press play.');
    else setStatus('Stopped. Translations finished so far are kept.');
  }

  function exportGrid(kind: 'txt' | 'csv' | 'md') {
    const resArr: Record<string, string[]> = {};
    for (const t of visibleTargets) resArr[t] = segments.map((_, i) => results[t]?.[i] ?? '');
    const g = { sourceLang, targets: visibleTargets, segments, results: resArr, includeSource };
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === 'txt') download(`acna-translate-${stamp}.txt`, toTxt(g));
    if (kind === 'csv') download(`acna-translate-${stamp}.csv`, toCsv(g), 'text/csv;charset=utf-8');
    if (kind === 'md') download(`acna-translate-${stamp}.md`, toMd(g), 'text/markdown;charset=utf-8');
  }

  const engineMeta = ENGINES.find((e) => e.id === engine) ?? ENGINES[0];
  const sourceMeta = langByIso(sourceLang);
  const voiceLangs = [...new Set([...(includeSource ? [sourceLang] : []), ...visibleTargets])];
  const segBtn = { minHeight: 28, padding: '1px 8px', fontSize: 11 } as const;

  return (
    <div style={{ maxWidth: 1560, margin: '0 auto', padding: '14px 16px 60px' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: '8px 0 14px' }}>
        <Logo />
        <div style={{ flex: 1, minWidth: 220 }}>
          <p className="brand-small" style={{ margin: 0 }}>ACNA</p>
          <h1 className="serif" style={{ margin: '2px 0 0', fontSize: 30, lineHeight: 1.05 }}>ACNA Translate</h1>
        </div>
      </header>

      <nav role="tablist" aria-label="App sections" style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--line)', marginBottom: 16, flexWrap: 'wrap' }}>
        {([['translate', 'Translate'], ['learning', 'Learning'], ['voice', 'Voice'], ['settings', 'Settings']] as [TabId, string][]).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            style={{ background: 'none', border: 0, borderBottom: activeTab === id ? '2px solid var(--gold)' : '2px solid transparent', color: activeTab === id ? 'var(--ink)' : 'var(--muted)', padding: '10px 16px', cursor: 'pointer', fontWeight: activeTab === id ? 700 : 400, minHeight: 44 }}
          >
            {label}
          </button>
        ))}
      </nav>

      {activeTab === 'translate' && (
        <p className="muted" style={{ maxWidth: 780, marginTop: 0, fontSize: 17, lineHeight: 1.55 }}>
          Some sentences change their music in another language. Bring your text in, turn it, and hear how it lands.
          Add the languages your readers need, adjust a word where it feels off, and send the page out when it sounds like you.
        </p>
      )}

      {activeTab === 'voice' && (
        <section className="panel no-print" aria-label="Voice settings" style={{ marginBottom: 16 }}>
          <p className="kicker" style={{ marginTop: 0 }}>Voice</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
            <div>
              <label className="field-label" htmlFor="voice-mode">Voice route</label>
              <select id="voice-mode" className="field" value={voiceMode} onChange={(e) => setVoiceMode(e.target.value as 'piper' | 'system')}>
                <option value="piper">Neural voices on this device (Piper)</option>
                <option value="system">Device voices built into the browser</option>
              </select>
              <p className="small muted" style={{ marginBottom: 0 }}>
                {voiceMode === 'piper'
                  ? 'Neural voices download once per voice and then play offline. Languages without a neural voice yet fall back to a device voice, and the panel below says so.'
                  : 'Uses the voices your device already has. Quality and language cover depend on the device. Pitch applies here; speed applies to both routes.'}
              </p>
            </div>
            <div>
              <label className="field-label" htmlFor="voice-rate">Speed {rate.toFixed(2)}x{slowOn ? ' (slow practice on)' : ''}</label>
              <input id="voice-rate" type="range" min={0.6} max={1.5} step={0.05} value={rate} onChange={(e) => setRate(Number(e.target.value))} style={{ width: '100%' }} />
              <label className="field-label" htmlFor="voice-pitch" style={{ marginTop: 10 }}>Pitch {pitch.toFixed(2)} (device voices)</label>
              <input id="voice-pitch" type="range" min={0.6} max={1.4} step={0.05} value={pitch} disabled={voiceMode === 'piper'} onChange={(e) => setPitch(Number(e.target.value))} style={{ width: '100%' }} />
            </div>
            <div>
              <p className="field-label">Practice</p>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={slowOn} onChange={(e) => setSlowOn(e.target.checked)} /> Slow practice loop</label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, marginTop: 8 }}><input type="checkbox" checked={repeatOn} onChange={(e) => setRepeatOn(e.target.checked)} /> Repeat playback</label>
              <p className="small muted">Space pauses and resumes while the page is playing. Slow practice plays at about sixty percent speed.</p>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12, marginTop: 14 }}>
            {voiceLangs.map((iso) => {
              const meta = langByIso(iso);
              const piperOpts = piperCatalog ? piperFor(piperCatalog, iso) : [];
              const sysOpts = systemVoicesFor(iso, systemVoices);
              const sysLangOpts = sysOpts.filter((v) => v.lang.toLowerCase().replace('_', '-').split('-')[0] === iso.split('-')[0]);
              const chosen = chosenPiper(iso);
              return (
                <div key={iso} className="panel" style={{ padding: 12 }}>
                  <p style={{ margin: '0 0 8px' }}><strong>{meta.name}</strong> <span className="muted small">{meta.native} - {iso}</span></p>
                  {voiceMode === 'piper' ? (
                    (piperOpts.length || importedVoices.some((v) => v.lang === iso)) ? (
                      <>
                        <label className="field-label" htmlFor={`piper-${iso}`}>Neural voice</label>
                        <select id={`piper-${iso}`} className="field" value={chosen.voice?.id ?? ''} onChange={(e) => setPiperByLang((s) => ({ ...s, [iso]: { id: e.target.value, speaker: 0 } }))}>
                          {importedVoices.filter((v) => v.lang === iso).map((v) => <option key={v.id} value={`local:${v.id}`}>Your voice - {v.name}{v.speakers > 1 ? ` - ${v.speakers} speakers` : ''}</option>)}
                          {piperOpts.map((v) => <option key={v.id} value={v.id}>{v.label} - {v.quality}{v.speakers > 1 ? ` - ${v.speakers} speakers` : ''}</option>)}
                        </select>
                        {(chosen.voice?.speakers ?? 1) > 1 && (
                          <>
                            <label className="field-label" htmlFor={`speaker-${iso}`} style={{ marginTop: 8 }}>Speaker</label>
                            <select id={`speaker-${iso}`} className="field" value={chosen.speaker} onChange={(e) => setPiperByLang((s) => ({ ...s, [iso]: { id: chosen.voice!.id, speaker: Number(e.target.value) } }))}>
                              {Array.from({ length: chosen.voice!.speakers }, (_, n) => <option key={n} value={n}>Speaker {n + 1}</option>)}
                            </select>
                          </>
                        )}
                      </>
                    ) : (
                      <p className="small muted" style={{ margin: 0 }}>{piperCatalog ? 'No neural voice has been made for this language yet. Playback will use a device voice.' : 'Loading the voice catalogue...'}</p>
                    )
                  ) : sysLangOpts.length ? (
                    <>
                      <label className="field-label" htmlFor={`sys-${iso}`}>Device voice</label>
                      <select id={`sys-${iso}`} className="field" value={systemVoiceByLang[iso] ?? sysLangOpts[0].voiceURI} onChange={(e) => setSystemVoiceByLang((s) => ({ ...s, [iso]: e.target.value }))}>
                        {sysLangOpts.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}
                      </select>
                    </>
                  ) : (
                    <p className="small muted" style={{ margin: 0 }}>This device has no voice for this language. The neural route may have one.</p>
                  )}
                  <button className="btn btn-ghost" style={{ marginTop: 8, minHeight: 32, fontSize: 12 }} onClick={() => void playItems([{ lang: iso, text: iso === sourceLang ? 'This is how this voice sounds.' : 'This is how this voice sounds.', seg: -1, label: `${meta.name} voice test` }])}>Test voice</button>
                </div>
              );
            })}
            {!voiceLangs.length && <p className="small muted">Add languages below and their voices will appear here.</p>}
          </div>
          {voiceNote && <p role="status" className="small muted" style={{ marginBottom: 0 }}>{voiceNote}</p>}
        </section>
      )}

      {activeTab === 'voice' && (
        <section className="panel no-print" aria-label="Voice studio" style={{ marginBottom: 16 }}>
          <p className="kicker" style={{ marginTop: 0 }}>Voice studio</p>
          <p className="muted" style={{ marginTop: 0, maxWidth: 860 }}>
            Train the open Piper model on your own voice. Read the lines from your document out loud, and this page packages them into a training dataset.
            Training itself needs a GPU and a few hours on a computer outside the browser. When your voice is trained, bring its two files back here and play the page with it.
            Recordings and imported voices stay in this browser storage on this device. Nothing is uploaded by this app.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            <div>
              <p className="field-label">1. Set up your voice</p>
              <label className="field-label" htmlFor="studio-name">Voice name</label>
              <input id="studio-name" className="field" value={studioVoiceName} onChange={(e) => setStudioVoiceName(e.target.value)} placeholder="A name for your voice, for example your first name" style={{ marginBottom: 10 }} />
              <label className="field-label" htmlFor="studio-lang">Language you are recording</label>
              <select id="studio-lang" className="field" value={studioLang} onChange={(e) => setStudioLang(e.target.value)} style={{ marginBottom: 10 }}>
                {LANG_LIST.map((l) => <option key={l.iso} value={l.iso}>{l.name} ({l.iso})</option>)}
              </select>
              <label className="field-label" htmlFor="studio-espeak">Pronunciation voice name for training</label>
              <input id="studio-espeak" className="field" value={studioEspeak} onChange={(e) => setStudioEspeak(e.target.value)} placeholder="The espeak-ng voice name for this language" />
              <p className="small muted">The training notes in your download use this name. You can also fill it in later from the trainer guide.</p>

              <p className="field-label" style={{ marginTop: 16 }}>2. Read your lines</p>
              <p className="small muted">Quieter room, steady distance from the microphone, natural pace. Listen back to each take before moving on. Re-recording a line replaces its old take.</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {studioPrompts.map((p) => {
                  const take = takeFor(p);
                  const isRec = recordingId === p.id;
                  return (
                    <div key={p.id} className="panel" style={{ padding: 10 }}>
                      <p style={{ margin: '0 0 6px', lineHeight: 1.5 }}>{p.text}</p>
                      <p className="small muted" style={{ margin: '0 0 8px' }}>{take ? `Take saved: ${take.duration.toFixed(1)} seconds` : 'No take yet'}</p>
                      {isRec && (
                        <div style={{ marginBottom: 8 }}>
                          <div aria-hidden="true" style={{ height: 8, background: 'var(--surface-2)', borderRadius: 999 }}>
                            <div style={{ width: `${Math.round(recLevel * 100)}%`, height: '100%', background: 'var(--gold)', borderRadius: 999 }} />
                          </div>
                          <p className="small muted" style={{ margin: '4px 0 0' }}>Recording {recElapsed.toFixed(1)} seconds. Watch the bar so the level is steady and not clipping.</p>
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {!isRec ? (
                          <button className="btn" style={{ minHeight: 34, fontSize: 12 }} onClick={() => void startRecording(p.id, p.text)}>{take ? 'Re-record' : 'Record'}</button>
                        ) : (
                          <button className="btn btn-primary" style={{ minHeight: 34, fontSize: 12 }} onClick={stopRecording}>Stop and save</button>
                        )}
                        {take && <button className="btn btn-ghost" style={{ minHeight: 34, fontSize: 12 }} onClick={() => playTake(take)}>Play take</button>}
                        {take && <button className="btn btn-ghost" style={{ minHeight: 34, fontSize: 12 }} onClick={() => void deleteTake(take.id)}>Delete take</button>}
                      </div>
                    </div>
                  );
                })}
                {!studioPrompts.length && <p className="small muted">Add text above, or add your own lines below, and they will show up here as recording prompts.</p>}
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <input className="field" value={newPrompt} onChange={(e) => setNewPrompt(e.target.value)} placeholder="Add your own line to read" aria-label="Add your own recording line" onKeyDown={(e) => { if (e.key === 'Enter' && newPrompt.trim()) { setCustomPrompts((c) => [...c, newPrompt.trim()]); setNewPrompt(''); } }} />
                <button className="btn" onClick={() => { if (newPrompt.trim()) { setCustomPrompts((c) => [...c, newPrompt.trim()]); setNewPrompt(''); } }}>Add line</button>
              </div>

              <p style={{ marginTop: 14 }}>
                <strong>{studioTakes.length} recordings</strong> <span className="muted">- {(studioSeconds / 60).toFixed(1)} minutes total. Twenty to thirty minutes is a sensible first target. More clean audio makes a better voice.</span>
              </p>
              <button className="btn btn-primary" disabled={!studioTakes.length} onClick={() => void exportDataset()}>Download training dataset</button>
              <p className="small muted">The download holds your recordings as wav files at 22050 Hz, a metadata.csv in the trainer format, and step by step training notes for the open Piper trainer.</p>
            </div>

            <div>
              <p className="field-label">3. Bring your trained voice back</p>
              <p className="small muted">After training, the exporter gives you two files that belong together: a model file ending in .onnx and its config ending in .onnx.json. Import both here. The voice is stored on this device and appears in the Voice panel for the language you assign below.</p>
              <label className="field-label" htmlFor="import-name">Name for the imported voice</label>
              <input id="import-name" className="field" value={studioVoiceName} onChange={(e) => setStudioVoiceName(e.target.value)} placeholder="Defaults to the file name" style={{ marginBottom: 10 }} />
              <label className="field-label" htmlFor="import-lang">Use this voice for</label>
              <select id="import-lang" className="field" value={studioLang} onChange={(e) => setStudioLang(e.target.value)} style={{ marginBottom: 10 }}>
                {LANG_LIST.map((l) => <option key={l.iso} value={l.iso}>{l.name} ({l.iso})</option>)}
              </select>
              <label className="field-label" htmlFor="import-onnx">Model file (.onnx)</label>
              <input id="import-onnx" type="file" accept=".onnx" className="field" onChange={(e) => setImportOnnx(e.target.files?.[0] ?? null)} style={{ marginBottom: 10 }} />
              <label className="field-label" htmlFor="import-json">Config file (.onnx.json)</label>
              <input id="import-json" type="file" accept=".json,application/json" className="field" onChange={(e) => setImportJson(e.target.files?.[0] ?? null)} style={{ marginBottom: 10 }} />
              <button className="btn btn-primary" disabled={!importOnnx || !importJson} onClick={() => void importTrainedVoice()}>Import trained voice</button>
              {!importOnnx || !importJson ? <p className="small muted">Pick both files to enable import.</p> : null}

              {importedVoices.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <p className="field-label">Your voices on this device</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {importedVoices.map((v) => (
                      <div key={v.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span><strong>{v.name}</strong> <span className="small muted">{langByIso(v.lang).name} - {v.speakers} speaker{v.speakers === 1 ? '' : 's'} - {v.createdAt.slice(0, 10)}</span></span>
                        <button className="btn btn-ghost" style={{ minHeight: 30, fontSize: 12 }} onClick={() => { setPiperByLang((s) => ({ ...s, [v.lang]: { id: `local:${v.id}`, speaker: 0 } })); setVoiceMode('piper'); setActiveTab('voice'); setStatus(`${v.name} selected for ${langByIso(v.lang).name}.`); }}>Use voice</button>
                        <button className="btn btn-ghost" style={{ minHeight: 30, fontSize: 12 }} onClick={() => void deleteImportedVoice(v.id)}>Delete</button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {activeTab === 'learning' && (
        <LearningStudio
          pageLanguages={allCols}
          textsByLang={Object.fromEntries(allCols.map((code) => [code, code === sourceLang ? segments : segments.map((_, i) => results[code]?.[i] ?? '')]))}
          playItems={playItems}
          translateLine={async (text, from, to) => (from === to ? text : translateSegment({ engine, settings, source: from, target: to, text }))}
          chatReply={(history, myLang, targetLang, onNote) => converse({ engine, settings, myLang, targetLang, history, model: settings.chatModel, onNote })}
          partnerLabel={engine === 'ollama' || engine === 'openai' ? `your Settings engine: ${ENGINES.find((e) => e.id === engine)?.name ?? engine}` : `your Settings translation engine for your turns, plus the on-device chat model from Settings for replies`}
          onEnsurePair={(a, b) => {
            setTargets((prev) => [...new Set([...prev, ...(a !== sourceLang ? [a] : []), ...(b !== sourceLang ? [b] : [])])]);
          }}
        />
      )}

      {activeTab === 'settings' && (
        <section className="panel no-print" aria-label="Settings" style={{ marginBottom: 16 }}>
          <p className="kicker" style={{ marginTop: 0 }}>Settings</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12, marginBottom: 16 }}>
            <div>
              <label className="field-label" htmlFor="set-theme">Appearance</label>
              <select id="set-theme" className="field" value={theme} onChange={(e) => setTheme(e.target.value)}>
                <option value="control">Studio theme (dark)</option>
                <option value="swiss">Paper theme (light)</option>
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="set-cols">Columns at a time</label>
              <select id="set-cols" className="field" value={colsMode} onChange={(e) => setColsMode(e.target.value)}>
                <option value="fill">Fill the page</option><option value="2">2</option><option value="3">3</option><option value="4">4</option><option value="6">6</option>
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="set-fsize">Reading text size {fontSize}px</label>
              <input id="set-fsize" type="range" min={13} max={21} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} style={{ width: '100%' }} />
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, fontSize: 14 }}>
                <input type="checkbox" checked={includeSource} onChange={(e) => setIncludeSource(e.target.checked)} /> Show the source column
              </label>
            </div>
          </div>
          <div style={{ maxWidth: 460, marginBottom: 16 }}>
            <label className="field-label" htmlFor="set-chat-model">Conversation partner model (used when the engine above only translates)</label>
            <select id="set-chat-model" className="field" value={settings.chatModel} onChange={(e) => setEng('chatModel', e.target.value)}>
              <option value="Qwen2.5-0.5B-Instruct-q4f32_1-MLC">Qwen 2.5 0.5B on this device</option>
              <option value="SmolLM2-360M-Instruct-q4f16_1-MLC">SmolLM2 360M on this device (smallest)</option>
              <option value="Llama-3.2-1B-Instruct-q4f32_1-MLC">Llama 3.2 1B on this device (bigger, steadier)</option>
            </select>
            <p className="small muted">The Learning partner is you chatting against a model. With Ollama or an OpenAI compatible engine selected above, the partner is that model. With a translation only engine, your turns are translated by it and replies come from this on-device chat model. The first reply downloads it once.</p>
          </div>
          <p className="field-label">Translation engine</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            <div>
              <label className="field-label" htmlFor="engine">Engine</label>
              <select id="engine" className="field" value={engine} onChange={(e) => setEngine(e.target.value as EngineId)}>
                {ENGINES.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
              <p className="small muted" style={{ marginBottom: 0 }}>{engineMeta.blurb}</p>
              <p className="small dim" style={{ marginBottom: 0 }}>Licence: {engineMeta.licence}</p>
            </div>
            {engine === 'mymemory' && (
              <div><label className="field-label" htmlFor="mm-email">Contact email (optional, raises the free daily limit)</label><input id="mm-email" className="field" type="email" value={settings.email} onChange={(e) => setEng('email', e.target.value)} placeholder="you@example.org" /></div>
            )}
            {engine === 'vambo' && (
              <div><label className="field-label" htmlFor="vambo-key">Vambo AI API key</label><input id="vambo-key" className="field" type="password" value={settings.vamboKey} onChange={(e) => setEng('vamboKey', e.target.value)} placeholder="Paste a key from Vambo Studio" autoComplete="off" /></div>
            )}
            {engine === 'libretranslate' && (
              <>
                <div><label className="field-label" htmlFor="libre-url">LibreTranslate address</label><input id="libre-url" className="field" value={settings.libreUrl} onChange={(e) => setEng('libreUrl', e.target.value)} /></div>
                <div><label className="field-label" htmlFor="libre-key">LibreTranslate key (if your instance needs one)</label><input id="libre-key" className="field" type="password" value={settings.libreKey} onChange={(e) => setEng('libreKey', e.target.value)} autoComplete="off" /></div>
              </>
            )}
            {engine === 'azure' && (
              <>
                <div><label className="field-label" htmlFor="az-key">Azure Translator key</label><input id="az-key" className="field" type="password" value={settings.azureKey} onChange={(e) => setEng('azureKey', e.target.value)} autoComplete="off" /></div>
                <div><label className="field-label" htmlFor="az-region">Region (only for a regional resource)</label><input id="az-region" className="field" value={settings.azureRegion} onChange={(e) => setEng('azureRegion', e.target.value)} placeholder="Leave blank for the global endpoint" /></div>
              </>
            )}
            {engine === 'openai' && (
              <>
                <div>
                  <label className="field-label" htmlFor="oa-url">Base URL</label>
                  <input id="oa-url" className="field" value={settings.openaiUrl} onChange={(e) => setEng('openaiUrl', e.target.value)} />
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    <button className="btn btn-ghost" style={{ minHeight: 30, fontSize: 12 }} onClick={() => setEng('openaiUrl', 'https://api.openai.com/v1')}>OpenAI</button>
                    <button className="btn btn-ghost" style={{ minHeight: 30, fontSize: 12 }} onClick={() => setEng('openaiUrl', 'https://openrouter.ai/api/v1')}>OpenRouter</button>
                    <button className="btn btn-ghost" style={{ minHeight: 30, fontSize: 12 }} onClick={() => setEng('openaiUrl', 'https://router.huggingface.co/v1')}>Hugging Face router</button>
                  </div>
                </div>
                <div><label className="field-label" htmlFor="oa-model">Model</label><input id="oa-model" className="field" value={settings.openaiModel} onChange={(e) => setEng('openaiModel', e.target.value)} placeholder="Model name from your provider" /></div>
                <div><label className="field-label" htmlFor="oa-key">API key</label><input id="oa-key" className="field" type="password" value={settings.openaiKey} onChange={(e) => setEng('openaiKey', e.target.value)} autoComplete="off" /></div>
              </>
            )}
            {engine === 'ollama' && (
              <>
                <div><label className="field-label" htmlFor="ol-url">Ollama address</label><input id="ol-url" className="field" value={settings.ollamaUrl} onChange={(e) => setEng('ollamaUrl', e.target.value)} /></div>
                <div>
                  <label className="field-label" htmlFor="ol-model">Local model</label>
                  <input id="ol-model" className="field" value={settings.ollamaModel} onChange={(e) => setEng('ollamaModel', e.target.value)} placeholder="Name of a model you pulled in Ollama" />
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    <button className="btn btn-ghost" style={{ minHeight: 30, fontSize: 12 }} onClick={() => setEng('ollamaModel', 'translategemma:4b')}>TranslateGemma</button>
                    <button className="btn btn-ghost" style={{ minHeight: 30, fontSize: 12 }} onClick={() => setEng('ollamaModel', 'hf.co/vamboai/morena-1.5b-instruct-gguf')}>Vambo MORENA GGUF</button>
                    <button className="btn btn-ghost" style={{ minHeight: 30, fontSize: 12 }} onClick={() => setEng('ollamaModel', 'gemma3:4b')}>Gemma 3</button>
                  </div>
                  <p className="small muted">Pull the model in Ollama first, then pick it here.</p>
                </div>
              </>
            )}
            {engine === 'nllb' && <div className="notice">Downloads once inside this browser (about 600 MB), then works offline. Private by design. The licence is non commercial, so treat this engine as private study and research use.</div>}
            {engine === 'opus' && <div className="notice">Each language pair downloads its own small model once, then works offline. Pairs without a published browser model will say so in the cell.</div>}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost" onClick={() => { clearCache(); setStatus('Translation cache cleared on this device.'); }}>Clear translation cache</button>
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>Keys stay in localStorage on this device only. The app has no account and no server of its own.</p>
        </section>
      )}

      <section className="panel no-print" aria-label="Import and languages" style={{ marginBottom: 16, display: activeTab === 'translate' ? undefined : 'none' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
          <div>
            <label className="field-label" htmlFor="doc-title">Title</label>
            <input id="doc-title" className="field" value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="Name this document for saving" style={{ marginBottom: 10 }} />
            <label className="field-label" htmlFor="src-text">Document text</label>
            <textarea id="src-text" className="field" rows={9} value={sourceText} onChange={(e) => setSourceText(e.target.value)} placeholder="Paste or type text here, or load the sample to poke around. Drag a text file onto this box to import it." onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void onFile(f); }} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <input ref={fileRef} type="file" accept=".txt,.md,.srt,.vtt,.csv,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
              <button className="btn" onClick={() => fileRef.current?.click()}>Import file</button>
              <button className="btn btn-ghost" onClick={() => { setSourceText(SAMPLE); setDocTitle('Sample text'); setResults({}); setErrors({}); }}>Load a sample</button>
              <button className="btn btn-ghost" onClick={() => { stopPlayback(); setSourceText(''); setDocTitle(''); setResults({}); setErrors({}); }}>Clear</button>
              <button className="btn btn-ghost" onClick={saveDoc}>Save on this device</button>
            </div>
            <p className="small muted" style={{ marginBottom: 0 }}>{sourceText.length} characters. {segments.length} segments. {wordCount ? `About ${speakMinutes} minute${speakMinutes === 1 ? '' : 's'} to hear the source once.` : ''}</p>
            {docs.length > 0 && (
              <details style={{ marginTop: 12 }}>
                <summary><span className="kicker">Saved on this device ({docs.length})</span></summary>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                  {docs.map((d) => (
                    <div key={d.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <button className="btn btn-ghost" style={{ minHeight: 32, fontSize: 12 }} onClick={() => openDoc(d)}>{d.title}</button>
                      <span className="small dim">{d.at} - {d.targets.length} languages</span>
                      <button className="btn btn-ghost" style={{ minHeight: 32, fontSize: 12 }} onClick={() => deleteDoc(d.id)}>Delete</button>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>

          <div>
            <label className="field-label" htmlFor="src-lang">Source language</label>
            <select id="src-lang" className="field" value={sourceLang} onChange={(e) => setSourceLang(e.target.value)}>
              {LANG_LIST.map((l) => <option key={l.iso} value={l.iso}>{l.name} ({l.iso})</option>)}
            </select>
            <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => { const d = detectLanguage(sourceText); setSourceLang(d); setStatus(`Detected source language: ${langByIso(d).name}. Change it above if that looks wrong.`); }}>Detect language</button>

            <label className="field-label" htmlFor="lang-search" style={{ marginTop: 16 }}>Add a translation language</label>
            <input id="lang-search" className="field" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the catalogue" />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }} role="list" aria-label="Suggested languages">
              {suggestions.map((l) => <button key={l.iso} className="btn btn-ghost" style={{ minHeight: 34, padding: '4px 10px', fontSize: 12 }} onClick={() => addLang(l.iso)}>{l.native} - {l.name}</button>)}
              {!suggestions.length && <span className="small muted">No more matches. It is probably already on the page.</span>}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
              <button className="btn btn-ghost" style={{ minHeight: 34, fontSize: 12 }} onClick={() => setTargets((t) => [...new Set([...t, ...presetByGroup('South Africa')])])}>Add South African set</button>
              <button className="btn btn-ghost" style={{ minHeight: 34, fontSize: 12 }} onClick={() => setTargets((t) => [...new Set([...t, ...presetByGroup('Africa')])])}>Add African set</button>
              <button className="btn btn-ghost" style={{ minHeight: 34, fontSize: 12 }} onClick={addRandomLang}>Surprise language</button>
            </div>
          </div>

          <div>
            <p className="field-label">On the page now</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }} aria-label="Selected languages">
              <span className="chip" style={{ borderStyle: 'dashed' }}>{sourceMeta.native} - {sourceMeta.name} (source)</span>
              {visibleTargets.map((t) => <span className="chip" key={t}>{langByIso(t).native} - {langByIso(t).name}{focusLang === t ? ' - focus' : ''}<button aria-label={`Remove ${langByIso(t).name}`} onClick={() => removeLang(t)}>x</button></span>)}
              {!visibleTargets.length && <span className="small muted">No translation languages yet.</span>}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 16 }}>
              <div>
                <label className="field-label" htmlFor="cols">Columns at a time</label>
                <select id="cols" className="field" value={colsMode} onChange={(e) => setColsMode(e.target.value)}>
                  <option value="fill">Fill the page</option><option value="2">2</option><option value="3">3</option><option value="4">4</option><option value="6">6</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="fsize">Text size {fontSize}px</label>
                <input id="fsize" type="range" min={13} max={21} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} style={{ width: '100%' }} />
              </div>
            </div>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, fontSize: 14 }}>
              <input type="checkbox" checked={includeSource} onChange={(e) => setIncludeSource(e.target.checked)} /> Show the source column
            </label>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 18 }}>
          {!busy ? <button className="btn btn-primary" onClick={() => void runTranslate()}>Translate</button> : <button className="btn" onClick={() => abortRef.current?.abort()}>Stop</button>}
          <button className="btn" disabled={!visibleTargets.length || !segments.length} onClick={() => void playItems(pageItems())}>Play the page</button>
          <button className="btn" disabled={!visibleTargets.length || !segments.length} onClick={() => exportGrid('txt')}>Export text</button>
          <button className="btn" disabled={!visibleTargets.length || !segments.length} onClick={() => exportGrid('csv')}>Export CSV</button>
          <button className="btn" disabled={!visibleTargets.length || !segments.length} onClick={() => exportGrid('md')}>Export Markdown</button>
          <button className="btn btn-ghost" onClick={() => window.print()}>Print</button>
          <span className="small muted">{engineMeta.name}</span>
        </div>
        {busy && (
          <div style={{ marginTop: 12 }}>
            <progress className="bar" value={progress.done} max={Math.max(1, progress.total)} aria-label="Translation progress" />
            <p className="small muted" style={{ margin: '6px 0 0' }}>{progress.done} of {progress.total} segments. {progress.note}</p>
          </div>
        )}
        {status && <p role="status" style={{ margin: '12px 0 0' }}>{status}</p>}
      </section>

      {(nowPlaying || paused) && (
        <div className="panel no-print" role="status" style={{ position: 'sticky', top: 8, zIndex: 5, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12, padding: '10px 14px' }}>
          <span className="kicker" style={{ margin: 0 }}>{paused ? 'Paused' : 'Playing'}</span>
          <span>{nowPlaying?.label ?? ''}</span>
          {!paused ? <button className="btn" onClick={pausePlayback}>Pause</button> : <button className="btn btn-primary" onClick={resumePlayback}>Resume</button>}
          <button className="btn btn-ghost" onClick={stopPlayback}>Stop</button>
          <span className="small muted">Space toggles pause. {voiceNote}</span>
        </div>
      )}

      {activeTab === 'translate' && allCols.length && segments.length ? (
        blocks.map((block, bi) => (
          <section key={bi} className="reader" aria-label={`Column block ${bi + 1}`} style={{ marginBottom: 16 }}>
            <div className="reader-head" style={{ display: 'grid', gridTemplateColumns: `repeat(${block.length}, minmax(0, 1fr))` }}>
              {block.map((code) => {
                const meta = langByIso(code);
                const isSource = code === sourceLang && includeSource;
                const colItemsFor = colItems(code);
                const hasText = colItemsFor.some((i) => i.text.trim());
                const { voice: piperVoice } = chosenPiper(code);
                const voiceLabel = voiceMode === 'piper' && piperCatalog && piperVoice ? `Neural: ${piperVoice.label}` : (systemVoicesFor(code, systemVoices)[0] ? `Device voice available` : 'No voice found yet');
                return (
                  <div key={code} className="cell" style={{ padding: '10px 14px', opacity: focusLang && focusLang !== code ? 0.35 : 1 }}>
                    <p className="kicker" style={{ margin: 0 }}>{isSource ? 'Source' : 'Translation'}</p>
                    <p className="serif" style={{ margin: '2px 0 0', fontSize: 17 }}>{meta.name}</p>
                    <p className="small muted" style={{ margin: '2px 0 0' }}>{meta.native} - {code}</p>
                    <p className="small dim" style={{ margin: '2px 0 0' }}>{voiceLabel}</p>
                    <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }} className="no-print">
                      <button className="btn btn-ghost" style={{ minHeight: 30, padding: '2px 8px', fontSize: 12 }} disabled={!hasText} onClick={() => void playItems(colItemsFor)}>Play column</button>
                      <button className="btn btn-ghost" style={{ minHeight: 30, padding: '2px 8px', fontSize: 12 }} disabled={!hasText} onClick={() => void navigator.clipboard?.writeText(colItemsFor.map((i) => i.text).join('\n\n')).then(() => setStatus(`${meta.name} column copied.`))}>Copy column</button>
                      <button className="btn btn-ghost" style={{ minHeight: 30, padding: '2px 8px', fontSize: 12 }} aria-pressed={focusLang === code} onClick={() => setFocusLang(focusLang === code ? null : code)}>{focusLang === code ? 'Unfocus' : 'Focus'}</button>
                      {!isSource && <button className="btn btn-ghost" style={{ minHeight: 30, padding: '2px 8px', fontSize: 12 }} onClick={() => removeLang(code)}>Remove</button>}
                    </div>
                  </div>
                );
              })}
            </div>
            {segments.map((seg, i) => (
              <div className="reader-row" key={i} style={{ display: 'grid', gridTemplateColumns: `repeat(${block.length}, minmax(0, 1fr))`, fontSize }}>
                {block.map((code) => {
                  const isSource = code === sourceLang && includeSource;
                  const dim = focusLang && focusLang !== code;
                  const playingHere = nowPlaying?.lang === code && nowPlaying?.seg === i;
                  const cellStyle = { opacity: dim ? 0.35 : 1, background: playingHere ? 'color-mix(in srgb, var(--gold) 14%, transparent)' : undefined } as const;
                  if (isSource) return (
                    <div key={code} className="cell" style={cellStyle} dir={langByIso(code).rtl ? 'rtl' : undefined}>
                      <span style={{ lineHeight: 1.6 }}>{seg}</span>{' '}
                      <span className="no-print" style={{ display: 'inline-flex', gap: 4 }}>
                        <button className="btn btn-ghost" style={segBtn} onClick={() => void playItems([{ lang: code, text: seg, seg: i, label: `Source segment ${i + 1}` }])}>{playingHere ? 'Playing' : 'Play'}</button>
                        {piperCatalog && piperFor(piperCatalog, code).length > 0 && <button className="btn btn-ghost" style={segBtn} onClick={() => void downloadSegmentWav(code, i, seg)}>WAV</button>}
                      </span>
                    </div>
                  );
                  const err = errors[code]?.[i];
                  const val = results[code]?.[i] ?? '';
                  const isPending = !!pending[`${code}:${i}`];
                  return (
                    <div key={code} className="cell" style={cellStyle} dir={langByIso(code).rtl ? 'rtl' : undefined}>
                      <textarea aria-label={`${langByIso(code).name} translation of segment ${i + 1}`} value={val} rows={Math.max(2, Math.ceil((val.length || seg.length) / 90))} placeholder={isPending ? 'Translating...' : 'Translation will appear here'} onChange={(e) => setResults((r) => ({ ...r, [code]: { ...(r[code] ?? {}), [i]: e.target.value } }))} />
                      <div className="no-print" style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                        <button className="btn btn-ghost" style={segBtn} disabled={!val.trim()} onClick={() => void playItems([{ lang: code, text: val, seg: i, label: `${langByIso(code).name} segment ${i + 1}` }])}>{playingHere ? 'Playing' : 'Play'}</button>
                        {piperCatalog && piperFor(piperCatalog, code).length > 0 && <button className="btn btn-ghost" style={segBtn} disabled={!val.trim()} onClick={() => void downloadSegmentWav(code, i, val)}>WAV</button>}
                        <button className="btn btn-ghost" style={segBtn} disabled={!val.trim()} onClick={() => void navigator.clipboard?.writeText(val).then(() => setStatus('Segment copied.'))}>Copy</button>
                      </div>
                      {isPending && <p className="cell-pending" style={{ margin: '4px 0 0' }}>Translating...</p>}
                      {err && <p className="cell-error" style={{ margin: '4px 0 0' }}>{err} <button className="btn btn-ghost no-print" style={{ minHeight: 26, padding: '1px 7px', fontSize: 11 }} onClick={() => void runTranslate()}>Retry all</button></p>}
                    </div>
                  );
                })}
              </div>
            ))}
          </section>
        ))
      ) : activeTab === 'translate' ? (
        <div className="notice">Nothing here yet. Add text, choose languages, and the page builds itself around them.</div>
      ) : null}

      <footer className="muted small" style={{ marginTop: 8 }}>
        <p>Machine translation makes mistakes. Have important text checked by a speaker of the language.</p>
      </footer>
    </div>
  );
}
