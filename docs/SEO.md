# SEO implementation

## Canonical website

The canonical production hostname is `https://syncmp3.vercel.app`. Keep canonical, sitemap, Open Graph and structured-data URLs on this host. Do not use `syncinit-beta.vercel.app` as the canonical domain; it is a secondary/preview deployment.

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

## SSG / prerendering

The public homepage is prerendered at build time using Vite's SSR module loader and React's `renderToString`. `/lite` and `/downloads` use separate client-rendered HTML shells, rewritten to `lite.html` and `downloads.html`, so homepage markup is not served as their content. The homepage is hydrated on the client to preserve its React interactions.

## Current rendering limitation

The build script validates that the main H1 is present in the generated homepage HTML before completing. Verify the deployed document source, and keep `/lite` and `/downloads` excluded from indexing.

## After deployment

1. Confirm `https://syncmp3.vercel.app/`, `/robots.txt`, `/sitemap.xml`, `/lite`, `/downloads` and an unknown path return the intended status and metadata.
2. Add the production hostname as a Domain property in Google Search Console and verify ownership.
3. Submit `https://syncmp3.vercel.app/sitemap.xml`.
4. Use URL Inspection on the homepage and request indexing after the deployment is live.
5. Check Bing Webmaster Tools as a secondary index.
6. Run Lighthouse or PageSpeed Insights and review Core Web Vitals, image weight, font loading and mobile usability.

## Next content phase

The current site has one indexable URL. Do not create thin, repetitive blog pages. Add dedicated pages only when they answer a distinct query with useful, original content, for example a detailed explanation of how shared-source playback works or a practical guide to playing one audio file across several devices.
