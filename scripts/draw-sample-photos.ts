// Dev only: draws one simple picture for each sample item and saves it as
// seed/photos/<slug>.jpg. Run with `npm run draw-photos` after you change
// seed/products.json. The owners replace these drawings with real photos.

import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

interface SeedItem {
  slug: string;
  kind: string;
}

const root = fileURLToPath(new URL('..', import.meta.url));
const items = JSON.parse(readFileSync(`${root}seed/products.json`, 'utf8')) as SeedItem[];
const outDir = `${root}seed/photos`;

const BACKGROUND = '#f6f1e7';
const LINE = '#2f4f3a';
const LEAF_COLORS: Record<string, string> = {
  green: '#6a9a3c',
  black: '#4a2f22',
  oolong: '#b47b2d',
  herbal: '#8c5a9b',
};

function leaf(color: string): string {
  return `
    <circle cx="300" cy="300" r="215" fill="${color}" opacity="0.14"/>
    <g transform="rotate(-35 300 300)">
      <path d="M300 105 C 425 200 425 400 300 495 C 175 400 175 200 300 105 Z" fill="${color}"/>
      <g stroke="${BACKGROUND}" stroke-linecap="round" fill="none" opacity="0.7">
        <path d="M300 130 L300 470" stroke-width="7"/>
        <path d="M300 225 L360 185 M300 295 L372 248 M300 365 L360 325
                 M300 225 L240 185 M300 295 L228 248 M300 365 L240 325" stroke-width="5"/>
      </g>
    </g>`;
}

function teapot(): string {
  return `
    <circle cx="300" cy="300" r="215" fill="${LINE}" opacity="0.08"/>
    <g fill="none" stroke="${LINE}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round">
      <ellipse cx="300" cy="345" rx="145" ry="115"/>
      <path d="M235 235 Q300 195 365 235"/>
      <circle cx="300" cy="195" r="16"/>
      <path d="M160 320 Q105 300 95 235"/>
      <path d="M440 290 Q515 295 505 365 Q497 410 438 400"/>
    </g>`;
}

function cup(): string {
  return `
    <circle cx="300" cy="300" r="215" fill="${LINE}" opacity="0.08"/>
    <g fill="none" stroke="${LINE}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round">
      <path d="M170 250 L430 250 L405 420 Q400 450 370 450 L230 450 Q200 450 195 420 Z"/>
      <path d="M425 285 Q500 285 490 345 Q482 390 412 385"/>
      <path d="M125 480 L475 480"/>
      <path d="M260 215 Q245 185 265 160 M330 215 Q315 185 335 160"/>
    </g>`;
}

function drawing(item: SeedItem): string {
  const body =
    item.kind === 'teaware' ? (item.slug.includes('konvice') ? teapot() : cup()) : leaf(LEAF_COLORS[item.kind]!);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
    <rect width="600" height="600" fill="${BACKGROUND}"/>${body}</svg>`;
}

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
  for (const item of items) {
    await page.setContent(`<html><body style="margin:0">${drawing(item)}</body></html>`);
    await page.screenshot({ path: `${outDir}/${item.slug}.jpg`, type: 'jpeg', quality: 80 });
    console.log(`drew seed/photos/${item.slug}.jpg`);
  }
} finally {
  await browser.close();
}
