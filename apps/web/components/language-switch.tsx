'use client';

import { usePathname } from 'next/navigation';

export function LanguageSwitch() {
  const pathname = usePathname() || '/';
  const href = `https://sw.studio.sharuma.com${pathname === '/' ? '/' : pathname}`;

  return (
    <a
      href={href}
      className="fixed bottom-4 left-4 z-[60] inline-flex items-center gap-2 rounded-full border border-mint-400/30 bg-ink-900/90 px-3.5 py-2 text-xs font-semibold text-mint-200 shadow-xl backdrop-blur transition hover:border-mint-300/60 hover:text-white"
      title="Badilisha lugha / Switch language"
      aria-label="Switch to Swahili"
    >
      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-mint-400/20 text-[9px] text-mint-200">
        SW
      </span>
      Kiswahili
    </a>
  );
}
