// SPDX-License-Identifier: Apache-2.0
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';

const frontendRoot = fileURLToPath(new URL('..', import.meta.url));
const distRoot = path.join(frontendRoot, 'dist');
const siteUrl = 'https://syncmp3.vercel.app';

function replaceRequired(source, pattern, replacement, label) {
  const updated = source.replace(pattern, replacement);
  if (updated === source) {
    throw new Error(`Could not update ${label} in the generated HTML shell.`);
  }
  return updated;
}

function createClientRouteShell(template, { title, description, route }) {
  let html = template;

  html = replaceRequired(
    html,
    /<div id="root"><\/div>/,
    '<div id="root"></div>',
    'the client root'
  );
  html = replaceRequired(
    html,
    /<title>[\s\S]*?<\/title>/,
    `<title>${title}</title>`,
    'the document title'
  );
  html = replaceRequired(
    html,
    /<meta\s+name="description"[\s\S]*?\/>/,
    `<meta name="description" content="${description}" />`,
    'the meta description'
  );
  html = replaceRequired(
    html,
    /<meta name="robots"[^>]*\/>/,
    '<meta name="robots" content="noindex, follow" />',
    'the robots directive'
  );
  html = html.replace(/<link rel="canonical"[^>]*\/>/, '');
  html = replaceRequired(
    html,
    /<meta property="og:title"[^>]*\/>/,
    `<meta property="og:title" content="${title}" />`,
    'the Open Graph title'
  );
  html = replaceRequired(
    html,
    /<meta\s+property="og:description"[\s\S]*?\/>/,
    `<meta property="og:description" content="${description}" />`,
    'the Open Graph description'
  );
  html = replaceRequired(
    html,
    /<meta property="og:url"[^>]*\/>/,
    `<meta property="og:url" content="${siteUrl}${route}" />`,
    'the Open Graph URL'
  );
  html = replaceRequired(
    html,
    /<meta name="twitter:title"[^>]*\/>/,
    `<meta name="twitter:title" content="${title}" />`,
    'the Twitter title'
  );
  html = replaceRequired(
    html,
    /<meta\s+name="twitter:description"[\s\S]*?\/>/,
    `<meta name="twitter:description" content="${description}" />`,
    'the Twitter description'
  );

  return html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '');
}

const vite = await createServer({
  configFile: path.join(frontendRoot, 'vite.config.ts'),
  root: frontendRoot,
  mode: 'production',
  appType: 'custom',
  logLevel: 'error',
  server: { middlewareMode: true },
});

try {
  const { default: App } = await vite.ssrLoadModule('/src/App.tsx');
  const renderedHome = renderToString(React.createElement(App));

  const indexPath = path.join(distRoot, 'index.html');
  const template = await readFile(indexPath, 'utf8');
  const rootPlaceholder = '<div id="root"></div>';

  if (!template.includes(rootPlaceholder)) {
    throw new Error('The built HTML is missing the expected #root placeholder.');
  }

  const prerenderedHome = template.replace(
    rootPlaceholder,
    `<div id="root">${renderedHome}</div>`
  );

  if (!prerenderedHome.includes('id="hero-title"') ||
      !prerenderedHome.includes('Listen to music together.')) {
    throw new Error('Homepage prerender validation failed: expected primary heading was not rendered.');
  }

  await writeFile(indexPath, prerenderedHome, 'utf8');

  const liteHtml = createClientRouteShell(template, {
    title: 'Sync In It Lite — Shared Listening Rooms in Your Browser',
    description: 'Open Sync In It Lite to create or join a shared listening room and control local playback across connected devices.',
    route: '/lite',
  });
  const downloadsHtml = createClientRouteShell(template, {
    title: 'Legacy Android Downloads | Sync In It',
    description: 'Information about legacy Sync In It Android builds and the current product direction.',
    route: '/downloads',
  });

  await Promise.all([
    writeFile(path.join(distRoot, 'lite.html'), liteHtml, 'utf8'),
    writeFile(path.join(distRoot, 'downloads.html'), downloadsHtml, 'utf8'),
  ]);

  console.info('Prerendered / with React HTML; generated client shells for /lite and /downloads.');
} finally {
  await vite.close();
}
