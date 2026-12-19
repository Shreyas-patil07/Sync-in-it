// SPDX-License-Identifier: Apache-2.0
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';

const BrowserRoom = lazy(() => import('./browser/BeatSyncRoom'));

const REPO = 'https://github.com/Shreyas-patil07/Sync-in-it';
const ANDROID_DOWNLOAD = REPO + '/releases/download/native-android-v0.4/app-release.apk';
const LITE_DOC = REPO + '/blob/main/docs/Lite.md';
const MOBILE_DOC = REPO + '/blob/main/docs/future/Native_Android_iOS_Apps.md';
const DIRECTION_DOC = REPO + '/blob/main/docs/00_Project_Direction.md';

type Page = 'home' | 'lite' | 'legacy' | 'not-found';
type NavigablePage = Exclude<Page, 'not-found'>;

const SITE_URL = 'https://syncmp3.vercel.app';
const SOCIAL_IMAGE = `${SITE_URL}/images/og-preview.jpg`;

const PAGE_METADATA: Record<Page, {
  title: string;
  description: string;
  robots: string;
  canonicalPath: string | null;
}> = {
  home: {
    title: 'Listen to Music Together Across Devices | Sync In It',
    description: 'Create a shared listening room with Sync In It. Upload one audio track, invite friends, and play it locally across multiple devices with synchronized browser controls.',
    robots: 'index, follow, max-image-preview:large',
    canonicalPath: '/',
  },
  lite: {
    title: 'Sync In It Lite — Shared Listening Rooms in Your Browser',
    description: 'Open Sync In It Lite to create or join a shared listening room and control local playback across connected devices.',
    robots: 'noindex, follow',
    canonicalPath: '/lite',
  },
  legacy: {
    title: 'Legacy Android Downloads | Sync In It',
    description: 'Information about legacy Sync In It Android builds and the current product direction.',
    robots: 'noindex, follow',
    canonicalPath: '/downloads',
  },
  'not-found': {
    title: 'Page Not Found | Sync In It',
    description: 'The requested Sync In It page could not be found.',
    robots: 'noindex, follow',
    canonicalPath: null,
  },
};

function setMeta(attribute: 'name' | 'property', key: string, content: string): void {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.content = content;
}

function applyPageMetadata(page: Page): void {
  const metadata = PAGE_METADATA[page];
  document.title = metadata.title;
  setMeta('name', 'description', metadata.description);
  setMeta('name', 'robots', metadata.robots);

  setMeta('property', 'og:site_name', 'Sync In It');
  setMeta('property', 'og:type', 'website');
  setMeta('property', 'og:title', metadata.title);
  setMeta('property', 'og:description', metadata.description);
  setMeta('property', 'og:url', `${SITE_URL}${metadata.canonicalPath ?? window.location.pathname}`);
  setMeta('property', 'og:image', SOCIAL_IMAGE);
  setMeta('property', 'og:image:alt', 'Sync In It — listen to music together across devices');

  setMeta('name', 'twitter:card', 'summary_large_image');
  setMeta('name', 'twitter:title', metadata.title);
  setMeta('name', 'twitter:description', metadata.description);
  setMeta('name', 'twitter:image', SOCIAL_IMAGE);

  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (metadata.canonicalPath) {
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = `${SITE_URL}${metadata.canonicalPath}`;
  } else {
    canonical?.remove();
  }
}

function resolvePage(): Page {
  if (typeof window === 'undefined') return 'home';
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  if (path === '/') return 'home';
  if (path === '/browser') {
    window.history.replaceState({}, '', '/lite');
    return 'lite';
  }
  if (path === '/lite') return 'lite';
  if (path === '/downloads') return 'legacy';
  return 'not-found';
}

