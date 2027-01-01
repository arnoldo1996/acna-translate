import { useEffect, useMemo, useRef, useState } from 'react';
import Logo from './components/Logo';
import { AFRICA_PRESET, LANG_LIST, SA_PRESET, langByIso } from './lib/languages';
import { DEFAULT_SETTINGS, ENGINES, clearCache, translateSegment, type EngineId, type EngineSettings } from './lib/engines';
import { detectLanguage, splitSegments } from './lib/segment';
import { download, stripTimedText, toCsv, toMd, toTxt } from './lib/export';

const STORE_KEY = 'acna-translate-ui-v1';
const SAMPLE = `Welcome to your neighbourhood. This noticeboard is open to everyone who lives here.

Please post your business, offer a skill, or ask for a hand when you need one. Talk directly to the person who can help. There is no sign up fee and no middleman.

If you see something that does not belong here, please report it so the community can keep this place safe for all of us. Thank you for looking after one another.`;

interface UiState {
  sourceText: string;
  sourceLang: string;
  targets: string[];
  engine: EngineId;
  settings: EngineSettings;
  theme: string;
  colsMode: string;
  fontSize: number;
  includeSource: boolean;
}

function loadUi(): UiState {
  const fallback: UiState = {
    sourceText: SAMPLE,
    sourceLang: 'en',
    targets: ['zu', 'st', 'xh'],
    engine: 'mymemory',
    settings: DEFAULT_SETTINGS,
    theme: 'control',
    colsMode: 'fill',
    fontSize: 16,
    includeSource: true,
  };
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<UiState>;
    return { ...fallback, ...parsed, settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) } };
  } catch { return fallback; }
}

