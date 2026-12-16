/// <reference lib="dom" />
/**
 * Renders the Money on Screen figures and clips from demo.html into the post's
 * images folder. On macOS, from services/www:
 *
 *   bun figures/money-on-screen/render.ts [--gif DIR]
 *
 * Needs Google Chrome (its system sans has the proportional digits the digits
 * figure shows; the devcontainer's has tabular ones) and ffmpeg.
 *
 * Pairs: text column (736px at 2x) and phone (358px at 3x, the `-mobile` files);
 * single cards: phone only; the widget's fallback: column only; the share
 * card (the front matter's `images:`) at 1200 × 630, twice over. Clips are
 * stepped, not filmed, so a re-run gives the same video. --gif also writes
 * GIFs, for the dev.to cross-post.
 */
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium, type Browser, type Page } from "@playwright/test";

const OUT = fileURLToPath(
  new URL("../../content/posts/2026/12/money-on-screen/images", import.meta.url),
);
// Opened as a file: its font URL is relative, as in brand/share-image.html.
const DEMO = new URL("demo.html", import.meta.url).href;
const FPS = 30;
const COLUMN = { width: 736, scale: 2 }; // the blog's text column
const PHONE = { width: 358, scale: 3 }; // an iPhone's 390 less the padding
const SHARE = { width: 1200, scale: 2 }; // the og:image card, 1200 × 630, at 2x

const PAIRS = [
  "tabular-digits",
  "cents-step-back",
  "payment-amount",
  "missing-price",
  "unit-label",
];
const SINGLES = ["summary", "budget-limits", "limit-error"];
// The widget's Markdown fallback: no phone version.
const COLUMN_ONLY = ["bill-split"];

type Action = [at: number, run: (page: Page) => Promise<unknown>];
type Anims = { __anims: Map<Animation, number> };

function ffmpeg(args: string[]): void {
  const { status } = spawnSync("ffmpeg", ["-y", "-loglevel", "error", ...args], {
    stdio: "inherit",
  });
  if (status !== 0) throw new Error(`ffmpeg exited with ${status}`);
}

async function openPage(browser: Browser, size: { width: number; scale: number }): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: size.width, height: 1000 },
    deviceScaleFactor: size.scale,
  });
  await page.goto(DEMO);
  await page.waitForSelector("body[data-ready]", { state: "attached" });
  // Without the web font a screenshot silently uses the fallback, and the
  // digits figure shows the wrong digits. load() finds nothing if it failed.
  const loaded = await page.evaluate(
    async () => (await document.fonts.load('600 12px "JetBrains Mono"')).length,
  );
  if (!loaded) throw new Error("JetBrains Mono did not load; the figures would use a fallback");
  // No blinking caret: it would flicker between frames.
  await page.addStyleTag({ content: "input { caret-color: transparent !important; }" });
  return page;
}

const figure = (page: Page, name: string) => page.locator(`figure[data-fig="${name}"]`);

// Shows what was just done, in the figure's label row.
const act = (page: Page, name: string, text: string) =>
  figure(page, name)
    .locator("[data-action]")
    .evaluate((el, t) => void (el.textContent = t), text);

const blur = (page: Page) =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

// Steps through `length` seconds at FPS, running each action when its time
// comes, and encodes the frames to `file` (and a GIF in `gif`, if given).
async function record(
  page: Page,
  name: string,
  length: number,
  actions: Action[],
  file: string,
  poster: number,
  gif?: string,
): Promise<void> {
  const queue = [...actions].sort((a, b) => a[0] - b[0]);
  const frames = await mkdtemp(join(tmpdir(), "frames-"));
  await page.evaluate(() => void ((window as unknown as Anims).__anims = new Map()));
  try {
    for (let f = 0; f < Math.round(length * FPS); f++) {
      const t = f / FPS;
      while (queue.length && queue[0][0] <= t + 1e-6) {
        const [at, run] = queue.shift()!;
        await run(page);
        await page.evaluate((at) => {
          const anims = (window as unknown as Anims).__anims;
          for (const a of document.getAnimations().filter((a) => !anims.has(a))) {
            a.pause();
            anims.set(a, at);
          }
        }, at);
      }
      await page.evaluate((t) => {
        for (const [a, at] of (window as unknown as Anims).__anims)
          a.currentTime = Math.max(0, (t - at) * 1000);
      }, t);
      const png = join(frames, `${String(f).padStart(4, "0")}.png`);
      await figure(page, name).screenshot({ path: png });
      if (f === Math.round(poster * FPS)) await copyFile(png, file.replace(/\.mp4$/, ".png"));
    }
    const input = ["-framerate", String(FPS), "-i", join(frames, "%04d.png")];
    // H.264, which every browser plays inline; BT.709-tagged so colours match
    // the stills; faststart so it plays before it has loaded.
    ffmpeg([
      ...input,
      "-vf",
      "pad=ceil(iw/2)*2:ceil(ih/2)*2:color=#f5f5f0,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
      "-c:v",
      "libx264",
      "-preset",
      "veryslow",
      "-crf",
      "20",
      "-tune",
      "animation",
      "-colorspace",
      "bt709",
      "-color_primaries",
      "bt709",
      "-color_trc",
      "bt709",
      "-movflags",
      "+faststart",
      "-an",
      file,
    ]);
    if (gif) {
      // 25 fps (GIF delays are whole hundredths), at most 1360px wide (twice
      // dev.to's column), one palette per clip, no dithering.
      await mkdir(gif, { recursive: true });
      ffmpeg([
        ...input,
        "-filter_complex",
        "fps=25,scale='min(iw,1360)':-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none",
        "-loop",
        "0",
        join(gif, basename(file).replace(/\.mp4$/, ".gif")),
      ]);
    }
  } finally {
    await rm(frames, { recursive: true, force: true });
  }
}

