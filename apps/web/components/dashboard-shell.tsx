'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Brand, LogoMark } from '@/components/brand';
import { Button, Spinner } from '@/components/ui';
import { useAuth } from '@/components/auth-provider';
import { cn } from '@/lib/api';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: 'grid' },
  { href: '/dashboard/studio', label: 'Studio', icon: 'spark' },
  { href: '/dashboard/library', label: 'My videos', icon: 'play' },
  { href: '/dashboard/social', label: 'Social', icon: 'share' },
  { href: '/dashboard/schedules', label: 'Schedules', icon: 'clock' },
  { href: '/dashboard/credits', label: 'Credits', icon: 'coin' },
];

function Icon({ name, className = 'h-5 w-5' }: { name: string; className?: string }) {
  const common = {
    className,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  switch (name) {
    case 'grid':
      return (
        <svg {...common}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case 'spark':
      return (
        <svg {...common}>
          <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
          <path d="M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16z" />
        </svg>
      );
    case 'play':
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <path d="M10 9.5l5 2.5-5 2.5v-5z" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'share':
      return (
        <svg {...common}>
          <circle cx="6" cy="12" r="2.5" />
          <circle cx="18" cy="6" r="2.5" />
          <circle cx="18" cy="18" r="2.5" />
          <path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6" />
        </svg>
      );
    case 'clock':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case 'coin':
      return (
        <svg {...common}>
          <ellipse cx="12" cy="6" rx="7" ry="3" />
          <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
          <path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
        </svg>
      );
    case 'logout':
      return (
        <svg {...common}>
          <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" />
          <path d="M16 17l5-5-5-5M21 12H9" />
        </svg>
      );
    case 'menu':
      return (
        <svg {...common}>
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      );
    case 'close':
      return (
        <svg {...common}>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      );
    default:
      return null;
  }
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { user } = useAuth();

  return (
    <div className="flex h-full flex-col">
      <div className="px-6 py-6">
        <Brand />
      </div>

      <nav className="flex-1 space-y-1 px-3">
        {NAV.map((item) => {
          const active =
            pathname === item.href ||
            (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`));
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={cn(
                'flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition',
                active
                  ? 'bg-mint-400/10 text-mint-200'
                  : 'text-white/55 hover:bg-white/5 hover:text-white',
              )}
            >
              <Icon name={item.icon} className={cn('h-5 w-5', active && 'text-mint-300')} />
              {item.label}
              {active ? (
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-mint-300" />
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="p-4">
        <div className="rounded-3xl border border-mint-400/15 bg-gradient-to-br from-mint-400/10 to-sun-400/5 p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-mint-300/80">
            Credits balance
          </p>
          <p className="mt-2 font-display text-2xl font-semibold text-white">
            {user?.credits.toLocaleString() ?? '—'}
          </p>
          <p className="mt-1 text-xs text-white/40">
            One 1-minute video = 10 credits
          </p>
          <Link href="/dashboard/credits" onClick={onNavigate}>
            <Button size="sm" className="mt-4 w-full">
              Buy credits
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

export function DashboardShell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <LogoMark className="h-12 w-12 animate-pulse" />
          <div className="flex items-center gap-2 text-sm text-white/45">
            <Spinner className="h-4 w-4" /> Loading account...
          </div>
        </div>
      </div>
    );
  }

  const title =
    NAV.find(
      (item) =>
        pathname === item.href ||
        (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`)),
    )?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 border-r border-white/10 bg-ink-900/80 backdrop-blur-xl lg:block">
        <SidebarContent />
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-80 max-w-[85vw] border-r border-white/10 bg-ink-900">
            <div className="absolute right-3 top-4">
              <button
                className="rounded-xl p-2 text-white/50 hover:bg-white/10 hover:text-white"
                onClick={() => setMobileOpen(false)}
                aria-label="Close menu"
              >
                <Icon name="close" />
              </button>
            </div>
            <SidebarContent onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-72">
        <header className="sticky top-0 z-20 border-b border-white/10 bg-ink-950/70 backdrop-blur-xl">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button
              className="rounded-xl p-2 text-white/60 hover:bg-white/10 hover:text-white lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <Icon name="menu" />
            </button>
            <h1 className="font-display text-lg font-semibold text-white">{title}</h1>
            <div className="ml-auto flex items-center gap-2 sm:gap-3">
              <Link
                href="/dashboard/credits"
                className="hidden items-center gap-2 rounded-full border border-mint-400/20 bg-mint-400/10 px-3 py-1.5 text-xs font-semibold text-mint-200 sm:flex"
              >
                <Icon name="coin" className="h-4 w-4" />
                {user.credits.toLocaleString()} credits
              </Link>
              <div className="hidden text-right sm:block">
                <p className="text-xs font-medium text-white/80">
                  {user.name || user.email.split('@')[0]}
                </p>
                <p className="text-[11px] text-white/35">{user.email}</p>
              </div>
              <button
                onClick={() => void logout()}
                className="rounded-xl p-2 text-white/45 transition hover:bg-white/10 hover:text-white"
                title="Sign out"
                aria-label="Sign out"
              >
                <Icon name="logout" />
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
