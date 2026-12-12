// Reading rail (layouts/_partials/reading-rail.html): marks the section being
// read in the contents beside a long post. The rail shows only on wide screens
// (main.css); the progress line along the top is CSS alone (a scroll timeline).

const links = [...document.querySelectorAll<HTMLAnchorElement>(".rail a[href^='#']")];
const headings = links
  .map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))))
  .filter((h): h is HTMLElement => h !== null);

// The current section is the last heading above the top quarter of the window.
// The observer only says when a heading crosses that line; the answer is
// worked out again each time, so a jump past several headings lands right.
const mark = (): void => {
  const line = innerHeight / 4;
  const current = headings.filter((h) => h.getBoundingClientRect().top <= line).at(-1) ?? headings[0];
  for (const a of links) a.toggleAttribute("aria-current", a.hash === `#${current?.id}`);
};

const observer = new IntersectionObserver(mark, { rootMargin: "0px 0px -75% 0px" });
for (const h of headings) observer.observe(h);

export {};
