import { langByIso } from './languages';

export interface GridData {
  sourceLang: string;
  targets: string[];
  segments: string[];
  // results[target][segmentIndex]
  results: Record<string, string[]>;
  includeSource: boolean;
}

function columns(g: GridData): { code: string; label: string }[] {
  const cols = g.targets.map((t) => ({ code: t, label: `${langByIso(t).name} (${t})` }));
  return g.includeSource ? [{ code: g.sourceLang, label: `${langByIso(g.sourceLang).name} (${g.sourceLang})` }, ...cols] : cols;
}

function cell(g: GridData, code: string, i: number): string {
  return code === g.sourceLang && g.includeSource ? g.segments[i] ?? '' : g.results[code]?.[i] ?? '';
}

export function toTxt(g: GridData): string {
  const cols = columns(g);
  const lines: string[] = [cols.map((c) => c.label).join('\t')];
  g.segments.forEach((_, i) => lines.push(cols.map((c) => cell(g, c.code, i).replace(/\s+/g, ' ')).join('\t')));
  return lines.join('\n');
}

export function toCsv(g: GridData): string {
  const cols = columns(g);
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = [cols.map((c) => esc(c.label)).join(',')];
  g.segments.forEach((_, i) => lines.push(cols.map((c) => esc(cell(g, c.code, i))).join(',')));
  return lines.join('\n');
}

export function toMd(g: GridData): string {
  const cols = columns(g);
  const head = `| ${cols.map((c) => c.label).join(' | ')} |`;
  const sep = `| ${cols.map(() => '---').join(' | ')} |`;
  const rows = g.segments.map((_, i) => `| ${cols.map((c) => cell(g, c.code, i).replace(/\|/g, '\\|')).join(' | ')} |`);
  return [head, sep, ...rows].join('\n');
}

export function download(name: string, text: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function stripTimedText(raw: string, fileName: string): string {
  // SRT and VTT imports keep the spoken lines and drop cues and timestamps.
  if (/\.(srt|vtt)$/i.test(fileName)) {
    return raw
      .split(/\r?\n/)
      .filter((line) => !/^\d+$/.test(line.trim()) && !line.includes('-->') && !/^WEBVTT/i.test(line.trim()))
      .join('\n');
  }
  if (/\.csv$/i.test(fileName)) {
    return raw.split(/\r?\n/).map((line) => line.split(',').map((c) => c.trim()).join(' ')).join('\n');
  }
  return raw;
}
