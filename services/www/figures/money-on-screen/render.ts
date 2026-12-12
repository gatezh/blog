/// <reference lib="dom" />
/**
 * Renders the Money on Screen figures and clips from demo.html into the post's
 * images folder. On macOS, from services/www:
 *
 *   bun figures/money-on-screen/render.ts [--gif DIR]
 *
 * Needs Google Chrome, so the labels use the system font, whose digits are
 * proportional, and ffmpeg. Not the devcontainer: it has no ffmpeg, and its
 * sans-serif has tabular digits, which would flatten the digits figure.
 *
 * Pairs are drawn for the text column (736px at 2x) and a phone (358px at 3x);
 * single cards once, at phone size. The cfimage and video shortcodes use
 * `-mobile` below 640px. Clips are stepped, not filmed: each new animation is
 * paused and seeked per frame, so a re-run gives the same video. --gif also
 * writes the clips as GIFs, for the dev.to cross-post.
 */
import { spawnSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium, type Browser, type Page } from "@playwright/test";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const OUT = join(ROOT, "services/www/content/posts/2026/12/money-on-screen/images");
const DEMO = "/services/www/figures/money-on-screen/demo.html";
const FPS = 30;
const COLUMN = { width: 736, scale: 2 }; // the blog's text column
const PHONE = { width: 358, scale: 3 }; // an iPhone's 390 less the padding

const PAIRS = [
  "tabular-digits",
  "cents-step-back",
  "bill-split",
  "payment-amount",
  "missing-price",
  "unit-label",
];
const SINGLES = ["summary", "budget-limits", "limit-error"];

type Action = [at: number, run: (page: Page) => Promise<unknown>];
type Anims = { __anims: Map<Animation, number> };

function ffmpeg(args: string[]): void {
  const { status } = spawnSync("ffmpeg", ["-y", "-loglevel", "error", ...args], {
    stdio: "inherit",
  });
  if (status !== 0) throw new Error(`ffmpeg exited with ${status}`);
}

// Serves the repository root: demo.html loads the blog's font from services/www/static.
async function serve(): Promise<{ url: string; close: () => void }> {
  const server = createServer(async (req, res) => {
    const path = join(
      ROOT,
      normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname)),
    );
    const file = await stat(path).catch(() => null);
    if (!path.startsWith(ROOT) || !file?.isFile()) return void res.writeHead(404).end();
    res.writeHead(200, {
      "content-type": path.endsWith(".html") ? "text/html" : "application/octet-stream",
    });
    createReadStream(path).pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}${DEMO}`, close: () => server.close() };
}

async function openPage(
  browser: Browser,
  url: string,
  size: { width: number; scale: number },
): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: size.width, height: 1000 },
    deviceScaleFactor: size.scale,
  });
  await page.goto(url);
  await page.waitForSelector("body[data-ready]", { state: "attached" });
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
const server = await serve();
const browser = await chromium.launch({ channel: "chrome" });
try {
  const column = await openPage(browser, server.url, COLUMN);
  const phone = await openPage(browser, server.url, PHONE);
  for (const name of PAIRS) {
    await figure(column, name).screenshot({ path: join(OUT, `${name}.png`) });
    await figure(phone, name).screenshot({ path: join(OUT, `${name}-mobile.png`) });
  }
  for (const name of SINGLES)
    await figure(phone, name).screenshot({ path: join(OUT, `${name}.png`) });

  // Each clip on a fresh page, so it starts from the demo's own state.
  await invoiceClip(
    await openPage(browser, server.url, COLUMN),
    join(OUT, "changed-figures.mp4"),
    gif,
  );
  await invoiceClip(
    await openPage(browser, server.url, PHONE),
    join(OUT, "changed-figures-mobile.mp4"),
  );
  await focusClip(await openPage(browser, server.url, PHONE), join(OUT, "focused-amount.mp4"), gif);
} finally {
  await browser.close();
  server.close();
}