function usePage(): [Page, (page: NavigablePage) => void] {
  const [page, setPage] = useState<Page>(resolvePage);
  useEffect(() => {
    const onPopState = () => setPage(resolvePage());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const navigate = (next: NavigablePage) => {
    const path = next === 'lite' ? '/lite' : next === 'legacy' ? '/downloads' : '/';
    if (window.location.pathname !== path) window.history.pushState({}, '', path);
    setPage(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return [page, navigate];
}

function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return <svg className={diagonal ? "arrow-symbol arrow-diagonal" : "arrow-symbol"} aria-hidden="true" viewBox="0 0 20 20" fill="none">
    {diagonal
      ? <><path d="M5 15 15 5M6 5h9v9" /></>
      : <><path d="M3.5 10h12M10.5 5l5 5-5 5" /></>}
  </svg>;
}

function Brand({ compact = false }: { compact?: boolean }) {
  return <a className={compact ? 'brand brand-compact' : 'brand'} href="/" aria-label="Sync In It home">
    <img src="/images/sync_in_it.png" alt="" />
    <span>sync<span className="brand-accent">in</span>it</span>
  </a>;
}

type Theme = 'light' | 'dark';

function readInitialTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function Header({ page, navigate, theme, onThemeChange }: {
  page: Page;
  navigate: (page: NavigablePage) => void;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const switchTrackRef = useRef<HTMLSpanElement>(null);
  const switchThumbRef = useRef<HTMLSpanElement>(null);
  const switchDragRef = useRef<{
    pointerId: number;
    startX: number;
    startOffset: number;
    maxOffset: number;
    moved: boolean;
  } | null>(null);
  const suppressSwitchClickRef = useRef(false);

  const handleSwitchPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof Element) || !target.closest('.theme-switch-thumb')) return;

    const track = switchTrackRef.current;
    const thumb = switchThumbRef.current;
    if (!track || !thumb) return;

    const maxOffset = Math.max(0, track.clientWidth - thumb.offsetWidth);
    const startOffset = theme === 'dark' ? maxOffset : 0;
    switchDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startOffset,
      maxOffset,
      moved: false,
    };
    suppressSwitchClickRef.current = false;
    setDragOffset(startOffset);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleSwitchPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = switchDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const delta = event.clientX - drag.startX;
    if (Math.abs(delta) > 4) drag.moved = true;
    setDragOffset(Math.min(drag.maxOffset, Math.max(0, drag.startOffset + delta)));
  };

  const handleSwitchPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = switchDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const delta = event.clientX - drag.startX;
    const finalOffset = Math.min(drag.maxOffset, Math.max(0, drag.startOffset + delta));
    const didDrag = drag.moved || Math.abs(delta) > 4;
    switchDragRef.current = null;
    setDragOffset(null);

    if (didDrag) {
      suppressSwitchClickRef.current = true;
      const nextTheme: Theme = finalOffset >= drag.maxOffset / 2 ? 'dark' : 'light';
      onThemeChange(nextTheme);
    }

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleSwitchPointerCancel = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (switchDragRef.current?.pointerId !== event.pointerId) return;
    switchDragRef.current = null;
    setDragOffset(null);
    suppressSwitchClickRef.current = false;
  };

  const handleSwitchClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (suppressSwitchClickRef.current) {
      suppressSwitchClickRef.current = false;
      event.preventDefault();
      return;
    }
    onThemeChange(theme === 'light' ? 'dark' : 'light');
  };

  useEffect(() => {
    if (!menuOpen) return;

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    const closeOnOutsideClick = (event: PointerEvent) => {
      const navigation = document.getElementById('primary-navigation');
      if (navigation && event.target instanceof Node && !navigation.contains(event.target)) {
        setMenuOpen(false);
      }
    };

    window.addEventListener('keydown', closeOnEscape);
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => {
      window.removeEventListener('keydown', closeOnEscape);
      document.removeEventListener('pointerdown', closeOnOutsideClick);
    };
  }, [menuOpen]);

  const closeMenu = () => setMenuOpen(false);

  return <>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="site-header"><div className="brand-island"><Brand compact /></div></header>
    <button
      className={`theme-switch theme-switch-floating${dragOffset !== null ? ' is-dragging' : ''}`}
      type="button"
      role="switch"
      aria-checked={theme === 'dark'}
      aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
      title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
      style={dragOffset === null ? undefined : ({ '--theme-switch-offset': `${dragOffset}px` } as CSSProperties)}
      onPointerDown={handleSwitchPointerDown}
      onPointerMove={handleSwitchPointerMove}
      onPointerUp={handleSwitchPointerUp}
      onPointerCancel={handleSwitchPointerCancel}
      onClick={handleSwitchClick}
    >
      <span className="theme-switch-track" ref={switchTrackRef} aria-hidden="true">
        <span className="theme-switch-side-icon theme-switch-side-sun">
          <Sun size={15} strokeWidth={2} />
        </span>
        <span className="theme-switch-side-icon theme-switch-side-moon">
          <Moon size={15} strokeWidth={2} />
        </span>
        <span className="theme-switch-thumb" ref={switchThumbRef}>
          <span className="theme-switch-icon theme-switch-sun">
            <Sun size={15} strokeWidth={2} />
          </span>
          <span className="theme-switch-icon theme-switch-moon">
            <Moon size={15} strokeWidth={2} />
          </span>
          <span className="theme-switch-label-stack">
            <span className="theme-switch-label theme-switch-label-light">Light</span>
            <span className="theme-switch-label theme-switch-label-dark">Dark</span>
          </span>
        </span>
      </span>
    </button>
    <nav id="primary-navigation" className={`nav-links action-island${menuOpen ? ' is-open' : ''}`} aria-label="Primary navigation">
      <button
        className="nav-toggle"
        type="button"
        aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
        aria-expanded={menuOpen}
        aria-controls="primary-navigation-menu"
        onClick={() => setMenuOpen((open) => !open)}
      >
        <span />
        <span />
        <span />
      </button>
      <div id="primary-navigation-menu" className="nav-menu">
        <a href="/" onClick={(event) => { event.preventDefault(); closeMenu(); navigate('home'); }} aria-current={page === 'home' ? 'page' : undefined}>Overview</a>
        <a className="nav-browser" href="/lite" onClick={(event) => { event.preventDefault(); closeMenu(); navigate('lite'); }} aria-current={page === 'lite' ? 'page' : undefined}>Lite <Arrow /></a>
        <a className="nav-source" href={ANDROID_DOWNLOAD} onClick={closeMenu}>Download <span aria-hidden="true">↓</span></a>
      </div>
    </nav>
  </>;
}

