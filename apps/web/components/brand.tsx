import Link from 'next/link';

export function LogoMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-2xl bg-gradient-to-br from-mint-300 via-mint-400 to-sun-400 text-ink-950 shadow-glow ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2">
        <path d="M5 6.5h14M12 6.5V19" strokeLinecap="round" />
        <path d="M7.5 19h9" strokeLinecap="round" opacity="0.55" />
      </svg>
    </span>
  );
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="group inline-flex items-center gap-3">
      <LogoMark />
      {!compact ? (
        <span className="font-display text-lg font-semibold tracking-tight text-white">
          Tangazo<span className="text-mint-300">AI</span>
        </span>
      ) : null}
    </Link>
  );
}
