// SPDX-License-Identifier: Apache-2.0
import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site-config";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE_URL.toString() },
    { url: new URL("/lite", SITE_URL).toString() },
  ];
}