function Hero({ navigate }: { navigate: (page: NavigablePage) => void }) {
  return <section className="hero" aria-labelledby="hero-title">
    <div className="hero-layout shell">
      <div className="hero-brand-lockup">
        <img src="/images/sync_in_it.png" alt="Sync In It logo" />
        <span>sync<span>in</span>it</span>
      </div>
      <div className="hero-copy">
        <h1 id="hero-title">Listen to music together.<br /><span className="hero-gradient">On every device.</span></h1>
        <p className="hero-lede">Start a room, upload a track and invite others to listen. Each device downloads and plays the track locally, with controls for the Host and Speakers.</p>
        <div className="hero-actions">
          <a className="button button-primary" href={ANDROID_DOWNLOAD}>Download <span aria-hidden="true">↓</span></a>
          <button className="button button-lite" onClick={() => navigate('lite')}>Open Lite <Arrow /></button>
        </div>
      </div>
    </div>
  </section>;
}

const capabilities = [
  { icon: '♫', tone: 'cyan', title: 'One shared audio source', text: 'The Host uploads the selected track once. Each room member downloads and decodes that same source locally.' },
  { icon: '◷', tone: 'violet', title: 'Room timing and readiness', text: 'Clients exchange clock probes, report decode readiness and schedule playback against a shared future server time.' },
  { icon: '⌘', tone: 'magenta', title: 'Per-device listening controls', text: 'Queue, seek, volume, timing nudge, spatial mix, chat and room permissions are managed in the browser.' },
];

function Capabilities() {
  return <section className="section highlights-section" id="capabilities">
    <div className="shell">
      <div className="section-heading" data-reveal>
        <h2>One track.<br /><span className="heading-gradient">Played on every device.</span></h2>
        <p>The Host uploads a track once. Everyone downloads it and plays it locally instead of receiving a live stream from the Host.</p>
      </div>
      <div className="highlight-grid">
        {capabilities.map((item, index) => <article className="highlight-card" data-reveal key={item.title}>
          <span className={`highlight-icon highlight-${item.tone}`} aria-hidden="true">{item.icon}</span>
          <span className="highlight-number">0{index + 1}</span>
          <h3>{item.title}</h3>
          <p>{item.text}</p>
        </article>)}
      </div>
    </div>
  </section>;
}

