// SPDX-License-Identifier: Apache-2.0
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, GitBranch } from "lucide-react";

const REPOSITORY = "https://github.com/Shreyas-patil07/Sync-in-it";
const NATIVE_PLAN = REPOSITORY + "/blob/main/docs/future/Native_Android_iOS_Apps.md";
const LITE_DOC = REPOSITORY + "/blob/main/docs/Lite.md";
const DIRECTION_DOC = REPOSITORY + "/blob/main/docs/00_Project_Direction.md";

function Brand() {
  return (
    <Link className="brand brand-compact" href="/" aria-label="Sync In It home">
      <Image src="/images/sync_in_it.svg" alt="" width={30} height={30} sizes="30px" />
      <span>sync<span className="brand-accent">in</span>it</span>
    </Link>
  );
}

export function SiteHeader() {
  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="site-header">
        <div className="brand-island"><Brand /></div>
        <nav className="nav-links action-island" aria-label="Primary navigation">
          <Link href="/">Overview</Link>
          <Link className="nav-browser" href="/lite">Lite</Link>
          <a className="nav-source" href={NATIVE_PLAN} target="_blank" rel="noreferrer">
            Native apps <ArrowUpRight size={13} aria-hidden="true" />
          </a>
          <a className="nav-source nav-github" href={REPOSITORY} target="_blank" rel="noreferrer">
            <GitBranch size={15} aria-hidden="true" /> GitHub
          </a>
        </nav>
      </header>
    </>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="shell footer-main">
        <div className="footer-brand">
          <Brand />
          <p>One source. Many listeners.<br />Lite is the current product.<br />Android is in development; iOS is planned next.</p>
        </div>
        <div className="footer-columns">
          <div>
            <span>PRODUCT</span>
            <Link href="/lite">Lite</Link>
            <a href={LITE_DOC} target="_blank" rel="noreferrer">Lite architecture</a>
            <a href={NATIVE_PLAN} target="_blank" rel="noreferrer">Native app direction</a>
          </div>
          <div>
            <span>PROJECT</span>
            <a href={DIRECTION_DOC} target="_blank" rel="noreferrer">Current product direction</a>
            <a href={REPOSITORY} target="_blank" rel="noreferrer">GitHub <ArrowUpRight size={13} aria-hidden="true" /></a>
          </div>
        </div>
      </div>
      <div className="shell footer-bottom">
        <span>© 2026 Sync In It</span>
        <span>Lite active / Native apps planned</span>
      </div>
    </footer>
  );
}
