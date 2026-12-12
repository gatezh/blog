# /// script
# requires-python = ">=3.13"
# dependencies = ["playwright==1.65.3"]
# ///
"""Renders the figures and clips of the "Money on Screen" post from demo.html into the
post's images folder (content/posts/2026/12/money-on-screen/images):

    uv run services/www/figures/money-on-screen/render.py [--gif DIR]

Each figure is drawn for two widths, so its text is read at about its real size:
the blog's text column (736 CSS px, captured at 2x) and an iPhone's (358, at 3x),
where pairs stack. Figures that are one card are phone-sized already and get one
image. The post's cfimage and video shortcodes swap in `-mobile` below 640 px.

    stills  tabular-digits, cents-step-back, bill-split, payment-amount, missing-price,
            unit-label
            (+ -mobile); summary, budget-limits, limit-error (one size)
    clips   changed-figures.mp4 (+ -mobile.mp4), focused-amount.mp4; each clip's
            poster is <name>.png (+ -mobile.png), a frame that makes the point on its own

--gif also writes the clips as GIFs to DIR, for the dev.to cross-post (dev.to won't
play an MP4 from another site). They are not for the blog.

Runs on macOS: needs uv, Google Chrome (Playwright drives the installed one, so the
labels use the system font) and ffmpeg. Rejected: a Bun script with the devcontainer's
Chromium, like brand/render.ts. The devcontainer has no ffmpeg, and its system
sans-serif has tabular digits, which would flatten the proportional-digits figure.

Clip frames are stepped, not filmed: at each event the page is driven (focus, type, a
key), every new animation is paused, and each frame seeks them to its own time, so a
re-run gives the same video."""

import argparse
import shutil
import subprocess
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import Browser, Page, sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = ROOT / "services/www/content/posts/2026/12/money-on-screen/images"
DEMO = "/services/www/figures/money-on-screen/demo.html"
FPS = 30
COLUMN = (736, 2)  # the blog's text column, max-w-3xl less its padding
PHONE = (358, 3)  # an iPhone's 390 less the same padding

PAIRS = ["tabular-digits", "cents-step-back", "bill-split", "payment-amount", "missing-price", "unit-label"]
SINGLES = ["summary", "budget-limits", "limit-error"]


def serve() -> str:
    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *args) -> None:
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{server.server_port}{DEMO}"


def open_page(browser: Browser, url: str, size: tuple[int, int]) -> Page:
    width, scale = size
    page = browser.new_page(viewport={"width": width, "height": 1000}, device_scale_factor=scale)
    page.goto(url)
    page.wait_for_selector("body[data-ready]", state="attached")
    # No blinking caret: it would flicker between frames.
    page.add_style_tag(content="input { caret-color: transparent !important; }")
    return page


def figure(page: Page, name: str):
    return page.locator(f'figure[data-fig="{name}"]')


def act(page: Page, name: str, text: str) -> None:
    """Show what was just done, in the figure's label row."""
    figure(page, name).locator("[data-action]").evaluate("(el, t) => (el.textContent = t)", text)


def blur(page: Page) -> None:
    page.evaluate("document.activeElement.blur()")


def record(page: Page, name: str, length: float, events, out: Path, poster: float | None, gif: Path | None) -> None:
    """Step through `length` seconds at FPS, firing each (time, action) when its time
    comes, and encode the frames to `out` (and a GIF, when asked)."""
    el = figure(page, name)
    page.evaluate("window.__anims = new Map()")
    events = sorted(events, key=lambda e: e[0])
    with tempfile.TemporaryDirectory() as tmp:
        frames = Path(tmp)
        for f in range(round(length * FPS)):
            t = f / FPS
            while events and events[0][0] <= t + 1e-6:
                at, action = events.pop(0)
                action(page)
                page.evaluate(
                    """at => { for (const a of document.getAnimations())
                         if (!__anims.has(a)) { a.pause(); __anims.set(a, at); } }""",
                    at,
                )
            page.evaluate("t => { for (const [a, at] of __anims) a.currentTime = Math.max(0, (t - at) * 1000); }", t)
            el.screenshot(path=frames / f"{f:04d}.png")
            if poster is not None and f == round(poster * FPS):
                shutil.copy(frames / f"{f:04d}.png", out.with_suffix(".png"))
        mp4(frames, out)
        if gif:
            to_gif(frames, gif / out.with_suffix(".gif").name)