function Workstreams({ navigate }: { navigate: (page: NavigablePage) => void }) {
  return <section className="section milestones-section" id="workstreams">
    <div className="shell">
      <div className="section-heading" data-reveal>
        <h2>Available now.<br /><span className="heading-gradient">In development.</span></h2>
        <p>Lite and the Android app are available now. The iOS app is in development.</p>
      </div>
      <div className="milestone-grid">
        <article className="milestone-card" data-reveal>
          <div>
            <h3>Lite</h3>
            <b>Available now</b>
            <p>Browser rooms with shared audio, local playback and controls for each device.</p>
            <a className="inline-link" href="/lite" onClick={(event) => { event.preventDefault(); navigate('lite'); }}>Launch Lite <Arrow /></a>
          </div>
        </article>
        <article className="milestone-card" data-reveal>
          <div>
            <h3>Android + iOS</h3>
            <b>Android available · iOS in development</b>
            <p>The Android APK is available for Android 8.0 and newer. The iOS app is in development.</p>
            <a className="inline-link" href={ANDROID_DOWNLOAD}>Download Android <span aria-hidden="true">↓</span></a>
          </div>
        </article>
      </div>
    </div>
  </section>;
}

const questions = [
  { question: 'How do I play the same audio on multiple devices?', answer: 'Open Sync In It Lite, create a room, upload an audio track from the Host device, and invite others to join. Each connected browser downloads and decodes the shared audio locally.' },
  { question: 'How does Sync In It synchronize playback?', answer: 'Room clients exchange clock probes and schedule local playback against a shared server time. Browser and device audio-output paths can still vary, so we do not claim sample-accurate acoustic synchronization without physical-device measurements.' },
  { question: 'Does the Host stream audio to every listener?', answer: 'No. The Host uploads the selected audio once. Each connected device downloads, decodes and plays the same source locally. WebSocket signaling coordinates room state and playback commands; it is not a live audio stream.' },
  { question: 'Can I use Sync In It on Android?', answer: 'Yes. A native Android APK is available for Android 8.0 and newer. Lite runs in a modern web browser, and the native iOS app is in development.' },
];

function FAQ() {
  return <section className="section faq-section" id="faq">
    <div className="shell faq-layout">
      <div className="faq-copy" data-reveal>
        <h2>Questions</h2>
        <p>Answers about Lite, playback and the mobile apps.</p>
        <a className="inline-link" href={DIRECTION_DOC} target="_blank" rel="noreferrer">Project details <Arrow diagonal /></a>
      </div>
      <div className="faq-list" data-reveal>
        {questions.map((item, index) => <details className="faq-item" key={item.question} open={index === 0}>
          <summary><span>{item.question}</span><i aria-hidden="true" /></summary>
          <p>{item.answer}</p>
        </details>)}
      </div>
    </div>
  </section>;
}

function Footer() {
  return <footer className="site-footer">
    <div className="shell footer-main">
      <div className="footer-brand"><Brand compact /><p>Android available · iOS in development.</p></div>
      <div className="footer-columns">
        <div><span>PRODUCT</span><a href="/lite">Lite</a><a href={LITE_DOC} target="_blank" rel="noreferrer">Lite architecture</a><a href={ANDROID_DOWNLOAD}>Download Android</a><a href={MOBILE_DOC} target="_blank" rel="noreferrer">iOS development</a></div>
        <div><span>PROJECT</span><a href={DIRECTION_DOC} target="_blank" rel="noreferrer">Project details</a><a href={REPO} target="_blank" rel="noreferrer">GitHub ↗</a></div>
      </div>
    </div>
    <div className="shell footer-bottom"><span>© 2026 Sync In It</span></div>
  </footer>;
}

function Home({ navigate }: { navigate: (page: NavigablePage) => void }) {
  return <main id="main-content">
    <Hero navigate={navigate} />
    <Capabilities />
    <Workstreams navigate={navigate} />
    <FAQ />
    <section className="closing-section shell" data-reveal>
      <div className="closing-content">
        <h2>Ready to listen?</h2>
        <p>Open Lite, start a room and invite others to join from their devices.</p>
        <div className="closing-actions">
          <button className="button button-light" onClick={() => navigate('lite')}>Open Lite <Arrow /></button>
          <a className="button button-outline-light" href={MOBILE_DOC} target="_blank" rel="noreferrer">iOS development</a>
        </div>
      </div>
      <img className="closing-logo" src="/images/sync_in_it.png" alt="" aria-hidden="true" />
    </section>
  </main>;
}

