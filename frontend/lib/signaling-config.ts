// SPDX-License-Identifier: Apache-2.0
const DEFAULT_SIGNALING_URL = "wss://sync-in-it.onrender.com/signal";

export function getSignalingConfig(): {
  url: string;
  source: "environment" | "default";
} {
  const configuredUrl = process.env.NEXT_PUBLIC_SIGNALING_URL?.trim();
  const url = new URL(configuredUrl || DEFAULT_SIGNALING_URL);

  if (url.protocol !== "wss:" && url.protocol !== "ws:") {
    throw new Error("NEXT_PUBLIC_SIGNALING_URL must use ws:// or wss://.");
  }
  if (url.username || url.password) {
    throw new Error("NEXT_PUBLIC_SIGNALING_URL must not contain credentials.");
  }

  return {
    url: url.toString(),
    source: configuredUrl ? "environment" : "default",
  };
}
