import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brand, LogoMark } from '@/components/brand';

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_0.95fr]">
      <aside className="relative hidden overflow-hidden border-r border-white/10 bg-ink-900 p-10 lg:flex lg:flex-col">
        <div className="hero-grid absolute inset-0 opacity-70" />
        <div className="relative z-10">
          <Brand />
        </div>
        <div className="relative z-10 mt-auto max-w-lg">
          <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-mint-400/10 text-mint-300">
            <LogoMark className="h-10 w-10" />
          </div>
          <p className="font-display text-3xl font-semibold leading-tight tracking-tight text-white">
            “I used to spend two days editing a single video. Now I download it
            five minutes after writing the idea.”
          </p>
          <p className="mt-5 text-sm text-white/45">
            — Entrepreneur, Kariakoo
          </p>
          <div className="mt-10 grid grid-cols-3 gap-4 border-t border-white/10 pt-6">
            {[
              ['1080×1920', 'Vertical HD'],
              ['sw-TZ', 'Swahili'],
              ['3', 'Social'],
            ].map(([value, label]) => (
              <div key={label}>
                <p className="font-display text-xl font-semibold text-mint-200">{value}</p>
                <p className="text-[11px] uppercase tracking-wider text-white/35">{label}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="relative z-10 mt-10 text-xs text-white/25">
          © {new Date().getFullYear()} Tangazo AI · Dar es Salaam
        </p>
      </aside>

      <main className="flex min-h-screen flex-col bg-ink-950">
        <div className="flex items-center justify-between p-5 lg:hidden">
          <Brand />
          <Link href="/" className="text-xs text-white/45 hover:text-white">
            Home
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-10">
          <div className="w-full max-w-md">
            <div className="mb-8">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mint-300">
                Tangazo AI
              </p>
              <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-white">
                {title}
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-white/45">{subtitle}</p>
            </div>
            {children}
            <div className="mt-6 text-center text-sm text-white/45">{footer}</div>
          </div>
        </div>
      </main>
    </div>
  );
}