function LegacyPage({ navigate }: { navigate: (page: NavigablePage) => void }) {
  return <main id="main-content" className="downloads-page">
    <section className="downloads-hero shell">
      <h1>Old Android preview.<br /><span className="hero-gradient">No longer supported.</span></h1>
      <p>The previous Android cloud client depended on the retired Python/FastAPI + LiveKit backend. That backend is no longer deployed. Existing APKs are historical artifacts and should not be treated as current product downloads.</p>
      <div className="download-warning"><b>Current Android release</b><p>Download Sync In It v0.3 for Android 8.0 and newer. The iOS app is in development.</p></div>
      <div className="hero-actions">
        <a className="button button-primary" href={ANDROID_DOWNLOAD}>Download Android <span aria-hidden="true">↓</span></a>
        <button className="button button-lite" onClick={() => navigate('lite')}>Open Lite <Arrow /></button>
      </div>
    </section>
  </main>;
}

function NotFound({ navigate }: { navigate: (page: NavigablePage) => void }) {
  return <main id="main-content" className="not-found shell">
    <span className="not-found-code">404 / NOT FOUND</span>
    <h1>This page is<br /><span className="hero-gradient">out of sync.</span></h1>
    <p>The address does not match a page in the Sync In It project site.</p>
    <button className="button button-primary" onClick={() => navigate('home')}>Return to overview <Arrow /></button>
  </main>;
}

export default function App() {
  const [page, navigate] = usePage();
  const [theme, setTheme] = useState<Theme>(readInitialTheme);
  const themeAnimationTimeout = useRef<number | null>(null);

  const changeTheme = (nextTheme: Theme) => {
    if (nextTheme === theme) return;

    const root = document.documentElement;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (themeAnimationTimeout.current !== null) {
      window.clearTimeout(themeAnimationTimeout.current);
      themeAnimationTimeout.current = null;
    }

    if (!prefersReducedMotion) {
      root.classList.add('theme-animating');
      // Flush the transition styles before changing the theme so the browser animates from the current palette.
      void root.offsetWidth;
      themeAnimationTimeout.current = window.setTimeout(() => {
        root.classList.remove('theme-animating');
        themeAnimationTimeout.current = null;
      }, 2000);
    } else {
      root.classList.remove('theme-animating');
    }

    root.dataset.theme = nextTheme;
    root.style.colorScheme = nextTheme;
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColor) themeColor.content = nextTheme === 'light' ? '#F5F7FB' : '#050610';
    setTheme(nextTheme);
  };

  useEffect(() => () => {
    if (themeAnimationTimeout.current !== null) window.clearTimeout(themeAnimationTimeout.current);
    document.documentElement.classList.remove('theme-animating');
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;

    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === 'light' ? '#F5F7FB' : '#050610';

    try {
      window.localStorage.setItem('sync-in-it-theme', theme);
    } catch {
      // The active theme still works for this session when storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    const syncThemeAcrossTabs = (event: StorageEvent) => {
      if (event.key === 'sync-in-it-theme' && (event.newValue === 'light' || event.newValue === 'dark')) {
        setTheme(event.newValue);
      }
    };
    window.addEventListener('storage', syncThemeAcrossTabs);
    return () => window.removeEventListener('storage', syncThemeAcrossTabs);
  }, []);

  useEffect(() => {
    applyPageMetadata(page);
  }, [page]);

  useEffect(() => {
    const revealElements = document.querySelectorAll<HTMLElement>('[data-reveal]');
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      revealElements.forEach((element) => element.classList.add('is-revealed'));
      return;
    }
    const observer = new IntersectionObserver((entries, activeObserver) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
          activeObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.16, rootMargin: '0px 0px -48px 0px' });
    revealElements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [page]);

  return <div className="app-shell">
    <Header page={page} navigate={navigate} theme={theme} onThemeChange={changeTheme} />
    {page === 'home' && <Home navigate={navigate} />}
    {page === 'lite' && (
      <Suspense fallback={<main id="main-content" className="browser-room-page"><div className="shell" role="status">Loading Sync In It Lite…</div></main>}>
        <BrowserRoom />
      </Suspense>
    )}
    {page === 'legacy' && <LegacyPage navigate={navigate} />}
    {page === 'not-found' && <NotFound navigate={navigate} />}
    <Footer />
  </div>;
}
