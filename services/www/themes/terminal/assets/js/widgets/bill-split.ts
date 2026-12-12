// Bill-split widget (layouts/_partials/widgets/bill-split.html): rounding each
// share on its own loses or gains cents; working in whole cents and handing the
// leftover out one at a time collects the bill exactly. Every figure is an
// integer number of cents, and the typed total is parsed as a decimal string,
// never through a float, as the post says.

// "100.00" or "1,234.5" to cents, rounding half up on the first dropped digit.
function parseCents(text: string): number | null {
  const m = /^\s*\$?([\d,]+)(?:\.(\d*))?\s*$/.exec(text);
  if (!m) return null;
  const whole = Number(m[1].replaceAll(",", ""));
  const frac = (m[2] ?? "").padEnd(3, "0");
  const cents = whole * 100 + Number(frac.slice(0, 2)) + (Number(frac[2]) >= 5 ? 1 : 0);
  return Number.isSafeInteger(cents) ? cents : null;
}

const money = (cents: number): string =>
  `$${Math.floor(cents / 100).toLocaleString("en-US")}.${String(cents % 100).padStart(2, "0")}`;

function row(label: string, value: string, dim = false): HTMLDivElement {
  const r = document.createElement("div");
  r.className = dim ? "receipt-row dim" : "receipt-row";
  for (const text of [label, value]) r.append(Object.assign(document.createElement("span"), { textContent: text }));
  return r;
}

const pays = (k: number): string => `${k} ${k === 1 ? "person pays" : "people pay"}`;

for (const widget of document.querySelectorAll<HTMLElement>("[data-widget=bill-split]")) {
  const total = widget.querySelector<HTMLInputElement>("[name=total]");
  const people = widget.querySelector<HTMLInputElement>("[name=people]");
  const shown = widget.querySelector<HTMLOutputElement>("[name=n]");
  const out = (name: string) => widget.querySelector<HTMLElement>(`[data-out=${name}]`);
  if (!total || !people || !shown) continue;

  const collected = (el: HTMLElement | null, got: number, bill: number): void => {
    const diff = got - bill;
    const note = diff === 0 ? "" : ` (${diff > 0 ? "+" : "−"}${Math.abs(diff)}¢)`;
    el?.replaceChildren(
      Object.assign(document.createElement("span"), { textContent: "Collected" }),
      Object.assign(document.createElement("span"), { textContent: money(got) + note, className: diff ? "off" : "on" }),
    );
  };

  const update = (): void => {
    const bill = parseCents(total.value);
    total.setAttribute("aria-invalid", String(bill === null));
    if (bill === null) return;
    const n = Number(people.value);
    shown.value = String(n);
    const exact = bill % n === 0 ? money(bill / n) : `$${(bill / n / 100).toFixed(4)}…`;
    const naive = Math.round(bill / n);
    const base = Math.floor(bill / n);
    const left = bill - base * n;
    out("naive")?.replaceChildren(row("Exact share", exact), row(`Each of ${n} pays`, money(naive)));
    out("fair")?.replaceChildren(row(pays(left), money(base + 1), left === 0), row(pays(n - left), money(base)));
    collected(out("naive-sum"), naive * n, bill);
    collected(out("fair-sum"), base * n + left, bill);
  };

  total.addEventListener("input", update);
  people.addEventListener("input", update);
}

export {};
