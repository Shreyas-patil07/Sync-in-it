// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react';
import BrowserRoom from './browser/BeatSyncRoom';

const REPO = 'https://github.com/Shreyas-patil07/Sync-in-it';
const BROWSER_DOC = REPO + '/blob/main/docs/Browser_Studio.md';
const MOBILE_DOC = REPO + '/blob/main/docs/future/Native_Android_iOS_Apps.md';
const DIRECTION_DOC = REPO + '/blob/main/docs/00_Project_Direction.md';

type Page = 'home' | 'browser' | 'legacy' | 'not-found';
type NavigablePage = Exclude<Page, 'not-found'>;

function resolvePage(): Page {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  if (path === '/') return 'home';
  if (path === '/browser') return 'browser';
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
    const path = next === 'browser' ? '/browser' : next === 'legacy' ? '/downloads' : '/';
    if (window.location.pathname !== path) window.history.pushState({}, '', path);
    setPage(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return [page, navigate];
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="eyebrow"><span className="eyebrow-mark" />{children}</p>;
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
  return <>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="site-header"><div className="brand-island"><Brand compact /></div></header>
    <nav id="primary-navigation" className="nav-links action-island" aria-label="Primary navigation">
      <a href="/" onClick={(event) => { event.preventDefault(); navigate('home'); }} aria-current={page === 'home' ? 'page' : undefined}>Overview</a>
      <a className="nav-browser" href="/browser" onClick={(event) => { event.preventDefault(); navigate('browser'); }} aria-current={page === 'browser' ? 'page' : undefined}>Browser Studio</a>
      <a className="nav-source" href={MOBILE_DOC} target="_blank" rel="noreferrer">Native apps <span aria-hidden="true">↗</span></a>
      <a className="nav-source" href={REPO} target="_blank" rel="noreferrer">GitHub <span aria-hidden="true">↗</span></a>
    </nav>
  </>;
}

function Hero({ navigate }: { navigate: (page: NavigablePage) => void }) {
  return <section className="hero" aria-labelledby="hero-title">
    <div className="hero-layout shell">
      <div className="hero-brand-lockup">
        <img src="/images/sync_in_it.png" alt="Sync In It logo" />
        <span>sync<span>in</span>it</span>
        <small>ONE SOURCE · MANY LISTENERS</small>
      </div>
      <div className="hero-copy">
        <Eyebrow>CURRENT PRODUCT · BROWSER STUDIO</Eyebrow>
        <h1 id="hero-title">Listen together.<br /><span className="hero-gradient">Stay on the same timeline.</span></h1>
        <p className="hero-lede">Sync In It is building a multi-device listening experience. Browser Studio is the current product: one shared audio source, browser-side decoding, room-based playback scheduling and per-device controls.</p>
        <div className="hero-actions">
          <button className="button button-primary" onClick={() => navigate('browser')}>Open Browser Studio <Arrow /></button>
          <a className="button button-secondary" href={BROWSER_DOC} target="_blank" rel="noreferrer">Explore how it works <Arrow diagonal /></a>
        </div>
        <div className="hero-status"><span className="status-point" /><span>Browser Studio · Active development</span><span className="status-separator">·</span><span>Native Android + iOS next</span></div>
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
        <Eyebrow>THE CURRENT PRODUCT</Eyebrow>
        <h2>Shared source.<br /><span className="heading-gradient">Local playback.</span></h2>
        <p>Browser Studio separates audio delivery from playback. Each device decodes and plays locally instead of receiving a live audio stream from the Host.</p>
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

function Workstreams() {
  return <section className="section milestones-section" id="workstreams">
    <div className="shell">
      <div className="section-heading" data-reveal>
        <Eyebrow>PRODUCT ROADMAP</Eyebrow>
        <h2>One active stream.<br /><span className="heading-gradient">One next stream.</span></h2>
        <p>The retired Python/FastAPI + LiveKit Android system is no longer part of the active product.</p>
      </div>
      <div className="milestone-grid">
        <article className="milestone-card" data-reveal>
          <span>NOW</span>
          <div>
            <h3>Browser Studio</h3>
            <b>Current primary stream</b>
            <p>React + TypeScript frontend, Node.js BeatSync room service, shared audio uploads and browser-side scheduled playback.</p>
            <a className="inline-link" href="/browser" onClick={(event) => { event.preventDefault(); window.history.pushState({}, '', '/browser'); window.dispatchEvent(new PopStateEvent('popstate')); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Launch Browser Studio <Arrow /></a>
          </div>
        </article>
        <article className="milestone-card" data-reveal>
          <span>NEXT</span>
          <div>
            <h3>Native Android + iOS</h3>
            <b>Next primary development stream · planned</b>
            <p>Kotlin / Jetpack Compose and Swift / SwiftUI, with native decoding, output, scheduling, networking, cache and QR scanning.</p>
            <a className="inline-link" href={MOBILE_DOC} target="_blank" rel="noreferrer">Read the native app plan <Arrow diagonal /></a>
          </div>
        </article>
      </div>
      <p className="validation-footnote">The native clients are not implemented yet. Their shared protocol and connection to the Node room service must be designed before mobile networking begins.</p>
    </div>
  </section>;
}

const questions = [
  { question: 'Is Browser Studio the current main product?', answer: 'Yes. The Browser Studio frontend and Node.js BeatSync room service are the active product and deployment path.' },
  { question: 'Does scheduled playback guarantee identical sound timing?', answer: 'No. Clock-based scheduling aligns target playback times, but browsers, operating systems, DACs and speakers have different output paths. Acoustic synchronization must be measured on physical devices.' },
  { question: 'Are native Android and iOS apps available?', answer: 'Not yet. They are the next planned development stream. The proposed stacks are Kotlin with Jetpack Compose for Android and Swift with SwiftUI for iOS.' },
  { question: 'Is the old LiveKit Android app still supported?', answer: 'No. The Python/FastAPI + LiveKit system has been retired from the active product and Render deployment. Previously published APKs are historical and unsupported.' },
];

function FAQ() {
  return <section className="section faq-section" id="faq">
    <div className="shell faq-layout">
      <div className="faq-copy" data-reveal>
        <Eyebrow>PRODUCT STATUS</Eyebrow>
        <h2>Clear scope.<br /><span className="heading-gradient">No false claims.</span></h2>
        <p>What is active now, what comes next and what has been retired.</p>
        <a className="inline-link" href={DIRECTION_DOC} target="_blank" rel="noreferrer">Read current product direction <Arrow diagonal /></a>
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
      <div className="footer-brand"><Brand compact /><p>One source. Many listeners.<br />Browser Studio is the current product.<br />Native Android + iOS are next.</p></div>
      <div className="footer-columns">
        <div><span>PRODUCT</span><a href="/browser">Browser Studio</a><a href={BROWSER_DOC} target="_blank" rel="noreferrer">Browser Studio architecture</a><a href={MOBILE_DOC} target="_blank" rel="noreferrer">Native app direction</a></div>
        <div><span>PROJECT</span><a href={DIRECTION_DOC} target="_blank" rel="noreferrer">Current product direction</a><a href={REPO} target="_blank" rel="noreferrer">GitHub ↗</a></div>
      </div>
    </div>
    <div className="shell footer-bottom"><span>© 2026 Sync In It</span><span>Browser Studio active · Native apps planned</span></div>
  </footer>;
}

function Home({ navigate }: { navigate: (page: NavigablePage) => void }) {
  return <main id="main-content">
    <Hero navigate={navigate} />
    <Capabilities />
    <Workstreams />
    <FAQ />
    <section className="closing-section shell" data-reveal>
      <div className="closing-content">
        <Eyebrow>START LISTENING</Eyebrow>
        <h2>Open a room. Bring your devices.</h2>
        <p>Launch Browser Studio to create a room, invite Speakers and explore the shared listening experience.</p>
        <div className="closing-actions">
          <button className="button button-light" onClick={() => navigate('browser')}>Open Browser Studio <Arrow /></button>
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
      <Eyebrow>LEGACY ANDROID BUILDS · RETIRED</Eyebrow>
      <h1>Old Android preview.<br /><span className="hero-gradient">No longer supported.</span></h1>
      <p>The previous Android cloud client depended on the retired Python/FastAPI + LiveKit backend. That backend is no longer deployed. Existing APKs are historical artifacts and should not be treated as current product downloads.</p>
      <div className="download-warning"><b>Use the current product</b><p>Browser Studio is the active Sync In It experience. Native Android and iOS applications are planned as the next development stream.</p></div>
      <div className="hero-actions">
        <button className="button button-primary" onClick={() => navigate('browser')}>Open Browser Studio <Arrow /></button>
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
      home: 'Sync In It — Browser Studio',
      browser: 'Browser Studio — Sync In It',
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
    {page === 'browser' && <main id="main-content"><BrowserRoom /></main>}
    {page === 'legacy' && <LegacyPage navigate={navigate} />}
    {page === 'not-found' && <NotFound navigate={navigate} />}
    <Footer />
  </div>;
}