export default function App() {
  const initial = useMemo(loadUi, []);
  const [theme, setTheme] = useState(initial.theme);
  const [sourceText, setSourceText] = useState(initial.sourceText);
  const [sourceLang, setSourceLang] = useState(initial.sourceLang);
  const [targets, setTargets] = useState<string[]>(initial.targets.length ? initial.targets : ['zu', 'st', 'xh']);
  const [engine, setEngine] = useState<EngineId>(initial.engine);
  const [settings, setSettings] = useState<EngineSettings>(initial.settings);
  const [colsMode, setColsMode] = useState(initial.colsMode);
  const [fontSize, setFontSize] = useState(initial.fontSize);
  const [includeSource, setIncludeSource] = useState(initial.includeSource);
  const [query, setQuery] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, note: '' });
  const [status, setStatus] = useState('');
  // results[target][segmentIndex], errors keyed the same way.
  const [results, setResults] = useState<Record<string, Record<number, string>>>({});
  const [errors, setErrors] = useState<Record<string, Record<number, string>>>({});
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const ui: UiState = { sourceText, sourceLang, targets, engine, settings, theme, colsMode, fontSize, includeSource };
    try { localStorage.setItem(STORE_KEY, JSON.stringify(ui)); } catch { /* storage full: keep working */ }
  }, [theme, sourceText, sourceLang, targets, engine, settings, colsMode, fontSize, includeSource]);

  const segments = useMemo(() => splitSegments(sourceText), [sourceText]);
  const visibleTargets = targets.filter((t) => t !== sourceLang);
  const colCountAll = visibleTargets.length + (includeSource ? 1 : 0);

  // Fill mode: fit as many columns as the page width allows, at least one.
  const [fillCols, setFillCols] = useState(3);
  useEffect(() => {
    const compute = () => setFillCols(Math.max(1, Math.floor((window.innerWidth - 48) / 280)));
    compute();
    window.addEventListener('resize', compute);
    return () => window.removeEventListener('resize', compute);
  }, []);
  const colsCount = Math.max(1, colsMode === 'fill' ? Math.min(colCountAll || 1, fillCols) : Math.min(colCountAll || 1, Number(colsMode) || 2));
  // When more languages are selected than fit, the grid wraps in blocks of colsCount by design.
  const gridCols = `repeat(${colsCount}, minmax(0, 1fr))`;
  const allCols: string[] = [...(includeSource ? [sourceLang] : []), ...visibleTargets];

  // Chunk columns into display blocks so extra languages continue below, aligned per block.
  const blocks: string[][] = [];
  for (let i = 0; i < allCols.length; i += colsCount) blocks.push(allCols.slice(i, i + colsCount));

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return LANG_LIST.filter((l) => !targets.includes(l.iso)).slice(0, 12);
    return LANG_LIST.filter((l) => !targets.includes(l.iso) && (`${l.name} ${l.native} ${l.iso}`.toLowerCase().includes(q))).slice(0, 12);
  }, [query, targets]);

  function addLang(iso: string) {
    if (!targets.includes(iso)) setTargets((t) => [...t, iso]);
    setQuery('');
  }
  function removeLang(iso: string) { setTargets((t) => t.filter((x) => x !== iso)); }

  function setEng(key: keyof EngineSettings, value: string) {
    setSettings((s) => ({ ...s, [key]: value }));
  }

  async function onFile(file: File) {
    const text = await file.text();
    setSourceText(stripTimedText(text, file.name));
    setStatus(`Imported ${file.name}. Review the text, then choose languages and press Translate.`);
    setResults({}); setErrors({});
  }

  function speak(text: string, iso: string) {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = iso === 'zh-CN' ? 'zh-CN' : iso.split('-')[0];
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch { setStatus('Speech is not available in this browser.'); }
  }

  async function runTranslate() {
    if (!segments.length) { setStatus('Add some text first, or load the sample document.'); return; }
    if (!visibleTargets.length) { setStatus('Pick at least one target language.'); return; }
    if ((engine === 'vambo' || engine === 'openai') && engine === 'openai' && !settings.openaiKey.trim() && settings.openaiUrl.includes('openai.com')) {
      setStatus('Add an API key for that endpoint in engine settings, or pick MyMemory to start with no key.');
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setStatus('');
    setErrors({});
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
            const out = await translateSegment({
              engine, settings, source: sourceLang, target, text: seg, signal: controller.signal,
              onProgress: (note) => setProgress((pr) => ({ ...pr, note })),
            });
            setResults((r) => ({ ...r, [target]: { ...(r[target] ?? {}), [idx]: out } }));
          } catch (e: any) {
            if (controller.signal.aborted) { /* stopped by user */ }
            else setErrors((er) => ({ ...er, [target]: { ...(er[target] ?? {}), [idx]: e?.message ?? 'Translation failed' } }));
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
    if (!controller.signal.aborted) setStatus(`Done. ${segments.length} segments in ${visibleTargets.length} languages. You can edit any cell, then export it.`);
    else setStatus('Stopped. Translations finished so far are kept on this device.');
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

  return (
    <div style={{ maxWidth: 1560, margin: '0 auto', padding: '14px 16px 60px' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: '8px 0 14px' }}>
        <Logo />
        <div style={{ flex: 1, minWidth: 220 }}>
          <p className="brand-small" style={{ margin: 0 }}>ACNA</p>
          <h1 className="serif" style={{ margin: '2px 0 0', fontSize: 30, lineHeight: 1.05 }}>ACNA Translate</h1>
        </div>
        <button className="btn" aria-pressed={theme === 'swiss'} onClick={() => setTheme(theme === 'control' ? 'swiss' : 'control')}>
          {theme === 'control' ? 'Paper theme' : 'Studio theme'}
        </button>
        <button className="btn" aria-expanded={showSettings} onClick={() => setShowSettings((v) => !v)}>Engine settings</button>
      </header>

      <p className="muted" style={{ maxWidth: 820, marginTop: 0 }}>
        Import a document once. Read the source and its translations side by side, in as many languages as the page can hold at the same time.
        Start with English, Sesotho and isiZulu, then add the rest of the page. Your text and your edits stay in this browser unless you export them.
      </p>

      {showSettings && (
        <section className="panel no-print" aria-label="Engine settings" style={{ marginBottom: 16 }}>
          <p className="kicker" style={{ marginTop: 0 }}>Translation engine</p>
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
              <div>
                <label className="field-label" htmlFor="mm-email">Contact email (optional, raises the free daily limit)</label>
                <input id="mm-email" className="field" type="email" value={settings.email} onChange={(e) => setEng('email', e.target.value)} placeholder="you@example.org" />
              </div>
            )}
            {engine === 'vambo' && (
              <div>
                <label className="field-label" htmlFor="vambo-key">Vambo AI API key</label>
                <input id="vambo-key" className="field" type="password" value={settings.vamboKey} onChange={(e) => setEng('vamboKey', e.target.value)} placeholder="Paste a key from Vambo Studio" autoComplete="off" />
                <p className="small muted">Sent only to api.vambo.ai. Three letter codes: eng, zul, xho, sot, afr, swa, fra and more.</p>
              </div>
            )}
            {engine === 'libretranslate' && (
              <>
                <div><label className="field-label" htmlFor="libre-url">LibreTranslate address</label><input id="libre-url" className="field" value={settings.libreUrl} onChange={(e) => setEng('libreUrl', e.target.value)} /></div>
                <div><label className="field-label" htmlFor="libre-key">LibreTranslate key (if your instance needs one)</label><input id="libre-key" className="field" type="password" value={settings.libreKey} onChange={(e) => setEng('libreKey', e.target.value)} autoComplete="off" /></div>
              </>
            )}
            {engine === 'openai' && (
              <>
                <div><label className="field-label" htmlFor="oa-url">Base URL</label><input id="oa-url" className="field" value={settings.openaiUrl} onChange={(e) => setEng('openaiUrl', e.target.value)} /></div>
                <div><label className="field-label" htmlFor="oa-model">Model</label><input id="oa-model" className="field" value={settings.openaiModel} onChange={(e) => setEng('openaiModel', e.target.value)} /></div>
                <div><label className="field-label" htmlFor="oa-key">API key</label><input id="oa-key" className="field" type="password" value={settings.openaiKey} onChange={(e) => setEng('openaiKey', e.target.value)} autoComplete="off" /></div>
              </>
            )}
            {engine === 'ollama' && (
              <>
                <div><label className="field-label" htmlFor="ol-url">Ollama address</label><input id="ol-url" className="field" value={settings.ollamaUrl} onChange={(e) => setEng('ollamaUrl', e.target.value)} /></div>
                <div><label className="field-label" htmlFor="ol-model">Local model</label><input id="ol-model" className="field" value={settings.ollamaModel} onChange={(e) => setEng('ollamaModel', e.target.value)} placeholder="translategemma:4b or your MORENA pull name" /></div>
              </>
            )}
            {engine === 'nllb' && (
              <div className="notice">The on device model downloads once inside this browser (about 600 MB) and then works offline. Nothing is sent to a server. The NLLB licence is non commercial, so treat this engine as private study and research use.</div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost" onClick={() => { clearCache(); setStatus('Translation cache cleared on this device.'); }}>Clear translation cache</button>
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>Keys stay in localStorage on this device only. The app has no account and no server of its own.</p>
        </section>
      )}

      <section className="panel no-print" aria-label="Import and languages" style={{ marginBottom: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
          <div>
            <label className="field-label" htmlFor="src-text">Document text</label>
            <textarea id="src-text" className="field" rows={9} value={sourceText} onChange={(e) => setSourceText(e.target.value)} placeholder="Paste or type the text to translate. Paragraphs become aligned rows." onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void onFile(f); }} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <input ref={fileRef} type="file" accept=".txt,.md,.srt,.vtt,.csv,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
              <button className="btn" onClick={() => fileRef.current?.click()}>Import file</button>
              <button className="btn btn-ghost" onClick={() => { setSourceText(SAMPLE); setResults({}); setErrors({}); }}>Load sample</button>
              <button className="btn btn-ghost" onClick={() => { setSourceText(''); setResults({}); setErrors({}); }}>Clear</button>
            </div>
            <p className="small muted" style={{ marginBottom: 0 }}>{sourceText.length} characters. {segments.length} segments will line up side by side. Drag a text file onto the box to import it.</p>
          </div>

          <div>
            <label className="field-label" htmlFor="src-lang">Source language</label>
            <select id="src-lang" className="field" value={sourceLang} onChange={(e) => setSourceLang(e.target.value)}>
              {LANG_LIST.map((l) => <option key={l.iso} value={l.iso}>{l.name} ({l.iso})</option>)}
            </select>
            <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => { const d = detectLanguage(sourceText); setSourceLang(d); setStatus(`Detected source language: ${langByIso(d).name}. Change it above if that looks wrong.`); }}>Detect language</button>

            <label className="field-label" htmlFor="lang-search" style={{ marginTop: 16 }}>Add a translation language</label>
            <input id="lang-search" className="field" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search languages, for example Zulu, Sotho or Swahili" />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }} role="list" aria-label="Suggested languages">
              {suggestions.map((l) => (
                <button key={l.iso} className="btn btn-ghost" style={{ minHeight: 34, padding: '4px 10px', fontSize: 12 }} onClick={() => addLang(l.iso)}>{l.native} - {l.name}</button>
              ))}
              {!suggestions.length && <span className="small muted">No more matches. The language is probably already on the page.</span>}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
              <button className="btn btn-ghost" style={{ minHeight: 34, fontSize: 12 }} onClick={() => setTargets((t) => [...new Set([...t, ...SA_PRESET])])}>Add South African set</button>
              <button className="btn btn-ghost" style={{ minHeight: 34, fontSize: 12 }} onClick={() => setTargets((t) => [...new Set([...t, ...AFRICA_PRESET])])}>Add African set</button>
            </div>
          </div>

          <div>
            <p className="field-label">On the page now</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }} aria-label="Selected languages">
              <span className="chip" style={{ borderStyle: 'dashed' }}>{sourceMeta.native} - {sourceMeta.name} (source)</span>
              {visibleTargets.map((t) => (
                <span className="chip" key={t}>{langByIso(t).native} - {langByIso(t).name}<button aria-label={`Remove ${langByIso(t).name}`} onClick={() => removeLang(t)}>x</button></span>
              ))}
              {!visibleTargets.length && <span className="small muted">No target languages yet.</span>}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 16 }}>
              <div>
                <label className="field-label" htmlFor="cols">Columns at a time</label>
                <select id="cols" className="field" value={colsMode} onChange={(e) => setColsMode(e.target.value)}>
                  <option value="fill">Fill the page</option>
                  <option value="2">2</option><option value="3">3</option><option value="4">4</option><option value="6">6</option>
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
          {!busy ? (
            <button className="btn btn-primary" onClick={() => void runTranslate()}>Translate side by side</button>
          ) : (
            <button className="btn" onClick={() => abortRef.current?.abort()}>Stop</button>
          )}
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

      {allCols.length && segments.length ? (
        blocks.map((block, bi) => (
          <section key={bi} className="reader" aria-label={`Translations block ${bi + 1}`} style={{ marginBottom: 16 }}>
            <div className="reader-head" style={{ display: 'grid', gridTemplateColumns: `repeat(${block.length}, minmax(0, 1fr))` }}>
              {block.map((code) => {
                const meta = langByIso(code);
                const isSource = code === sourceLang && includeSource;
                const colText = isSource ? segments.join('\n\n') : segments.map((_, i) => results[code]?.[i] ?? '').join('\n\n');
                return (
                  <div key={code} className="cell" style={{ padding: '10px 14px' }}>
                    <p className="kicker" style={{ margin: 0 }}>{isSource ? 'Source' : 'Translation'}</p>
                    <p className="serif" style={{ margin: '2px 0 0', fontSize: 17 }}>{meta.name}</p>
                    <p className="small muted" style={{ margin: '2px 0 0' }}>{meta.native} - {code}{meta.flores ? ` - ${meta.flores}` : ''}</p>
                    <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }} className="no-print">
                      <button className="btn btn-ghost" style={{ minHeight: 30, padding: '2px 8px', fontSize: 12 }} disabled={!colText.trim()} onClick={() => void navigator.clipboard?.writeText(colText).then(() => setStatus(`${meta.name} column copied.`))}>Copy column</button>
                      <button className="btn btn-ghost" style={{ minHeight: 30, padding: '2px 8px', fontSize: 12 }} disabled={!colText.trim()} onClick={() => speak(colText, code)}>Listen</button>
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
                  if (isSource) return <div key={code} className="cell" dir={langByIso(code).rtl ? 'rtl' : undefined}><span style={{ lineHeight: 1.6 }}>{seg}</span>{' '}<button className="btn btn-ghost no-print" style={{ minHeight: 28, padding: '1px 7px', fontSize: 11 }} onClick={() => speak(seg, code)} aria-label={`Listen to segment ${i + 1} in the source language`}>Listen</button></div>;
                  const err = errors[code]?.[i];
                  const val = results[code]?.[i] ?? '';
                  const isPending = !!pending[`${code}:${i}`];
                  return (
                    <div key={code} className="cell" dir={langByIso(code).rtl ? 'rtl' : undefined}>
                      <textarea
                        aria-label={`${langByIso(code).name} translation of segment ${i + 1}`}
                        value={val}
                        rows={Math.max(2, Math.ceil((val.length || seg.length) / 90))}
                        placeholder={isPending ? 'Translating...' : 'Translation will appear here'}
                        onChange={(e) => setResults((r) => ({ ...r, [code]: { ...(r[code] ?? {}), [i]: e.target.value } }))}
                      />
                      {isPending && <p className="cell-pending" style={{ margin: '4px 0 0' }}>Translating...</p>}
                      {err && <p className="cell-error" style={{ margin: '4px 0 0' }}>{err} <button className="btn btn-ghost no-print" style={{ minHeight: 26, padding: '1px 7px', fontSize: 11 }} onClick={() => void runTranslate()}>Retry all</button></p>}
                    </div>
                  );
                })}
              </div>
            ))}
          </section>
        ))
      ) : (
        <div className="notice">Add text above and pick at least one target language. The side by side page will fill up here, segment by segment, with the source first.</div>
      )}

      <footer className="muted small" style={{ marginTop: 8 }}>
        <p>
          ACNA Translate. Built on the LOCI pattern: source text first, one adapter per engine, every source credited in ATTRIBUTION/register.csv.
          Engines: MyMemory, Vambo AI cloud, LibreTranslate, any OpenAI compatible cloud, Ollama on this computer, and Meta NLLB 200 on device.
          Machine translation can be wrong. Check important text with a speaker of the language before you publish it.
        </p>
      </footer>
    </div>
  );
}
