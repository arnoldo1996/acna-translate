/**
 * ACNA Translate mark: the family A formed by two text columns.
 * Copper is the source hand, teal is the live translated signal.
 */
export default function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="ACNA Translate logo: the letter A made from two columns of text" className="shrink-0">
      <rect x="1" y="1" width="46" height="46" rx="9" fill="var(--surface-2)" stroke="var(--line)" strokeWidth="1.5" />
      <path d="M24 7 36 41M24 7 12 41" fill="none" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
      <path d="M17.5 30h13" stroke="var(--line-strong)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M19 17h4M25 20h4M20 24h3" stroke="var(--gold)" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="28.5" cy="17" r="2.6" fill="var(--signal)" />
      <circle cx="24" cy="10.5" r="2.8" fill="var(--gold)" />
    </svg>
  );
}