// Logo revisions goes 3 → 4 → 3; each change tints the figures it moved.
function invoiceClip(page: Page, file: string, gif?: string): Promise<void> {
  const name = "changed-figures";
  const qty = '[data-invoice="base"] input.qty[data-line="1"]';
  return record(
    page,
    name,
    8.2,
    [
      [
        0.6,
        async (p) => {
          await act(p, name, "qty 3 to 4");
          await p.focus(qty);
          await p.evaluate(() => (document.activeElement as HTMLInputElement).select());
        },
      ],
      [1.0, (p) => p.fill(qty, "4")],
      [
        4.6,
        async (p) => {
          await act(p, name, "qty 4 to 3");
          await p.fill(qty, "3");
        },
      ],
      [
        7.4,
        async (p) => {
          await act(p, name, "");
          await blur(p);
        },
      ],
    ],
    file,
    1.5,
    gif,
  );
}

// A money field: focus selects the plain number, typing replaces it, Escape
// puts it back, leaving formats it again.
function focusClip(page: Page, file: string, gif?: string): Promise<void> {
  const name = "focused-amount";
  return record(
    page,
    name,
    7.0,
    [
      [
        1.2,
        async (p) => {
          await act(p, name, "click");
          await p.focus("#focus-amount");
        },
      ],
      [
        2.4,
        async (p) => {
          await act(p, name, "type 980");
          await p.keyboard.type("9");
        },
      ],
      [2.6, (p) => p.keyboard.type("8")],
      [2.8, (p) => p.keyboard.type("0")],
      [
        4.2,
        async (p) => {
          await act(p, name, "Esc");
          await p.keyboard.press("Escape");
        },
      ],
      [
        5.6,
        async (p) => {
          await act(p, name, "click away");
          await blur(p);
        },
      ],
      [6.99, (p) => act(p, name, "")],
    ],
    file,
    1.6,
    gif,
  );
}

const { gif } = parseArgs({ options: { gif: { type: "string" } } }).values;
if (spawnSync("ffmpeg", ["-version"]).status !== 0) throw new Error("ffmpeg is not on PATH.");
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
try {
  const column = await openPage(browser, COLUMN);
  const phone = await openPage(browser, PHONE);
  for (const name of PAIRS) {
    await figure(column, name).screenshot({ path: join(OUT, `${name}.png`) });
    await figure(phone, name).screenshot({ path: join(OUT, `${name}-mobile.png`) });
  }
  for (const name of SINGLES)
    await figure(phone, name).screenshot({ path: join(OUT, `${name}.png`) });
  for (const name of COLUMN_ONLY)
    await figure(column, name).screenshot({ path: join(OUT, `${name}.png`) });
  const share = await openPage(browser, SHARE);
  await figure(share, "share-card").screenshot({ path: join(OUT, "share-card.png") });

  // Each clip on a fresh page, so it starts from the demo's own state.
  await invoiceClip(await openPage(browser, COLUMN), join(OUT, "changed-figures.mp4"), gif);
  await invoiceClip(await openPage(browser, PHONE), join(OUT, "changed-figures-mobile.mp4"));
  await focusClip(await openPage(browser, PHONE), join(OUT, "focused-amount.mp4"), gif);
} finally {
  await browser.close();
}
