import { useEffect, useMemo, useState } from 'react';
import { langByIso } from '../lib/languages';

export interface PlayItemLike { lang: string; text: string; seg: number; label: string }
type PlayFn = (items: PlayItemLike[]) => Promise<void> | void;

interface Props {
  languages: string[];
  textsByLang: Record<string, string[]>;
  defaultA: string;
  defaultB: string;
  playItems: PlayFn;
}

type Mode = 'flashcards' | 'dictation' | 'quiz' | 'shadow';

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const wordSet = (s: string) => new Set(norm(s).split(' ').filter(Boolean));
function similarity(a: string, b: string): number {
  const A = wordSet(a); const B = wordSet(b);
  if (!A.size && !B.size) return 100;
  let hit = 0;
  A.forEach((w) => { if (B.has(w)) hit += 1; });
  return Math.round((hit / Math.max(A.size, B.size || 1)) * 100);
}
function shuffled<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

const PROGRESS_KEY = 'acna-learning-progress-v1';

export default function LearningStudio({ languages, textsByLang, defaultA, defaultB, playItems }: Props) {
  const [langA, setLangA] = useState(defaultA);
  const [langB, setLangB] = useState(defaultB);
  const [mode, setMode] = useState<Mode>('flashcards');

  useEffect(() => { if (!languages.includes(langA)) setLangA(languages[0] ?? defaultA); }, [languages, langA, defaultA]);
  useEffect(() => { if (!languages.includes(langB)) setLangB(languages.find((l) => l !== langA) ?? languages[0] ?? defaultB); }, [languages, langB, langA, defaultB]);

  const pairKey = `${langA}|${langB}`;
  const rows = useMemo(() => {
    const a = textsByLang[langA] ?? [];
    const b = textsByLang[langB] ?? [];
    return a.map((text, i) => ({ seg: i, a: text, b: b[i] ?? '' })).filter((r) => r.a.trim() && r.b.trim());
  }, [textsByLang, langA, langB]);

  const [order, setOrder] = useState<number[]>([]);
  const [pos, setPos] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState<number[]>([]);
  const [dictAnswer, setDictAnswer] = useState('');
  const [dictChecked, setDictChecked] = useState<number | null>(null);
  const [heardText, setHeardText] = useState('');
  const [listening, setListening] = useState(false);
  const [quizPick, setQuizPick] = useState<string | null>(null);
  const [quizScore, setQuizScore] = useState({ right: 0, total: 0 });

  useEffect(() => {
    setOrder(shuffled(rows.map((r) => r.seg)));
    setPos(0); setFlipped(false); setDictAnswer(''); setDictChecked(null); setHeardText(''); setQuizPick(null); setQuizScore({ right: 0, total: 0 });
    try {
      const all = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? '{}') as Record<string, number[]>;
      setKnown(all[pairKey] ?? []);
    } catch { setKnown([]); }
    // rows change identity with texts; regenerating on pair change is enough
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairKey]);

  useEffect(() => {
    try {
      const all = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? '{}') as Record<string, number[]>;
      all[pairKey] = known;
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
    } catch { /* keep session progress only */ }
  }, [known, pairKey]);

  const currentSeg = order.length ? order[Math.min(pos, order.length - 1)] : -1;
  const current = rows.find((r) => r.seg === currentSeg) ?? rows[0];
  const quizOptions = useMemo(() => {
    if (!current) return [];
    const others = shuffled(rows.filter((r) => r.seg !== current.seg)).slice(0, 3).map((r) => r.b);
    return shuffled([current.b, ...others]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSeg, langB, mode]);

  const metaA = langByIso(langA);
  const metaB = langByIso(langB);
  const play = (items: PlayItemLike[]) => { void playItems(items); };
  const playRow = (side: 'a' | 'b', row = current) => {
    if (!row) return;
    play([{ lang: side === 'a' ? langA : langB, text: side === 'a' ? row.a : row.b, seg: row.seg, label: `${side === 'a' ? metaA.name : metaB.name} segment ${row.seg + 1}` }]);
  };

  function next() { setPos((p) => Math.min(order.length - 1, p + 1)); setFlipped(false); setDictAnswer(''); setDictChecked(null); setHeardText(''); setQuizPick(null); }
  function prev() { setPos((p) => Math.max(0, p - 1)); setFlipped(false); setDictAnswer(''); setDictChecked(null); setHeardText(''); setQuizPick(null); }
  function reshuffle() { setOrder(shuffled(rows.map((r) => r.seg))); setPos(0); setFlipped(false); setQuizPick(null); }

  function speakBack() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setHeardText('Speech recognition is not available in this browser. Type your answer in dictation instead.'); return; }
    const rec = new SR();
    rec.lang = langB;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);
    rec.onresult = (e: any) => setHeardText(e.results?.[0]?.[0]?.transcript ?? '');
    rec.onerror = () => setHeardText('Could not hear that clearly. Try again closer to the microphone.');
    rec.onend = () => setListening(false);
    try { rec.start(); } catch { setListening(false); }
  }

  const selectPair = (label: string, value: string, onChange: (v: string) => void, id: string) => (
    <div>
      <label className="field-label" htmlFor={id}>{label}</label>
      <select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        {languages.map((iso) => <option key={iso} value={iso}>{langByIso(iso).name} ({iso})</option>)}
      </select>
    </div>
  );

  if (languages.length < 2) {
    return (
      <section className="panel no-print" aria-label="Learning studio">
        <p className="kicker" style={{ marginTop: 0 }}>Learning studio</p>
        <p className="muted">Your page needs at least two languages to practise between. Add a translation language on the Translate tab, translate the page, then come back here.</p>
      </section>
    );
  }
  if (!rows.length) {
    return (
      <section className="panel no-print" aria-label="Learning studio">
        <p className="kicker" style={{ marginTop: 0 }}>Learning studio</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12, marginBottom: 12 }}>
          {selectPair('Your language', langA, setLangA, 'learn-a')}
          {selectPair('Language you are learning', langB, setLangB, 'learn-b')}
        </div>
        <p className="muted">Nothing to practise yet for this pair. Translate the page first, then the lines will line up here.</p>
      </section>
    );
  }

  const knownCount = rows.filter((r) => known.includes(r.seg)).length;

  return (
    <section className="panel no-print" aria-label="Learning studio">
      <p className="kicker" style={{ marginTop: 0 }}>Learning studio</p>
      <p className="muted" style={{ marginTop: 0, maxWidth: 820 }}>
        Go back and forth between {metaA.name} and {metaB.name}, one line at a time. Listen, repeat out loud, turn the card over, and settle a line before moving on.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12, marginBottom: 14 }}>
        {selectPair('Your language', langA, setLangA, 'learn-a')}
        {selectPair('Language you are learning', langB, setLangB, 'learn-b')}
        <div>
          <label className="field-label" htmlFor="learn-mode">Practice style</label>
          <select id="learn-mode" className="field" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
            <option value="flashcards">Flashcards</option>
            <option value="dictation">Dictation</option>
            <option value="quiz">Quiz</option>
            <option value="shadow">Shadow practice</option>
          </select>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
        <progress className="bar" style={{ flex: '1 1 200px' }} value={knownCount} max={Math.max(1, rows.length)} aria-label="Lines you know" />
        <span className="small muted">{knownCount} of {rows.length} lines marked as known. Line {Math.min(pos + 1, order.length)} of {order.length}.</span>
        <button className="btn btn-ghost" style={{ minHeight: 34, fontSize: 12 }} onClick={reshuffle}>Shuffle lines</button>
      </div>

      {mode === 'flashcards' && current && (
        <div>
          <div className="panel" style={{ padding: 20, textAlign: 'center', minHeight: 150, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 10 }}>
            <p className="kicker" style={{ margin: 0 }}>{flipped ? metaB.name : metaA.name}</p>
            <p className="serif" style={{ fontSize: 24, lineHeight: 1.4, margin: 0 }}>{flipped ? current.b : current.a}</p>
            <p className="small muted" style={{ margin: 0 }}>{flipped ? `In ${metaA.name}: ${current.a}` : `In ${metaB.name}: tap Turn over when you have said it in your head.`}</p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, justifyContent: 'center' }}>
            <button className="btn" onClick={() => playRow(flipped ? 'b' : 'a')}>Listen ({flipped ? metaB.name : metaA.name})</button>
            <button className="btn" onClick={() => { playRow('a'); }}>Listen in {metaA.name}</button>
            <button className="btn btn-primary" onClick={() => setFlipped((f) => !f)}>{flipped ? 'Hide answer' : 'Turn over'}</button>
            <button className="btn" onClick={() => setKnown((k) => (k.includes(current.seg) ? k : [...k, current.seg]))}>I know this line</button>
          </div>
          <div style={{ marginTop: 14 }}>
            <p className="field-label">Tap a word to hear it in {metaB.name}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {current.b.split(/\s+/).filter(Boolean).map((w, i) => (
                <button key={i} className="btn btn-ghost" style={{ minHeight: 34, fontSize: 13 }} onClick={() => play([{ lang: langB, text: w.replace(/[^\p{L}\p{N}'-]/gu, ''), seg: current.seg, label: `${metaB.name} word ${w}` }])}>{w}</button>
              ))}
            </div>
          </div>
        </div>
      )}

      {mode === 'dictation' && current && (
        <div>
          <p className="muted">Listen to the line in {metaB.name}, then type what you hear. Check when you are ready, or say it out loud and let the browser listen.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <button className="btn" onClick={() => playRow('b')}>Play in {metaB.name}</button>
            <button className="btn btn-ghost" onClick={() => playRow('a')}>Play in {metaA.name} (hint)</button>
            <button className="btn" disabled={listening} onClick={speakBack}>{listening ? 'Listening...' : `Say it in ${metaB.name}`}</button>
          </div>
          <label className="field-label" htmlFor="dict-answer">What you heard</label>
          <textarea id="dict-answer" className="field" rows={3} value={dictAnswer} onChange={(e) => { setDictAnswer(e.target.value); setDictChecked(null); }} placeholder={`Type the ${metaB.name} line here`} />
          {heardText && <p className="small muted" style={{ marginTop: 8 }}>The browser heard: {heardText}</p>}
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <button className="btn btn-primary" disabled={!dictAnswer.trim() && !heardText} onClick={() => setDictChecked(similarity(heardText && dictAnswer.trim() === '' ? heardText : dictAnswer, current.b))}>Check my answer</button>
            {dictChecked !== null && <span><strong>{dictChecked}% match.</strong> <span className="muted">Correct line: {current.b}</span></span>}
          </div>
        </div>
      )}

      {mode === 'quiz' && current && (
        <div>
          <p className="muted">Which line in {metaB.name} says this?</p>
          <div className="panel" style={{ padding: 16, marginBottom: 12 }}>
            <p className="kicker" style={{ marginTop: 0 }}>{metaA.name}</p>
            <p className="serif" style={{ fontSize: 21, margin: 0, lineHeight: 1.45 }}>{current.a}</p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {quizOptions.map((opt) => {
              const picked = quizPick === opt;
              const isRight = opt === current.b;
              const style = picked ? { borderColor: isRight ? 'var(--signal)' : 'var(--gold)', fontWeight: 700 } : {};
              return (
                <button key={opt} className="btn" style={{ textAlign: 'left', minHeight: 46, ...style }} onClick={() => { if (quizPick) return; setQuizPick(opt); setQuizScore((s) => ({ right: s.right + (isRight ? 1 : 0), total: s.total + 1 })); }}>
                  {opt}
                </button>
              );
            })}
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>Score: {quizScore.right} of {quizScore.total}. {quizOptions.length < 4 ? 'Add more segments to the document for a fuller set of choices.' : ''}</p>
          {quizPick && <button className="btn btn-primary" onClick={() => playRow('b')}>Hear the right line</button>}
        </div>
      )}

      {mode === 'shadow' && current && (
        <div>
          <p className="muted">Hear a line in your language, repeat it quietly, then hear it in {metaB.name} and say it out loud along with it. Repeat three times to make it stick.</p>
          <div className="panel" style={{ padding: 16, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 12 }}>
            <div><p className="kicker" style={{ marginTop: 0 }}>{metaA.name}</p><p style={{ lineHeight: 1.55, margin: 0 }}>{current.a}</p></div>
            <div><p className="kicker" style={{ marginTop: 0 }}>{metaB.name}</p><p style={{ lineHeight: 1.55, margin: 0 }}>{current.b}</p></div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn" onClick={() => playRow('a')}>Play {metaA.name}</button>
            <button className="btn" onClick={() => playRow('b')}>Play {metaB.name}</button>
            <button className="btn btn-primary" onClick={() => play([
              { lang: langA, text: current.a, seg: current.seg, label: `${metaA.name} segment ${current.seg + 1}` },
              { lang: langB, text: current.b, seg: current.seg, label: `${metaB.name} segment ${current.seg + 1}` },
            ])}>Play back and forth</button>
            <button className="btn" onClick={() => play([
              { lang: langB, text: current.b, seg: current.seg, label: `${metaB.name} segment ${current.seg + 1}` },
              { lang: langB, text: current.b, seg: current.seg, label: `${metaB.name} segment ${current.seg + 1}` },
              { lang: langB, text: current.b, seg: current.seg, label: `${metaB.name} segment ${current.seg + 1}` },
            ])}>Hear it three times</button>
          </div>
          <p className="small muted">Want it slower? Switch on slow practice in the Voice tab, then come back here.</p>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 18, alignItems: 'center' }}>
        <button className="btn" disabled={pos <= 0} onClick={prev}>Previous line</button>
        <button className="btn btn-primary" disabled={pos >= order.length - 1} onClick={next}>Next line</button>
        {current && !known.includes(current.seg) && <button className="btn btn-ghost" onClick={() => setKnown((k) => [...k, current.seg])}>Mark known</button>}
        {current && known.includes(current.seg) && <span className="small muted">Marked as known. Progress is saved on this device for this pair.</span>}
      </div>
    </section>
  );
}
