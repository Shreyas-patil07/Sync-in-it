// SPDX-License-Identifier: Apache-2.0
import { getSignalingConfig } from "@/lib/signaling-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  try {
    const config = getSignalingConfig();
    return Response.json({
      status: "ok",
      service: "sync-in-it-web",
      signaling: {
        valid: true,
        source: config.source,
        protocol: new URL(config.url).protocol.slice(0, -1),
      },
    });
  } catch {
    return Response.json(
      { status: "degraded", service: "sync-in-it-web", error: "Invalid signaling configuration" },
      { status: 503 },
    );
  }
}
