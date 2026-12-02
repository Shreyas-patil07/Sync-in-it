// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react';
import BrowserRoom from './browser/BeatSyncRoom';

const REPO = 'https://github.com/Shreyas-patil07/Sync-in-it';
const LITE_DOC = REPO + '/blob/main/docs/Lite.md';
const MOBILE_DOC = REPO + '/blob/main/docs/future/Native_Android_iOS_Apps.md';
const DIRECTION_DOC = REPO + '/blob/main/docs/00_Project_Direction.md';

type Page = 'home' | 'lite' | 'legacy' | 'not-found';
type NavigablePage = Exclude<Page, 'not-found'>;

function resolvePage(): Page {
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
  return <span className="arrow-symbol" aria-hidden="true">{diagonal ? '↗' : '→'}</span>;
}

function Brand({ compact = false }: { compact?: boolean }) {
  return <a className={compact ? 'brand brand-compact' : 'brand'} href="/" aria-label="Sync In It home">
    <img src="/images/sync_in_it.png" alt="" />
    <span>sync<span className="brand-accent">in</span>it</span>
  </a>;
}

function Header({ page, navigate }: { page: Page; navigate: (page: NavigablePage) => void }) {
  const [menuOpen, setMenuOpen] = useState(false);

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
    <nav id="primary-navigation" className={`nav-links action-island${menuOpen ? ' is-open' : ''}`} aria-label="Primary navigation">
      <button
        className="nav-toggle"
        type="button"
        aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
        aria-expanded={menuOpen}
        aria-controls="primary-navigation-menu"
        onClick={() => {
          if (!menuOpen && page === 'home') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
          setMenuOpen((open) => !open);
        }}
      >
        <span />
        <span />
        <span />
      </button>
      <div id="primary-navigation-menu" className="nav-menu">
        <a href="/" onClick={(event) => { event.preventDefault(); closeMenu(); navigate('home'); }} aria-current={page === 'home' ? 'page' : undefined}>Overview</a>
        <a className="nav-browser" href="/lite" onClick={(event) => { event.preventDefault(); closeMenu(); navigate('lite'); }} aria-current={page === 'lite' ? 'page' : undefined}>Lite</a>
        <a className="nav-source" href={MOBILE_DOC} target="_blank" rel="noreferrer" onClick={closeMenu}>Native apps <span aria-hidden="true">↗</span></a>
        <a className="nav-source" href={REPO} target="_blank" rel="noreferrer" onClick={closeMenu}>GitHub <span aria-hidden="true">↗</span></a>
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
        <h1 id="hero-title">Listen together.<br /><span className="hero-gradient">On every device.</span></h1>
        <p className="hero-lede">Start a room, upload a track and invite others to listen. Each device downloads and plays the track locally, with controls for the Host and Speakers.</p>
        <div className="hero-actions">
          <button className="button button-primary" onClick={() => navigate('lite')}>Open Lite <Arrow /></button>
          <a className="button button-secondary" href={LITE_DOC} target="_blank" rel="noreferrer">How it works <Arrow diagonal /></a>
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
        <p>Lite is available in the browser. Native Android is in development, and an iOS app is planned.</p>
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
            <h3>Native Android + iOS</h3>
            <b>Android in development · iOS planned</b>
            <p>The Android app is being built with Kotlin. An iOS app using Swift is planned.</p>
            <a className="inline-link" href={MOBILE_DOC} target="_blank" rel="noreferrer">Read the native app plan <Arrow diagonal /></a>
          </div>
        </article>
      </div>
    </div>
  </section>;
}

const questions = [
  { question: 'What is Lite?', answer: 'Lite is the browser app for listening to a track together across multiple devices.' },
  { question: 'Will playback start at exactly the same time on every device?', answer: 'Not necessarily. Clock-based scheduling aligns target playback times, but browsers, operating systems, DACs and speakers have different output paths. Timing differences must be measured on physical devices.' },
  { question: 'Are native Android and iOS apps available?', answer: 'Not yet. They are the next planned development stream. The proposed stacks are Kotlin with Jetpack Compose for Android and Swift with SwiftUI for iOS.' },
  { question: 'Is the old LiveKit Android app still supported?', answer: 'No. The Python/FastAPI + LiveKit system has been retired from the active product and Render deployment. Previously published APKs are historical and unsupported.' },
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
      <div className="footer-brand"><Brand compact /><p>Play the same track on multiple devices.</p></div>
      <div className="footer-columns">
        <div><span>PRODUCT</span><a href="/lite">Lite</a><a href={LITE_DOC} target="_blank" rel="noreferrer">Lite architecture</a><a href={MOBILE_DOC} target="_blank" rel="noreferrer">Native app direction</a></div>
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
          <a className="button button-outline-light" href={MOBILE_DOC} target="_blank" rel="noreferrer">Native app roadmap</a>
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
      <div className="download-warning"><b>Try Lite instead</b><p>The browser app is available now. Native Android is in development, and an iOS app is planned.</p></div>
      <div className="hero-actions">
        <button className="button button-primary" onClick={() => navigate('lite')}>Open Lite <Arrow /></button>
        <a className="button button-secondary" href={MOBILE_DOC} target="_blank" rel="noreferrer">View native app plan <Arrow diagonal /></a>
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

  useEffect(() => {
    const titles: Record<Page, string> = {
      home: 'Sync In It Lite',
      lite: 'Lite — Sync In It',
      legacy: 'Legacy Android builds — Sync In It',
      'not-found': 'Page not found — Sync In It',
    };
    document.title = titles[page];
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
    <Header page={page} navigate={navigate} />
    {page === 'home' && <Home navigate={navigate} />}
    {page === 'lite' && <BrowserRoom />}
    {page === 'legacy' && <LegacyPage navigate={navigate} />}
    {page === 'not-found' && <NotFound navigate={navigate} />}
    <Footer />
  </div>;
}
