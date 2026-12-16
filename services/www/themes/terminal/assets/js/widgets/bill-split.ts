// Bill-split widget (layouts/_partials/widgets/bill-split.html): rounded shares
// against handing out the leftover cents. All in integer cents; the typed total
// is parsed as a decimal string, never through a float.

// $1 billion: keeps the exact share's cents * 100 below 2^53 (the post's rule 13).
const MAX_CENTS = 100_000_000_000;

// "100.00", "1,234.5" or "100,50" to cents, rounding half up on the first
// dropped digit; else the message for the reader (rule 7). A comma before one
// or two final digits is a decimal point (many phone keypads have no ".").
function parseCents(text: string): number | string {
  const m = /^\s*\$?(?:(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d*))?|(\d+),(\d{1,2}))\s*$/.exec(text);
  if (!m) return "Type an amount, like 1,234.56";
  const whole = Number((m[1] ?? m[3]).replaceAll(",", ""));
  const frac = (m[2] ?? m[4] ?? "").padEnd(3, "0");
  const cents = whole * 100 + Number(frac.slice(0, 2)) + (Number(frac[2]) >= 5 ? 1 : 0);
  return cents <= MAX_CENTS ? cents : "1,000,000,000.00 or less";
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
  const error = widget.querySelector<HTMLElement>(".widget-error");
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
    const n = Number(people.value);
    shown.value = String(n);
    const bill = parseCents(total.value);
    const problem = typeof bill === "string";
    total.setAttribute("aria-invalid", String(problem));
    if (error) error.textContent = problem ? bill : "";
    if (problem) return;
    // To 4 decimals in integers: cut, not rounded, with "…" only if more follows.
    const tenThousandths = Math.floor((bill * 100) / n);
    const whole = Math.floor(tenThousandths / 10000).toLocaleString("en-US");
    const exact =
      bill % n === 0
        ? money(bill / n)
        : `$${whole}.${String(tenThousandths % 10000).padStart(4, "0")}${(bill * 100) % n ? "…" : ""}`;
    const naive = Math.round(bill / n);
    const base = Math.floor(bill / n);
    const left = bill - base * n;
    out("naive")?.replaceChildren(row("Exact share", exact), row(`Each of ${n} pays`, money(naive)));
    out("fair")?.replaceChildren(row(pays(left), money(base + 1), left === 0), row(pays(n - left), money(base)));
    collected(out("naive-sum"), naive * n, bill);
    collected(out("fair-sum"), base * n + left, bill);
  };

  // While typing, the receipts follow every amount that parses, and an error
  // clears as soon as one does; a new error waits for the reader to leave the
  // field or press Enter ("change"), so "1," on the way to "1,234" isn't one.
  total.addEventListener("input", () => {
    if (typeof parseCents(total.value) === "number") update();
  });
  total.addEventListener("change", update);
  people.addEventListener("input", update);
}

export {};
