# SEO implementation

## Canonical website

The canonical production hostname is `https://syncinit-beta.vercel.app`, the verified production domain attached to the active Sync In It Vercel project. Keep canonical, sitemap, Open Graph and structured-data URLs on this host. `syncmp3.vercel.app` is still attached to a separate Vercel project; once that host is no longer needed, configure it to permanently redirect to the canonical hostname.

## Indexing policy

- `/` is the primary public, indexable product page.
- `/lite` is an interactive room application, not a content landing page. It is marked `noindex, follow` in both the document metadata and the Vercel response header.
- `/downloads` is a legacy-information route and is also marked `noindex, follow`.
- `/browser` permanently redirects to `/lite`.
- Unknown paths should return the static `404.html` page with an actual 404 response; do not use a catch-all rewrite to the homepage.

## Search intent

Use these topics naturally in visible page copy:

- listen to music together
- play the same audio on multiple devices
- shared listening room
- synchronized playback across devices

Describe the implemented architecture accurately: the Host uploads the audio source, each connected browser downloads and decodes it locally, and room signaling coordinates playback. Do not claim sample-accurate acoustic synchronization without physical-device measurements. Do not imply that Spotify, Apple Music or other streaming-service integrations are supported unless they are actually implemented and enabled.

## Current rendering limitation

The frontend is a client-rendered Vite + React application. The initial HTML response contains an empty `#root`, and the homepage copy is rendered after JavaScript runs. Google can render JavaScript, but this is less robust for crawlers that do not execute it and for social preview bots. This PR improves the initial metadata and structured data; it does not pre-render the homepage body.

The next technical SEO improvement should pre-render the public homepage at build time (SSG) or serve it through SSR, while keeping the interactive `/lite` room app client-rendered. Verify the delivered HTML source contains the H1, main product explanation and internal links before treating this as resolved.

## After deployment

1. Confirm `https://syncinit-beta.vercel.app/`, `/robots.txt`, `/sitemap.xml`, `/lite`, `/downloads` and an unknown path return the intended status and metadata.
2. Add the production hostname as a Domain property in Google Search Console and verify ownership.
3. Submit `https://syncinit-beta.vercel.app/sitemap.xml`.
4. Use URL Inspection on the homepage and request indexing after the deployment is live.
5. Check Bing Webmaster Tools as a secondary index.
6. Run Lighthouse or PageSpeed Insights and review Core Web Vitals, image weight, font loading and mobile usability.

## Next content phase

The current site has one indexable URL. Do not create thin, repetitive blog pages. Add dedicated pages only when they answer a distinct query with useful, original content, for example a detailed explanation of how shared-source playback works or a practical guide to playing one audio file across several devices.
