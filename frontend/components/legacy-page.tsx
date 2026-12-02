// SPDX-License-Identifier: Apache-2.0
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";

export default function LegacyPage() {
  return (
    <main id="main-content" className="downloads-page">
      <section className="downloads-hero shell">
        <p className="eyebrow"><span className="eyebrow-mark" aria-hidden="true" />Legacy Android builds / Retired</p>
        <h1>Old Android preview.<br /><span className="hero-gradient">No longer supported.</span></h1>
        <p>
          The previous Android cloud client depended on the retired Python/FastAPI and LiveKit
          backend. That backend is no longer deployed. Existing APKs are historical artifacts
          and should not be treated as current product downloads.
        </p>
        <div className="download-warning">
          <b>Use the current product</b>
          <p>Lite is the active Sync In It experience. Native Android and iOS applications are planned as the next development stream.</p>
        </div>
        <div className="hero-actions">
          <Link className="button button-primary" href="/lite">
            Open Lite <ArrowRight size={16} aria-hidden="true" />
          </Link>
          <a className="button button-secondary" href="https://github.com/Shreyas-patil07/Sync-in-it/blob/main/docs/future/Native_Android_iOS_Apps.md" target="_blank" rel="noreferrer">
            View native app plan <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
      </section>
    </main>
  );
}
