/**
 * ACNA Translate mark: three text columns side by side.
 * Each column is one language on the same page. Copper, cream and teal
 * dots mark the source and the live translated signal.
 */
export default function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="ACNA Translate logo: three columns of text side by side" className="shrink-0">
      <rect x="1" y="1" width="46" height="46" rx="9" fill="var(--surface-2)" stroke="var(--line)" strokeWidth="1.5" />
      <rect x="9" y="10" width="8" height="28" rx="1.8" fill="none" stroke="var(--ink)" strokeWidth="2" />
      <rect x="20" y="10" width="8" height="28" rx="1.8" fill="none" stroke="var(--gold)" strokeWidth="2" />
      <rect x="31" y="10" width="8" height="28" rx="1.8" fill="none" stroke="var(--signal)" strokeWidth="2" />
      <circle cx="13" cy="14.5" r="1.7" fill="var(--gold)" />
      <circle cx="24" cy="14.5" r="1.7" fill="var(--ink)" />
      <circle cx="35" cy="14.5" r="1.7" fill="var(--signal)" />
      <path d="M11.5 21h3M11.5 26h3M11.5 31h3" stroke="var(--ink)" strokeWidth="1.6" strokeLinecap="round" opacity="0.75" />
      <path d="M22.5 21h3M22.5 26h3M22.5 31h3" stroke="var(--gold)" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
      <path d="M33.5 21h3M33.5 26h3M33.5 31h3" stroke="var(--signal)" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
    </svg>
  );
}
