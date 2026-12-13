// Checklist shortcode (layouts/_shortcodes/checklist.html): keeps the ticks in
// this browser and copies the list as Markdown. The boxes are in the HTML.

// An item's text as Markdown, keeping inline code.
const itemText = (li: Element): string => {
  const copy = li.cloneNode(true) as Element;
  for (const code of copy.querySelectorAll("code")) code.replaceWith(`\`${code.textContent}\``);
  return copy.textContent?.trim() ?? "";
};

for (const list of document.querySelectorAll<HTMLElement>(".checklist[data-checklist]")) {
  const key = `checklist:${list.dataset.checklist}`;
  const items = [...list.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].map((box) => {
    const li = box.closest("li");
    const ol = li?.closest("ol");
    // An <ol start="6"> counts on from 6.
    const n = li && ol ? ol.start + [...ol.children].indexOf(li) : 0;
    return { box, n, text: li ? itemText(li) : "" };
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
            .map(({ box, n, text }) => `- [${box.checked ? "x" : " "}] ${n}. ${text}`)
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
