// SPDX-License-Identifier: Apache-2.0
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <main id="main-content" className="not-found shell">
      <span className="not-found-code">404 / NOT FOUND</span>
      <h1>This page is<br /><span className="hero-gradient">out of sync.</span></h1>
      <p>The address does not match a page in the Sync In It project site.</p>
      <Link className="button button-primary" href="/">
        <ArrowLeft size={16} aria-hidden="true" /> Return to overview
      </Link>
    </main>
  );
}