def mp4(frames: Path, out: Path) -> None:
    """H.264 in MP4, the one format every browser plays inline; BT.709 tagged so the
    colours match the stills; faststart so it begins before it has loaded."""
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", str(frames / "%04d.png"),
         "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2:color=#f5f5f0,"
                "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
         "-c:v", "libx264", "-preset", "veryslow", "-crf", "20", "-tune", "animation",
         "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
         "-movflags", "+faststart", "-an", str(out)],
        check=True,
    )


def to_gif(frames: Path, out: Path) -> None:
    """A looping GIF from the same lossless frames. 25 fps, because GIF delays are whole
    hundredths of a second and 30 fps would play slow; at most 1360 px wide, twice
    dev.to's ~680 px column; one palette per clip, from every frame, so the fading tint
    keeps its yellows; no dithering, so flat UI stays flat."""
    out.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", str(frames / "%04d.png"),
         "-filter_complex",
         "fps=25,scale='min(iw,1360)':-1:flags=lanczos,split[a][b];"
         "[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none",
         "-loop", "0", str(out)],
        check=True,
    )


def invoice_clip(page: Page, out: Path, poster: float | None, gif: Path | None) -> None:
    """Logo revisions goes 3 -> 4 -> 3. Each change tints the figures it moved (held 1 s,
    faded over 1.5 s); the loop ends where it began."""
    qty = '[data-invoice="base"] input.qty[data-line="1"]'
    record(
        page, "changed-figures", 8.2,
        [
            (0.6, lambda p: (act(p, "changed-figures", "qty 3 to 4"), p.focus(qty), p.evaluate("document.activeElement.select()"))),
            (1.0, lambda p: p.fill(qty, "4")),
            (4.6, lambda p: (act(p, "changed-figures", "qty 4 to 3"), p.fill(qty, "3"))),
            (7.4, lambda p: (act(p, "changed-figures", ""), blur(p))),
        ],
        out, poster, gif,
    )


def focus_clip(page: Page, out: Path, poster: float | None, gif: Path | None) -> None:
    """A money field: focus shows the plain number selected, typing replaces it, Escape
    puts it back, leaving formats it again."""
    name = "focused-amount"
    record(
        page, name, 7.0,
        [
            (1.2, lambda p: (act(p, name, "click"), p.focus("#focus-amount"))),
            (2.4, lambda p: (act(p, name, "type 980"), p.keyboard.type("9"))),
            (2.6, lambda p: p.keyboard.type("8")),
            (2.8, lambda p: p.keyboard.type("0")),
            (4.2, lambda p: (act(p, name, "Esc"), p.keyboard.press("Escape"))),
            (5.6, lambda p: (act(p, name, "click away"), blur(p))),
            (6.99, lambda p: act(p, name, "")),
        ],
        out, poster, gif,
    )


def main() -> None:
    args = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    args.add_argument("--gif", type=Path, metavar="DIR", help="also write the clips as GIFs here (dev.to)")
    gif = args.parse_args().gif
    if not shutil.which("ffmpeg"):
        raise SystemExit("ffmpeg is not on PATH.")
    OUT.mkdir(parents=True, exist_ok=True)
    url = serve()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        column, phone = open_page(browser, url, COLUMN), open_page(browser, url, PHONE)
        for name in PAIRS:
            figure(column, name).screenshot(path=OUT / f"{name}.png")
            figure(phone, name).screenshot(path=OUT / f"{name}-mobile.png")
        for name in SINGLES:
            figure(phone, name).screenshot(path=OUT / f"{name}.png")

        # Each clip on a fresh page, so it starts from the demo's own state.
        invoice_clip(open_page(browser, url, COLUMN), OUT / "changed-figures.mp4", 1.5, gif)
        invoice_clip(open_page(browser, url, PHONE), OUT / "changed-figures-mobile.mp4", 1.5, None)
        focus_clip(open_page(browser, url, PHONE), OUT / "focused-amount.mp4", 1.6, gif)
        browser.close()


if __name__ == "__main__":
    main()
