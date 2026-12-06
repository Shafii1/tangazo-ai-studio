import Link from 'next/link';
import { Brand, LogoMark } from '@/components/brand';

const packs = [
  { name: 'Starter', credits: 100, price: '10,000', note: '~10 one-minute videos' },
  { name: 'Creator', credits: 300, price: '25,000', note: '~30 one-minute videos', popular: true },
  { name: 'Studio', credits: 1000, price: '75,000', note: '~100 one-minute videos' },
  { name: 'Agency', credits: 5000, price: '300,000', note: 'For agencies and larger businesses' },
];

function Icon({ name, className = 'h-5 w-5' }: { name: string; className?: string }) {
  const common = {
    className,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  switch (name) {
    case 'avatar':
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21a8 8 0 0116 0" />
        </svg>
      );
    case 'voice':
      return (
        <svg {...common}>
          <path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2" />
        </svg>
      );
    case 'screen':
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M8 20h8M12 16v4" />
        </svg>
      );
    case 'captions':
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <path d="M7 11h4M7 15h8M15 11h2" />
        </svg>
      );
    case 'rocket':
      return (
        <svg {...common}>
          <path d="M14 4c3 0 6 3 6 6-2.5 5-8 8-12 8l-2 2-2-2 2-2c0-4 3-9.5 8-12z" />
          <circle cx="15.5" cy="8.5" r="1.5" />
          <path d="M6 18l-2 2" />
        </svg>
      );
    case 'coins':
      return (
        <svg {...common}>
          <ellipse cx="12" cy="6" rx="7" ry="3" />
          <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
          <path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
        </svg>
      );
    case 'check':
      return (
        <svg {...common}>
          <path d="M5 12l4 4L19 6" />
        </svg>
      );
    case 'play':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M10 8.5l6 3.5-6 3.5v-7z" fill="currentColor" stroke="none" />
        </svg>
      );
    default:
      return null;
  }
}

const features = [
  {
    icon: 'avatar',
    title: 'One master avatar',
    body: 'Upload one good photo of your spokesperson. Every video uses the same face — your brand stays consistent.',
  },
  {
    icon: 'voice',
    title: 'Tanzanian Swahili',
    body: 'Daudi and Rehema voices (sw-TZ) that sound like a real person, not a robot. Technical terms stay in English.',
  },
  {
    icon: 'screen',
    title: 'App screen demos',
    body: 'Record your dashboard for 15–20 seconds. We will place it in a 9:16 video with an avatar explaining the benefits.',
  },
  {
    icon: 'captions',
    title: 'Captions that stick',
    body: 'Whisper transcribes every word in Swahili, then we lay them out in TikTok style: yellow, bold, outlined.',
  },
  {
    icon: 'rocket',
    title: 'Autopilot',
    body: 'Connect TikTok, Instagram Reels and Facebook Page. Choose a time, and we will create and post every day.',
  },
  {
    icon: 'coins',
    title: 'Pay-as-you-go',
    body: 'No monthly fees. Buy credits with M-Pesa, Tigo Pesa or Airtel Money; use them as you need.',
  },
];

const steps = [
  { number: '01', title: 'Upload avatar and screen', body: 'One photo of your spokesperson plus a screen recording of your app.' },
  { number: '02', title: 'Write your idea', body: 'A short description of your business, product, or the story you want to tell.' },
  { number: '03', title: 'AI creates it', body: 'Script, voice, lip-sync, captions and a 1080×1920 frame.' },
  { number: '04', title: 'Download or post', body: 'Download the MP4 directly, or send it to TikTok/IG/FB in one click.' },
];

