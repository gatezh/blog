// Reading rail (layouts/_partials/reading-rail.html): marks the section being
// read. The progress line is CSS alone (a scroll timeline).

const entries = [...document.querySelectorAll<HTMLAnchorElement>(".rail a[href^='#']")]
  .map((link) => ({ link, heading: document.getElementById(decodeURIComponent(link.hash.slice(1))) }))
  .filter((e): e is { link: HTMLAnchorElement; heading: HTMLElement } => e.heading !== null);

// The current section is the last heading above the top quarter of the window,
// worked out afresh each time, so a jump past several headings lands right.
const mark = (): void => {
  const line = innerHeight / 4;
  const current = entries.filter((e) => e.heading.getBoundingClientRect().top <= line).at(-1) ?? entries[0];
  // An empty aria-current means false, so it gets a value: the reader's location.
  for (const e of entries) {
    if (e === current) e.link.setAttribute("aria-current", "location");
    else e.link.removeAttribute("aria-current");
  }
};

const observer = new IntersectionObserver(mark, { rootMargin: "0px 0px -75% 0px" });
for (const e of entries) observer.observe(e.heading);

export {};
