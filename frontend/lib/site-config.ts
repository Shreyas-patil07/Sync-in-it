// SPDX-License-Identifier: Apache-2.0
export const SITE_NAME = "Sync In It";
export const SITE_DESCRIPTION =
  "Sync In It Lite is a multi-device listening experience with shared audio, browser-side decoding, room timing and per-device playback controls.";

export const SITE_URL = new URL(
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://sync-in-it.vercel.app",
);