const modes = [
  { tag: '1 minute', title: 'Quick ad', body: 'Hook, problem, solution, CTA. Ready for the feed and Reels.' },
  { tag: 'App demo', title: 'Mobile (9:16)', body: 'Screen recording in a phone frame plus a small PiP avatar.' },
  { tag: 'App demo', title: 'Desktop (16:9)', body: 'The top 60% is your screen; the bottom 40% is the spokesperson.' },
  { tag: '5 minutes', title: 'Story / episode', body: 'Five one-minute scenes combined into a single story.' },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen overflow-x-hidden">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-ink-950/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Brand />
          <nav className="hidden items-center gap-8 text-sm text-white/55 md:flex">
            <a href="#features" className="transition hover:text-white">Features</a>
            <a href="#how" className="transition hover:text-white">How it works</a>
            <a href="#pricing" className="transition hover:text-white">Pricing</a>
            <a href="#faq" className="transition hover:text-white">FAQ</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="hidden rounded-2xl px-4 py-2 text-sm font-medium text-white/65 transition hover:bg-white/10 hover:text-white sm:block"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="rounded-2xl bg-mint-400 px-4 py-2 text-sm font-semibold text-ink-950 transition hover:bg-mint-300"
            >
              Start free
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative isolate overflow-hidden px-4 pb-20 pt-16 sm:px-6 lg:px-8 lg:pb-28 lg:pt-24">
          <div className="hero-grid absolute inset-0 -z-10" />
          <div className="mx-auto grid w-full max-w-7xl items-center gap-14 lg:grid-cols-[1.05fr_0.95fr]">
            <div>
              <h1 className="mt-0 font-display text-4xl font-semibold leading-[1.05] tracking-tight text-white sm:text-6xl lg:text-7xl">
                Videos that sell,
                <br />
                <span className="bg-gradient-to-r from-mint-200 via-mint-300 to-sun-300 bg-clip-text text-transparent">
                  in Swahili.
                </span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/55">
                Tangazo AI turns one photo of your spokesperson and a short idea
                into a 1080×1920 ad video — script, voice, lip-sync and captions
                — ready for TikTok, Instagram and Facebook.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link
                  href="/register"
                  className="inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-mint-400 px-7 text-base font-semibold text-ink-950 transition hover:bg-mint-300"
                >
                  Create your first video
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </Link>
                <a
                  href="#how"
                  className="inline-flex h-14 items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-7 text-base font-semibold text-white transition hover:bg-white/10"
                >
                  <Icon name="play" className="h-5 w-5" />
                  See how it works
                </a>
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-white/40">
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="check" className="h-4 w-4 text-mint-300" />
                  No monthly fees
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="check" className="h-4 w-4 text-mint-300" />
                  Direct MP4 download
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="check" className="h-4 w-4 text-mint-300" />
                  M-Pesa · Tigo Pesa · Airtel Money
                </span>
              </div>
            </div>

            <div className="relative mx-auto w-full max-w-md">
              <div className="absolute -left-6 top-16 hidden animate-float rounded-2xl border border-white/10 bg-ink-800/90 p-3 shadow-xl backdrop-blur sm:block">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-mint-400/15 text-mint-300">
                    <Icon name="voice" className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-white/35">Voice</p>
                    <p className="text-xs font-semibold text-white">sw-TZ-Daudi</p>
                  </div>
                </div>
              </div>
              <div className="absolute -right-4 bottom-20 z-20 hidden animate-float rounded-2xl border border-white/10 bg-ink-800/90 p-3 shadow-xl backdrop-blur [animation-delay:1.5s] sm:block">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sun-400/15 text-sun-300">
                    <Icon name="rocket" className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-white/35">Autopilot</p>
                    <p className="text-xs font-semibold text-white">Every day at 10:00</p>
                  </div>
                </div>
              </div>

              <div className="relative mx-auto w-[290px] rounded-[3rem] border-[7px] border-white/10 bg-ink-900 p-2 shadow-2xl sm:w-[320px]">
                <div className="absolute left-1/2 top-2.5 h-1.5 w-20 -translate-x-1/2 rounded-full bg-white/15" />
                <div className="relative aspect-[9/19] overflow-hidden rounded-[2.4rem] bg-gradient-to-b from-ink-600 via-ink-800 to-ink-950">
                  <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-mint-400/20 to-transparent" />
                  <div className="absolute inset-x-4 top-10 flex items-center justify-between text-[10px] text-white/60">
                    <span className="font-semibold">Tangazo AI</span>
                    <span className="rounded-full bg-black/30 px-2 py-0.5">9:16</span>
                  </div>
                  <div className="absolute left-1/2 top-20 -translate-x-1/2">
                    <div className="relative h-28 w-28 rounded-full border-2 border-mint-300/30 bg-gradient-to-br from-sun-300/80 via-mint-300/70 to-ink-600 p-1">
                      <div className="flex h-full w-full items-center justify-center rounded-full bg-ink-800 text-3xl">
                        <span className="bg-gradient-to-br from-mint-200 to-sun-200 bg-clip-text font-display font-bold text-transparent">
                          D
                        </span>
                      </div>
                      <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-ink-900 bg-mint-400 text-ink-950">
                        <Icon name="voice" className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </div>
                  <div className="absolute inset-x-4 top-56 rounded-2xl border border-white/10 bg-black/30 p-3 backdrop-blur-sm">
                    <p className="text-[11px] leading-relaxed text-white/80">
                      “Duka lako linaweza kuuza zaidi bila kuajiri mtu wa ziada.
                      Tazama hii...”
                    </p>
                    <div className="mt-2 flex items-end gap-0.5">
                      {[10, 16, 8, 20, 13, 24, 11, 18, 9, 21, 14, 7].map((height, index) => (
                        <span
                          key={index}
                          className="w-1 rounded-full bg-mint-300/70"
                          style={{ height }}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="absolute inset-x-4 bottom-16 rounded-xl bg-black/55 px-3 py-2 text-center backdrop-blur">
                    <p className="text-[11px] font-bold leading-snug text-sun-300">
                      ANZA LEO. BIASHARA YAKO INAWEZA KUKUA.
                    </p>
                  </div>
                  <div className="absolute inset-x-4 bottom-5 flex items-center justify-between text-[10px] text-white/45">
                    <span>0:42 / 1:00</span>
                    <span className="rounded-full bg-white/10 px-2 py-0.5">1080p</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Social proof */}
        <section className="border-y border-white/10 bg-white/[0.02] py-6">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-10 gap-y-4 px-4 text-xs font-medium uppercase tracking-[0.2em] text-white/30 sm:px-6 lg:px-8">
            <span>TikTok</span>
            <span>Instagram Reels</span>
            <span>Facebook Pages</span>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
          <div className="mx-auto w-full max-w-7xl">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mint-300">
                Everything in one place
              </p>
              <h2 className="section-title mt-3">
                A complete video studio, <span className="text-white/45">without a production team.</span>
              </h2>
              <p className="muted mt-4">
                From script to post, every step is built for small businesses and
                creators in Tanzania.
              </p>
            </div>

            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature) => (
                <div key={feature.title} className="card card-hover p-6">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-mint-400/10 text-mint-300">
                    <Icon name={feature.icon} />
                  </span>
                  <h3 className="mt-5 text-base font-semibold text-white">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/50">{feature.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="border-y border-white/10 bg-white/[0.02] px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
          <div className="mx-auto grid w-full max-w-7xl gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mint-300">
                Four steps
              </p>
              <h2 className="section-title mt-3">From idea to published video.</h2>
              <p className="muted mt-4 max-w-lg">
                No camera, no studio, no editor. You provide the brief; the system
                does the heavy lifting.
              </p>
              <div className="mt-8 rounded-3xl border border-mint-400/15 bg-mint-400/5 p-5">
                <p className="text-sm font-semibold text-mint-200">Quick example</p>
                <p className="mt-2 text-sm leading-relaxed text-white/55">
                  “Advertise our POS app to the women selling vegetables in
                  Kariakoo. A 1-minute video, Rehema&apos;s voice, a screen
                  recording of the dashboard.”
                </p>
              </div>
            </div>
            <div className="space-y-3">
              {steps.map((step) => (
                <div key={step.number} className="card flex gap-5 p-5">
                  <span className="font-display text-2xl font-semibold text-mint-300/50">
                    {step.number}
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-white">{step.title}</h3>
                    <p className="mt-1 text-sm text-white/45">{step.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Modes */}
        <section className="px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
          <div className="mx-auto w-full max-w-7xl">
            <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mint-300">
                  Video modes
                </p>
                <h2 className="section-title mt-3">Choose the look that fits your product.</h2>
              </div>
              <p className="muted max-w-sm">
                Each mode uses a different layout, captions and pacing — not one
                repeated template.
              </p>
            </div>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {modes.map((mode) => (
                <div key={`${mode.tag}-${mode.title}`} className="card card-hover overflow-hidden">
                  <div className="relative flex h-36 items-center justify-center border-b border-white/10 bg-gradient-to-br from-mint-400/10 via-transparent to-sun-400/5">
                    <div className="flex h-20 w-12 items-center justify-center rounded-xl border border-white/15 bg-ink-900/70">
                      <span className="text-[9px] text-white/40">9:16</span>
                    </div>
                  </div>
                  <div className="p-5">
                    <span className="pill border-mint-400/20 bg-mint-400/10 text-mint-200">
                      {mode.tag}
                    </span>
                    <h3 className="mt-3 text-sm font-semibold text-white">{mode.title}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-white/45">{mode.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="border-y border-white/10 bg-white/[0.02] px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
          <div className="mx-auto w-full max-w-7xl">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mint-300">
                Simple pricing
              </p>
              <h2 className="section-title mt-3">Buy credits. Use them as you need.</h2>
              <p className="muted mt-4">
                No subscription, no monthly fees, no contract. Credits stay in
                your account.
              </p>
            </div>
            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {packs.map((pack) => (
                <div
                  key={pack.name}
                  className={`card relative p-6 ${
                    pack.popular ? 'border-mint-400/40 bg-mint-400/[0.06]' : ''
                  }`}
                >
                  {pack.popular ? (
                    <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-sun-400 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-ink-950">
                      Popular
                    </span>
                  ) : null}
                  <p className="text-sm font-semibold text-white">{pack.name}</p>
                  <p className="mt-4 font-display text-3xl font-semibold text-white">
                    {pack.credits.toLocaleString()}
                    <span className="ml-1 text-sm font-normal text-white/40">credits</span>
                  </p>
                  <p className="mt-1 text-sm text-white/45">TZS {pack.price}</p>
                  <p className="mt-4 text-xs text-white/35">{pack.note}</p>
                  <Link
                    href="/register"
                    className={`mt-6 flex h-10 items-center justify-center rounded-xl text-sm font-semibold transition ${
                      pack.popular
                        ? 'bg-mint-400 text-ink-950 hover:bg-mint-300'
                        : 'border border-white/10 bg-white/5 text-white hover:bg-white/10'
                    }`}
                  >
                    Get started
                  </Link>
                </div>
              ))}
            </div>
            <p className="mt-6 text-center text-xs text-white/30">
              1-minute video = 10 credits · App demo = 12 credits · 5-minute story = 60 credits
            </p>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
          <div className="mx-auto grid w-full max-w-7xl gap-10 lg:grid-cols-[0.8fr_1.2fr]">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mint-300">FAQ</p>
              <h2 className="section-title mt-3">Questions customers ask.</h2>
              <p className="muted mt-4">
                If you don&apos;t see your answer, contact us on WhatsApp after
                signing up.
              </p>
            </div>
            <div className="space-y-3">
              {[
                {
                  q: 'Can I use anyone\'s avatar?',
                  a: 'You must have that person\'s permission. For safety, we block impersonation of public figures or people without consent. For companies, use the avatar of your official spokesperson.',
                },
                {
                  q: 'How long are my videos stored?',
                  a: 'Videos are stored for 14 days by default. Download your copy early; you can extend the time on higher plans.',
                },
                {
                  q: 'Can I post to TikTok, Instagram and Facebook?',
                  a: 'Yes. Connect your accounts via OAuth, then choose “Post Now” or set a daily schedule. Autopilot uses a few credits per post.',
                },
                {
                  q: 'How do I pay?',
                  a: 'Via M-Pesa, Tigo Pesa, Airtel Money or card. We use Selcom/Flutterwave; you do not need a foreign bank account.',
                },
                {
                  q: 'Is the voice real Swahili?',
                  a: 'We use Microsoft sw-TZ voices (Daudi and Rehema) with scripts written in Tanzanian Swahili. You can choose the voice for each video.',
                },
              ].map((item) => (
                <details
                  key={item.q}
                  className="group rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium text-white">
                    {item.q}
                    <span className="text-white/30 transition group-open:rotate-45">+</span>
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-white/45">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="px-4 pb-20 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-7xl overflow-hidden rounded-[2.5rem] border border-mint-400/20 bg-gradient-to-br from-mint-400/15 via-ink-800 to-ink-900 p-8 sm:p-12 lg:p-16">
            <div className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <div className="flex items-center gap-3">
                  <LogoMark className="h-10 w-10" />
                  <span className="text-sm font-medium text-mint-200">Tangazo AI</span>
                </div>
                <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                  Your first video is only a few minutes away.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-white/50">
                  Sign up for free, upload an avatar, and use 30 starter credits.
                  No bank card required.
                </p>
              </div>
              <Link
                href="/register"
                className="inline-flex h-14 shrink-0 items-center justify-center rounded-2xl bg-mint-400 px-8 text-base font-semibold text-ink-950 transition hover:bg-mint-300"
              >
                Start free today
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 py-8">
        <div className="mx-auto flex w-full max-w-7xl flex-col items-center justify-between gap-4 px-4 text-xs text-white/35 sm:flex-row sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <LogoMark className="h-7 w-7" />
            <span>© {new Date().getFullYear()} Tangazo AI. Dar es Salaam, Tanzania.</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/login" className="hover:text-white">Sign in</Link>
            <Link href="/register" className="hover:text-white">Sign up</Link>
            <a href="mailto:support@tangazo.co.tz" className="hover:text-white">Support</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
