// SPDX-License-Identifier: Apache-2.0
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, AudioLines, Clock3, GitBranch, Headphones } from "lucide-react";

const features = [
  { icon: AudioLines, number: "01", title: "One shared audio source", description: "The Host uploads a track once. Each room member downloads and decodes the same source locally." },
  { icon: Clock3, number: "02", title: "Measured room timing", description: "Clock probes estimate offset and round-trip time. Playback is scheduled against a shared future server timestamp." },
  { icon: Headphones, number: "03", title: "Local playback controls", description: "Each device manages its own output, volume, stereo position, queue and playback state." },
];

const faqs = [
  ["Is Lite the current main product?", "Yes. Lite and the Node.js BeatSync room service are the active product and deployment path."],
  ["Does scheduled playback guarantee identical sound timing?", "No. Clock-based scheduling aligns target start times, but browser runtimes, operating systems, audio hardware and speakers have different output paths. Acoustic synchronization must be measured on physical devices."],
  ["Are native Android and iOS apps available?", "Not yet. They are the next planned development stream: Kotlin with Jetpack Compose for Android and Swift with SwiftUI for iOS."],
  ["Is the old LiveKit Android app still supported?", "No. The Python/FastAPI and LiveKit system has been retired from the active product. Previously published APKs are historical and unsupported."],
];

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="eyebrow"><span className="eyebrow-mark" aria-hidden="true" />{children}</p>;
}

export default function HomePage() {
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Sync In It Lite",
    applicationCategory: "MultimediaApplication",
    operatingSystem: "Web",
    description: "A multi-device listening experience with shared audio, browser-side decoding, room timing and per-device playback controls.",
    url: "https://syncmp3.vercel.app/lite",
  };

  return (
    <main id="main-content">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }} />
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-layout shell">
          <div className="hero-brand-lockup">
            <Image src="/images/sync_in_it.png" alt="Sync In It" width={240} height={240} priority sizes="(max-width: 760px) 150px, 220px" />
            <span>sync<span>in</span>it</span>
            <small>ONE SOURCE / MANY LISTENERS</small>
          </div>
          <div className="hero-copy">
            <Eyebrow>Current product / Lite</Eyebrow>
            <h1 id="hero-title">Listen together.<br /><span className="hero-gradient">Stay on the same timeline.</span></h1>
            <p className="hero-lede">Sync In It is building a multi-device listening experience. Lite is the active product: one shared audio source, browser-side decoding, room-based playback scheduling and per-device controls.</p>
            <div className="hero-actions">
              <Link className="button button-primary" href="/lite">Open Lite <ArrowRight size={16} aria-hidden="true" /></Link>
              <Link className="button button-secondary" href="#architecture">Explore the architecture <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
            <div className="hero-status" aria-label="Product status">
              <span className="status-point" aria-hidden="true" /><span>Lite / Active development</span>
              <span className="status-separator" aria-hidden="true">·</span><span>Android / In development · iOS / Planned</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section highlights-section" id="architecture" aria-labelledby="architecture-title">
        <div className="shell">
          <div className="section-heading">
            <Eyebrow>System architecture</Eyebrow>
            <h2 id="architecture-title">Shared source.<br /><span className="heading-gradient">Local playback.</span></h2>
            <p>Audio delivery is separate from playback. Every device decodes the shared asset and schedules its own output locally.</p>
          </div>
          <div className="highlight-grid">
            {features.map(({ icon: Icon, number, title, description }) => (
              <article className="highlight-card" key={number}>
                <div className="highlight-card-top">
                  <span className="highlight-icon" aria-hidden="true"><Icon size={19} strokeWidth={1.7} /></span>
                  <span className="highlight-number">{number}</span>
                </div>
                <h3>{title}</h3><p>{description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section milestones-section" id="roadmap" aria-labelledby="roadmap-title">
        <div className="shell">
          <div className="section-heading">
            <Eyebrow>Development scope</Eyebrow>
            <h2 id="roadmap-title">One active stream.<br /><span className="heading-gradient">One next stream.</span></h2>
            <p>The retired Python/FastAPI and LiveKit implementation is not part of the current product architecture.</p>
          </div>
          <div className="milestone-grid">
            <article className="milestone-card">
              <span className="milestone-index">NOW</span><div><h3>Lite</h3><b>Current primary stream</b>
                <p>Next.js website, Node.js BeatSync room service, shared audio uploads and browser-side scheduled playback.</p>
                <Link className="inline-link" href="/lite">Launch Lite <ArrowRight size={15} aria-hidden="true" /></Link>
              </div>
            </article>
            <article className="milestone-card">
              <span className="milestone-index">NEXT</span><div><h3>Native mobile clients</h3><b>Android in development / iOS planned</b>
                <p>Android is being built with Kotlin / Jetpack Compose. iOS is planned with Swift / SwiftUI and the same versioned room protocol.</p>
                <a className="inline-link" href="https://github.com/Shreyas-patil07/Sync-in-it/blob/main/docs/future/Native_Android_iOS_Apps.md" target="_blank" rel="noreferrer">Read the native app plan <ArrowUpRight size={15} aria-hidden="true" /></a>
              </div>
            </article>
          </div>
          <p className="validation-footnote">Android room connection and protocol negotiation are underway. End-to-end native audio playback and measured acoustic synchronization are not yet complete.</p>
        </div>
      </section>

      <section className="section faq-section" id="faq" aria-labelledby="faq-title">
        <div className="shell faq-layout">
          <div className="faq-copy">
            <Eyebrow>Product status</Eyebrow>
            <h2 id="faq-title">Clear scope.<br /><span className="heading-gradient">No false claims.</span></h2>
            <p>What is active now, what comes next and what has been retired.</p>
            <a className="inline-link" href="https://github.com/Shreyas-patil07/Sync-in-it/blob/main/docs/00_Project_Direction.md" target="_blank" rel="noreferrer">Read current product direction <ArrowUpRight size={15} aria-hidden="true" /></a>
          </div>
          <div className="faq-list">
            {faqs.map(([question, answer], index) => (
              <details className="faq-item" key={question} open={index === 0}>
                <summary><span>{question}</span><span className="faq-marker" aria-hidden="true" /></summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="closing-section shell" aria-labelledby="closing-title">
        <div className="closing-content">
          <Eyebrow>Start listening</Eyebrow>
          <h2 id="closing-title">Open a room. Bring your devices.</h2>
          <p>Create a room, invite Speakers and test the shared listening experience.</p>
          <div className="closing-actions">
            <Link className="button button-primary" href="/lite">Open Lite <ArrowRight size={16} aria-hidden="true" /></Link>
            <a className="button button-secondary" href="https://github.com/Shreyas-patil07/Sync-in-it" target="_blank" rel="noreferrer"><GitBranch size={16} aria-hidden="true" /> View source</a>
          </div>
        </div>
      </section>
    </main>
  );
}
