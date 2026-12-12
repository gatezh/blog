// Checklist shortcode: keeps the reader's ticks in this browser and copies the
// list as Markdown. The checkboxes and the bar are in the HTML already
// (layouts/_shortcodes/checklist.html); this only remembers and counts.

for (const list of document.querySelectorAll<HTMLElement>(".checklist[data-checklist]")) {
  const key = `checklist:${list.dataset.checklist}`;
  const boxes = [...list.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
  const count = list.querySelector<HTMLElement>("[data-count]");
  const copy = list.querySelector<HTMLButtonElement>("[data-copy]");

  let saved: boolean[] = [];
  try {
    saved = JSON.parse(localStorage.getItem(key) ?? "[]") as boolean[];
  } catch {
    // localStorage unavailable (private browsing, etc.): ticks last this visit.
  }
  boxes.forEach((box, i) => (box.checked = saved[i] === true));

  const update = (): void => {
    if (count) count.textContent = `${boxes.filter((b) => b.checked).length} of ${boxes.length}`;
    try {
      localStorage.setItem(key, JSON.stringify(boxes.map((b) => b.checked)));
    } catch {
      // As above.
    }
  };
  for (const box of boxes) box.addEventListener("change", update);
  update();

  // Each item keeps its number from the post: an <ol start="6"> counts on from 6.
  const markdown = (): string =>
    boxes
      .map((box) => {
        const item = box.closest("li");
        const ol = item?.closest("ol");
        const n = ol ? ol.start + [...ol.children].indexOf(item as Element) : 0;
        return `- [${box.checked ? "x" : " "}] ${n}. ${item?.textContent?.trim() ?? ""}`;
      })
      .join("\n");

  if (copy) {
    list.classList.add("is-ready");
    copy.addEventListener("click", () => {
      void navigator.clipboard.writeText(markdown()).then(() => {
        copy.textContent = "Copied";
        setTimeout(() => (copy.textContent = "Copy as Markdown"), 1500);
      });
    });
  }
}

export {};
