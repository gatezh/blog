// Checklist shortcode (layouts/_shortcodes/checklist.html): keeps the ticks in
// this browser and copies the list as Markdown. The boxes are in the HTML.

// An element's text as Markdown, keeping inline code.
const itemText = (el: Element): string => {
  const copy = el.cloneNode(true) as Element;
  for (const code of copy.querySelectorAll("code")) code.replaceWith(`\`${code.textContent}\``);
  return copy.textContent?.trim() ?? "";
};

for (const list of document.querySelectorAll<HTMLElement>(".checklist[data-checklist]")) {
  const key = `checklist:${list.dataset.checklist}`;
  // The template writes each item's number ("6.") before its box.
  const items = [...list.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].map((box) => {
    const n = box.previousElementSibling?.textContent ?? "";
    const text = box.nextElementSibling;
    return { box, n, text: text ? itemText(text) : "" };
  });
  const count = list.querySelector<HTMLElement>("[data-count]");
  const copy = list.querySelector<HTMLButtonElement>("[data-copy]");

  // Ticks are kept by item text, so editing the list later doesn't move them.
  let saved: unknown = [];
  try {
    saved = JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch {
    // No localStorage (private browsing): ticks last this visit.
  }
  const ticked = new Set(Array.isArray(saved) ? saved.filter((t) => typeof t === "string") : []);
  for (const { box, text } of items) box.checked = ticked.has(text);

  const update = (): void => {
    const done = items.filter(({ box }) => box.checked);
    if (count) count.textContent = `${done.length} of ${items.length}`;
    try {
      localStorage.setItem(key, JSON.stringify(done.map(({ text }) => text)));
    } catch {
      // As above.
    }
  };
  for (const { box } of items) box.addEventListener("change", update);
  update();

  if (copy) {
    const label = copy.textContent;
    const show = (text: string): void => {
      copy.textContent = text;
      setTimeout(() => (copy.textContent = label), 1500);
    };
    list.classList.add("is-ready");
    copy.addEventListener("click", () => {
      // In page order, so group labels stay above their items.
      const markdown = [...list.children]
        .flatMap((el) => {
          if (el.matches("p")) return [itemText(el)];
          if (!el.matches("ol, ul")) return [];
          return items
            .filter(({ box }) => el.contains(box))
            .map(({ box, n, text }) => `- [${box.checked ? "x" : " "}] ${n} ${text}`)
            .join("\n");
        })
        .join("\n\n");
      navigator.clipboard.writeText(markdown).then(
        () => show("Copied"),
        () => show("Copy failed"),
      );
    });
  }
}

export {};
