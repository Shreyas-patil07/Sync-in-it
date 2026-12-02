"use client";

export default function Error({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main id="main-content" className="not-found shell" role="alert">
      <span className="not-found-code">APPLICATION ERROR</span>
      <h1>Something went<br /><span className="hero-gradient">wrong.</span></h1>
      <p>The page could not be displayed. Retry the request.</p>
      <button className="button button-primary" onClick={() => reset()}>Try again</button>
    </main>
  );
}
