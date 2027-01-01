/** Split imported text into aligned segments. Paragraphs first, then sentences. */

export function splitSegments(text: string): string[] {
  const cleaned = text.replace(/\r\n?/g, '\n').trim();
  if (!cleaned) return [];
  const paragraphs = cleaned.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of paragraphs) {
    // Keep short headings or lines whole. Split long paragraphs on sentence ends.
    if (p.length <= 220) { out.push(p); continue; }
    const sentences = p.match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g) ?? [p];
    let buf = '';
    for (const sRaw of sentences) {
      const s = sRaw.trim();
      if (!s) continue;
      if ((buf + ' ' + s).trim().length > 400 && buf) { out.push(buf.trim()); buf = s; }
      else buf = (buf + ' ' + s).trim();
    }
    if (buf) out.push(buf);
  }
  return out.flatMap((seg) => chunkLong(seg));
}

/** MyMemory accepts at most 500 bytes per request. Chunk anything longer. */
export function chunkLong(text: string, max = 420): string[] {
  if (new TextEncoder().encode(text).length <= max) return [text];
  const words = text.split(/\s+/);
  const parts: string[] = [];
  let buf = '';
  for (const w of words) {
    if ((buf + ' ' + w).trim().length > max && buf) { parts.push(buf); buf = w; }
    else buf = (buf + ' ' + w).trim();
  }
  if (buf) parts.push(buf);
  return parts;
}

const STOP: Record<string, string[]> = {
  en: [' the ', ' and ', ' is ', ' are ', ' you ', 'hello', 'welcome'],
  af: [' die ', ' en ', ' van ', ' jy ', 'Hallo', 'welkom'],
  zu: [' ngi ', ' ku ', ' na ', 'ba ', 'Sawubona', 'ukwamukela'],
  xh: [' ndi ', ' ku ', ' na ', 'ba ', 'Molo', 'usuku'],
  st: [' ke ', ' ya ', ' na ', 'o ', 'Dumela', 'lokela'],
  tn: [' ke ', ' ya ', ' na ', 'o ', 'Dumela', 'lokela'],
  fr: [' le ', ' et ', ' est ', ' vous ', 'Bonjour'],
  es: [' el ', ' y ', ' es ', ' hola ', 'Hola'],
  pt: [' o ', ' e ', ' é ', ' olá ', 'Olá'],
  de: [' und ', ' ist ', 'Sie ', 'Hallo'],
  sw: [' na ', ' ya ', ' ni ', 'Habari', 'karibu'],
};

export function detectLanguage(text: string): string {
  const sample = ' ' + text.slice(0, 4000).toLowerCase().replace(/\s+/g, ' ') + ' ';
  // Script checks first.
  if (/[\u1200-\u137F]/.test(text)) return 'am';
  if (/[\u4E00-\u9FFF]/.test(text)) return 'zh-CN';
  if (/[\u3040-\u30FF]/.test(text)) return 'ja';
  if (/[\uAC00-\uD7AF]/.test(text)) return 'ko';
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  if (/[\u0400-\u04FF]/.test(text)) return 'ru';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  let best = 'en';
  let bestScore = -1;
  for (const [code, words] of Object.entries(STOP)) {
    let score = 0;
    for (const w of words) if (sample.includes(w.toLowerCase())) score += 1;
    if (score > bestScore) { bestScore = score; best = code; }
  }
  return best;
}

export function hashKey(s: string): string {
  let h1 = 5381;
  let h2 = 52711;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = ((h1 << 5) + h1) ^ c;
    h2 = ((h2 << 5) + h2) ^ c;
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}
