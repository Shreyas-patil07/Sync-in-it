// SPDX-License-Identifier: Apache-2.0
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import LegacyPage from "@/components/legacy-page";
import LiteRoomPage from "@/components/lite-room";
import { SITE_NAME } from "@/lib/site-config";

const sections = {
  lite: {
    title: "Lite",
    description: "Create a room and listen together with shared audio, browser-side decoding and scheduled local playback.",
    canonical: "/lite",
    index: true,
  },
  downloads: {
    title: "Legacy Android builds",
    description: "Status of historical Sync In It Android preview builds and the current Lite product.",
    canonical: "/downloads",
    index: false,
  },
} as const;

type Section = keyof typeof sections;
export const dynamicParams = false;

export function generateStaticParams(): Array<{ section: Section }> {
  return (Object.keys(sections) as Section[]).map((section) => ({ section }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ section: string }>;
}): Promise<Metadata> {
  const { section } = await params;
  if (!(section in sections)) {
    return { title: "Not found", robots: { index: false, follow: false } };
  }

  const page = sections[section as Section];
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: page.canonical },
    robots: page.index ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: {
      title: page.title + " | " + SITE_NAME,
      description: page.description,
      url: page.canonical,
      images: [{
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: page.title + " — Sync In It",
      }],
    },
  };
}

export default async function SectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;

  switch (section) {
    case "lite":
      return <LiteRoomPage />;
    case "downloads":
      return <LegacyPage />;
    default:
      notFound();
  }
}
