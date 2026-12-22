import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function parseHslToken(cssBlock: string, name: string): [number, number, number] {
  const match = cssBlock.match(
    new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%;`),
  );
  assert.ok(match, `Expected CSS variable --${name}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sat = s / 100;
  const light = l / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = light - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  return [r + m, g + m, b + m];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const linearize = (v: number) =>
    v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

function contrastRatio(
  a: [number, number, number],
  b: [number, number, number],
): number {
  const la = relativeLuminance(hslToRgb(...a));
  const lb = relativeLuminance(hslToRgb(...b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const globalsCss = readFileSync(
  new URL("../../app/globals.css", import.meta.url),
  "utf8",
);

test("light and dark palettes satisfy WCAG AA contrast and VSU dark forest theme", () => {
  const rootMatch = globalsCss.match(/:root\s*\{([\s\S]*?)\n\s*\}/);
  const darkMatch = globalsCss.match(/\.dark\s*\{([\s\S]*?)\n\s*\}/);
  assert.ok(rootMatch, "Expected :root block");
  assert.ok(darkMatch, "Expected .dark block");

  const rootBlock = rootMatch[1];
  const darkBlock = darkMatch[1];

  const lightBackground = parseHslToken(rootBlock, "background");
  const lightMuted = parseHslToken(rootBlock, "muted");
  const lightMutedFg = parseHslToken(rootBlock, "muted-foreground");
  const lightPrimary = parseHslToken(rootBlock, "primary");
  const lightPrimaryFg = parseHslToken(rootBlock, "primary-foreground");
  const lightDestructive = parseHslToken(rootBlock, "destructive");
  const lightDestructiveFg = parseHslToken(rootBlock, "destructive-foreground");

  assert.ok(
    contrastRatio(lightMutedFg, [0, 0, 100]) >= 6.2,
    "Light --muted-foreground contrast on white must be >= 6.2:1",
  );
  assert.ok(
    contrastRatio(lightMutedFg, lightBackground) >= 5.8,
    "Light --muted-foreground contrast on --background must be >= 5.8:1",
  );
  assert.ok(
    contrastRatio(lightMutedFg, lightMuted) >= 4.5,
    "Light --muted-foreground contrast on --muted must be >= 4.5:1 (WCAG AA)",
  );
  assert.ok(
    contrastRatio(lightPrimary, lightPrimaryFg) >= 4.9,
    "Light --primary contrast with foreground must be >= 4.9:1",
  );
  assert.ok(
    contrastRatio(lightDestructive, lightDestructiveFg) >= 4.8,
    "Light --destructive contrast with foreground must be >= 4.8:1",
  );

  const darkBg = parseHslToken(darkBlock, "background");
  const darkFg = parseHslToken(darkBlock, "foreground");
  const darkCard = parseHslToken(darkBlock, "card");
  const darkPrimary = parseHslToken(darkBlock, "primary");
  const darkPrimaryFg = parseHslToken(darkBlock, "primary-foreground");
  const darkAccent = parseHslToken(darkBlock, "accent");
  const darkAccentFg = parseHslToken(darkBlock, "accent-foreground");
  const darkMutedFg = parseHslToken(darkBlock, "muted-foreground");
  const darkDestructive = parseHslToken(darkBlock, "destructive");
  const darkDestructiveFg = parseHslToken(darkBlock, "destructive-foreground");

  // Forest-charcoal surfaces + emerald primary + gold accent (not flat grayscale)
  assert.ok(darkBg[1] > 0, "Dark --background must not be flat grayscale");
  assert.ok(darkPrimary[1] >= 40, "Dark --primary must be vibrant emerald");
  assert.ok(darkAccent[1] >= 60, "Dark --accent must be warm gold");

  assert.ok(contrastRatio(darkFg, darkBg) >= 7.0);
  assert.ok(contrastRatio(darkPrimary, darkPrimaryFg) >= 4.5);
  assert.ok(contrastRatio(darkPrimary, darkCard) >= 4.5);
  assert.ok(contrastRatio(darkAccent, darkAccentFg) >= 4.5);
  assert.ok(contrastRatio(darkMutedFg, darkCard) >= 4.5);
  assert.ok(
    contrastRatio(darkDestructive, darkDestructiveFg) >= 4.5,
    "Dark --destructive button contrast with --destructive-foreground must be >= 4.5:1 (WCAG AA)",
  );
  assert.ok(
    contrastRatio(darkDestructive, darkBg) >= 4.5,
    "Dark --destructive text contrast on --background must be >= 4.5:1 (WCAG AA)",
  );
  assert.ok(
    contrastRatio(darkDestructive, darkCard) >= 4.5,
    "Dark --destructive text contrast on --card must be >= 4.5:1 (WCAG AA)",
  );
});

test("globals.css uses valid modern hsl() scrollbar alpha syntax and styles dark .rbc-overlay", () => {
  assert.doesNotMatch(globalsCss, /hsla\(var\(--foreground\),/);
  assert.match(globalsCss, /hsl\(var\(--foreground\)\s*\/\s*0\.3\)/);
  assert.match(globalsCss, /hsl\(var\(--foreground\)\s*\/\s*0\.28\)/);
  assert.match(globalsCss, /hsl\(var\(--foreground\)\s*\/\s*0\.35\)/);
  assert.match(globalsCss, /\.dark\s+\.rbc-overlay\s*\{/);
});

test("components.json and UI primitives use valid Tailwind v3 classes", () => {
  const componentsJson = JSON.parse(
    readFileSync(new URL("../../components.json", import.meta.url), "utf8"),
  ) as { tailwind: { config: string } };
  assert.equal(componentsJson.tailwind.config, "tailwind.config.ts");

  const skeleton = readFileSync(new URL("./skeleton.tsx", import.meta.url), "utf8");
  const scrollArea = readFileSync(new URL("./scroll-area.tsx", import.meta.url), "utf8");
  const tooltip = readFileSync(new URL("./tooltip.tsx", import.meta.url), "utf8");
  const popover = readFileSync(new URL("./popover.tsx", import.meta.url), "utf8");
  const sheet = readFileSync(new URL("./sheet.tsx", import.meta.url), "utf8");
  const toggle = readFileSync(new URL("./toggle.tsx", import.meta.url), "utf8");
  const toggleGroup = readFileSync(new URL("./toggle-group.tsx", import.meta.url), "utf8");
  const dialog = readFileSync(new URL("./dialog.tsx", import.meta.url), "utf8");

  assert.match(skeleton, /\bbg-muted\b/);
  assert.doesNotMatch(skeleton, /\bbg-accent\b/);

  assert.match(scrollArea, /\bbg-border\b/);
  assert.doesNotMatch(scrollArea, /data-slot="scroll-area-thumb"[\s\S]*bg-transparent/);

  assert.match(tooltip, /\bz-\[4000\]/);
  assert.doesNotMatch(tooltip, /\bz-50\b/);
  assert.match(tooltip, /origin-\[var\(--radix-tooltip-content-transform-origin\)\]/);
  assert.doesNotMatch(tooltip, /origin-\(--/);

  assert.match(popover, /\boutline-none\b/);
  assert.doesNotMatch(popover, /\boutline-hidden\b/);
  assert.match(popover, /origin-\[var\(--radix-popover-content-transform-origin\)\]/);
  assert.doesNotMatch(popover, /origin-\(--/);

  assert.match(sheet, /\bfocus:outline-none\b/);
  assert.doesNotMatch(sheet, /\boutline-hidden\b/);
  assert.match(sheet, /motion-reduce:!animate-none/);
  assert.match(sheet, /motion-reduce:!transition-none/);

  assert.match(toggle, /\bshadow-sm\b/);
  assert.doesNotMatch(toggle, /\bshadow-xs\b/);
  assert.match(toggle, /aria-\[invalid=true\]:/);
  assert.doesNotMatch(toggle, /\baria-invalid:/);

  assert.match(toggleGroup, /shadow-sm/);
  assert.doesNotMatch(toggleGroup, /\bshadow-xs\b/);

  assert.match(dialog, /w-\[calc\(100%-2rem\)\]/);
});

test("student detail/info pages and sheets preserve landmark, heading, and close-button ergonomics", () => {
  const boardingDetailPage = readFileSync(
    new URL("../../app/(student)/boarding-houses/[slug]/page.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    boardingDetailPage,
    /<main\b/,
    "BoardingHouseDetailPage must not nest <main> inside StudentLayout",
  );
  assert.match(boardingDetailPage, /<article\s+className="min-w-0 space-y-5">/);

  const infoPage = readFileSync(
    new URL("../../app/(student)/info/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(infoPage, /<h1\b/);
  assert.match(infoPage, /<h2\b/);

  const facilitySheet = readFileSync(
    new URL("../../components/facility/facility-sheet.tsx", import.meta.url),
    "utf8",
  );
  const header = readFileSync(
    new URL("../../components/facility/facility-header.tsx", import.meta.url),
    "utf8",
  );
  assert.match(header, /\bpr-12\b/);
  assert.match(header, /<DialogTitle\b/);
  assert.match(facilitySheet, /\[&>button\]:size-11/);
  assert.ok(facilitySheet.indexOf("<ActionButtons ") > facilitySheet.indexOf("<FacilityHeader "));
  assert.ok(facilitySheet.indexOf("<CampusPhotos ") > facilitySheet.indexOf("<ActionButtons "));
  assert.doesNotMatch(facilitySheet + header, /Upload photo|onAddPhoto|requestUpload/);
});
