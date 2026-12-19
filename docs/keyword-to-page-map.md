# SEO keyword-to-page map

**Canonical website:** https://syncmp3.vercel.app  
**Research status:** Initial qualitative SERP review, 19 December 2026  
**Search-volume status:** Not yet validated. No monthly search-volume estimates are asserted in this document.

## 1. Product positioning used for keyword selection

Sync In It Lite is a browser-based, multi-device listening experience:

- A Host uploads an audio file once.
- Each connected browser downloads and decodes the same source locally.
- Room signaling coordinates readiness and scheduled local playback.
- Lite supports Host/Speaker rooms, room codes, a shared queue, chat and per-device playback controls.
- Optional provider-backed search/import only works when a compatible provider is configured.

Do not describe the active product as a live audio stream from the Host, a Spotify/Apple Music group session, or a music-streaming catalogue. Do not claim sample-accurate acoustic synchronization without repeatable physical-device measurements.

## 2. Keyword-to-page ownership

| URL | Status | Primary keyword cluster | Search intent | Page responsibility |
|---|---|---|---|---|
| `/` | Existing; indexable | listen to music together; listen together across devices; shared listening with friends | Product discovery / commercial investigation | Explain what Sync In It is, who it is for, its core differentiator and how to start. Keep this as the sole owner of the broad "listen together" product intent. |
| `/play-audio-on-multiple-devices/` | Proposed; not created | play the same audio on multiple devices; play one audio file on multiple devices; listen to your own music together; share an MP3 and listen together | How-to / solution seeking | Explain the BYO-audio workflow: create a room, upload a track, invite devices, download/decode locally, wait for readiness and schedule playback. Include real limitations and a CTA to open Lite. |
| `/how-it-works/` | Deferred | how synchronized audio playback works; shared audio playback explained; how device clock synchronization works | Informational / technical | Only create if Search Console or keyword research shows a distinct audience and query cluster. Until then, cover the relevant explanation on the proposed guide and homepage FAQ. |
| `/lite` | Existing; noindex | create/join a listening room | Product use / navigational | Interactive application route. Keep noindex; do not turn the app shell into a search landing page. |
| `/downloads` | Existing; noindex | legacy Android download | Support / navigational | Historical information only. Keep noindex. |
| Android product page | Not approved | Sync In It Android; Android synchronized listening app | App discovery / download | Hold until the currently supported native Android release, feature set, compatibility and download process are confirmed. |
| iOS product page | Not approved | Sync In It iOS; listen together on iPhone | App discovery / download | Do not create until an iOS app is actually available. |

## 3. Cannibalisation rules

- The homepage owns broad "listen to music together" and product-discovery intent.
- The proposed guide owns the practical "play my own audio / same audio across multiple devices" workflow.
- Do not create separate near-duplicate pages for "shared listening room", "music sync with friends", "listen together online" or similar variants without evidence that they represent materially different user needs.
- Do not create city, device or platform variants that merely replace a keyword while repeating the same content.
- Keep `/lite` and `/downloads` noindex, and do not add them to the XML sitemap.

## 4. Proposed guide requirements

**Proposed title:** Play Your Own Audio on Multiple Devices | Sync In It  
**Proposed H1:** Play the same audio across multiple devices  
**Proposed URL:** `/play-audio-on-multiple-devices/`

Recommended sections:

1. What the workflow does and does not do.
2. Create a room as Host.
3. Upload an audio file and share the room code.
4. Join as a Speaker from another browser/device.
5. Explain local download, decoding, readiness and scheduled playback in plain language.
6. Explain practical limitations: device/browser output paths differ, so clock scheduling does not prove sample-accurate acoustic alignment.
7. CTA to launch Sync In It Lite.

Use screenshots or a short demonstration captured from the real product. Do not invent compatibility, performance guarantees, audio formats, file-size limits or provider integrations. Confirm any limits against the active server implementation before publishing them.

## 5. Validation before creating the URL

The map is an initial hypothesis based on product fit and a qualitative search-result review. Search-result presence is not search-volume evidence.

Before publication:

1. Compare the proposed query clusters in Google Trends for India and worldwide; review 12-month and 5-year interest, related queries and geographic differences.
2. Use Google Keyword Planner or another reliable keyword dataset if available; record the source, location, date range and whether figures are ranges or estimates.
3. Once Search Console has enough data, inspect Performance > Search results > Queries and Pages. Look for real impressions and query-to-page ownership before splitting a cluster into more URLs.
4. Reassess the proposed guide if the terms have negligible demand or if the homepage already receives the same queries and adequately satisfies them.

Do not fabricate search volumes or promise rankings.

## 6. Release-status check required

The public frontend currently promotes an Android APK, while the root README and current native-app roadmap describe the new Android client as under development with meaningful capabilities and physical-device validation still outstanding. Verify the release artifact and supported feature set, then align the website and documentation before publishing a dedicated Android SEO page.

The iOS app is documented as not yet implemented. Do not publish an iOS availability page.

## 7. Implementation order

1. Validate the proposed keyword clusters and page ownership.
2. Apply performance improvements to the existing site.
3. Build the proposed guide only after the validation gate passes.
4. Add the new URL to canonical metadata, internal navigation/contextual links and sitemap only when it is published and indexable.
5. Use Search Console to establish a baseline and review clicks, impressions, CTR, queries, pages, country and device trends.

Search Console reports clicks, impressions, CTR and average position, and its Queries and Pages dimensions help assess whether each URL is receiving the intended searches. Treat ranking position as a diagnostic metric, not the sole success measure.
