// SPDX-License-Identifier: Apache-2.0
import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "Sync In It — listen together across devices";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "76px 84px",
        background: "#111315",
        color: "#f1f2f3",
        fontFamily: "Arial, sans-serif",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, color: "#b8bdc2", fontSize: 22, letterSpacing: 5 }}>
          SYNC IN IT <span style={{ color: "#70777d" }}>/</span> LITE
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 76, fontWeight: 650, letterSpacing: -4, lineHeight: 1.05 }}>Listen together.</div>
          <div style={{ fontSize: 34, color: "#aeb4ba", letterSpacing: -1 }}>One source. Many listeners.</div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid #3a3f43", paddingTop: 22, color: "#93999f", fontSize: 18 }}>
          <span>Shared audio / Local playback</span><span>sync-in-it.vercel.app</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
