---
title: 'Money on Screen: How a Finance App Earns Trust One Cent at a Time'
date: '2026-12-09T08:00:00-06:00'
seoTitle: "Money on Screen: How to Store, Round and Display Amounts"
description: "Let the cents step back, set figures in tabular digits, store money as integer cents: 14 rules for how a finance app displays, stores and rounds money."
keywords: [money, fintech, ux, rounding, tabular-figures, forms, accessibility, typography]
images:
  - images/share-card.png
imageAlt: "The same balance twice. With plain cents it reads $314,987.33; with the cents stepping back it reads $314,987 in large digits with a small grey .33 raised beside it."
toc: true
body: proportional
draft: false
---

In a finance app the numbers are the product. People open it to read a balance or decide whether to pay, and they act on the figure in front of them. When a total is a cent off, or a figure changes without saying so, they stop trusting the other figures on the screen as well, and that trust is slow to come back.

So this post starts where the reader does, on the screen: how amounts are set, edited and summed so a person can read and check them. Then it goes behind the screen, to how an amount is stored, parsed and rounded, which is where most of the money bugs I find in finance interfaces start. Each rule comes with what the person reading the screen gets from it. The screenshots come from a small demo I built for this post, and every name and figure in them is made up.

{{< tldr >}}

## Part 1: On the screen

What the reader sees: setting, editing and summing figures so a person can read and check them.

### 1. Let the cents step back

Set the cents smaller and lighter, so the dollars read first.

The cents make an amount exact, but they say little about its size. In $314,987.33 the 33 cents change nothing about what the number means: about 315 thousand dollars. Set at the same size and weight as the dollars, they compete with them, and the reader takes longer to see how big the number is. Keep the cents, but set them smaller and lighter, so the dollars read first and the cents are there for whoever needs them:

{{< cfimage src="images/cents-step-back.png" mobile="images/cents-step-back-mobile.png" alt="Two copies of a balance card. In the first, every amount has its cents at full size and colour, and the available balance reads $314,987.33. In the second, the balance reads $314,987 in large digits with a small grey .33 raised beside it, and the rows below have smaller grey cents too." caption="The same balance with plain cents, then with the cents stepping back. With the cents stepping back, $314,987 reads first." >}}

The details decide whether this helps or hurts:

1. The cents never go below the smallest text size the app uses anywhere.
2. Their colour is the lightest that still reaches [4.5:1 contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) against the surface behind them. A grey that passes on white fails on a tinted panel, so each surface needs its own.
3. They're raised until the tops of their digits meet the tops of the dollars' digits. The browser can measure a font's digit height with canvas `measureText()`, so the raise can be worked out from the figure's size.
4. Only colour, size and position change, so a column of amounts keeps its right edge.
5. The decimal point stays, so a raised "52" can't be read as part of the dollars.
6. Dollars and cents stay in one element, with the cents in a nested span, so a screen reader reads one amount.
7. Input fields show plain text, since an input can't style part of its value.
8. A figure that is a warning, like a line that came to $0, keeps its cents in the warning colour.

> [!gets] What the user gets
> the part of the number that matters for a decision reads first, and the exact amount is still there.

### 2. Set figures in tabular digits

Give every digit the same width and right-align the figures; labels stay in the text font.

In most text fonts a 1 is narrower than an 8, so the width of an amount depends on its digits as well as its size: $1,111.11 can come out no wider than $888.88. Set figures in a mono font, or turn on tabular digits ([`font-variant-numeric: tabular-nums`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/font-variant-numeric)) in a font that has them, and right-align them. Labels stay in the text font.

{{< cfimage src="images/tabular-digits.png" mobile="images/tabular-digits-mobile.png" alt="The same November transactions twice, in the same font, with a dashed line down through the first amount's decimal point. In the first, with proportional digits, the decimal points drift off the line and −$1,111.11 is no wider than −$888.88 under it. In the second, with tabular digits, every decimal point sits on the line and the thousands are wider than the hundreds." caption="The same transactions in proportional, then tabular digits. Ones are narrow and eights are wide, so with proportional digits the decimal points drift off the dashed line and $1,111.11 looks no bigger than $888.88." >}}

With tabular digits every comma and decimal point lines up, so the width of a figure tells you its size before you read it. That matters most where figures stack: a statement, an invoice's lines, a summary.

> [!gets] What the user gets
> the large amounts stand out from the small ones at a glance, and two figures can be compared digit by digit.

### 3. Show what an edit changed

Tint every figure an edit changed, briefly, with colour only.

Change one quantity on an invoice and the line amount, subtotal, discount, tax, total and amount due all change. Some of them are on the other side of the screen. After each edit, compare the text of every worked-out figure with what it showed before, and give each one that changed a brief background tint:

{{< video src="images/changed-figures.mp4" poster="images/changed-figures.png" mobile="images/changed-figures-mobile.mp4" mobile_poster="images/changed-figures-mobile.png" label="An invoice editor. The quantity on Logo revisions goes from 3 to 4: the line's amount, subtotal, discount, GST and its '5% of' base, total and amount due light up yellow together, hold for a second and fade. Then it goes back to 3 and the same figures light up again. The other lines, the paid amount and '10% of subtotal' never change colour." caption="Logo revisions goes from 3 to 4 and back. Each time, every figure the change moved is tinted, held for a second and faded; the paid amount and '10% of subtotal' kept their text and stay plain." >}}

Comparing the text on screen keeps the tint honest: "10% of subtotal" was worked out again and came out the same, so it stays plain. I hold the colour for a second and fade it over a second and a half. A tint that starts fading at once is gone before the eye travels from the field to the total. It's a change of background colour with no movement, so it reads the same with reduced motion turned on, and it ends well within the 5 seconds after which [WCAG 2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) asks for a way to stop content that changes by itself.

> [!gets] What the user gets
> the consequences of their change, shown to them, including the ones they didn't think to look for.

### 4. Lay the summary out as a sum

Order a summary the way the arithmetic runs, and say what each percentage is a share of.

{{< cfimage src="images/summary.png" alt="An invoice summary: Subtotal $1,480.40, Discount -$148.04 with '10% of subtotal' under it, GST +$66.62 with '5% of $1,332.36' under it, a heavy rule, Total $1,398.98, Paid Nov 28 -$500.00, and Amount due $898.98 on a green band." caption="An invoice summary that reads top to bottom as one calculation, each percentage saying what it is a share of." scale="49" >}}

Order a summary the way the arithmetic runs, give every adjustment its sign, and draw a rule above each figure that is a sum of the rows above it. A percentage goes under its amount and says what it is a share of: "5% of $1,332.36" lets the reader check the tax, and a bare "5%" beside a label reads as a setting someone typed. When a screen shows two ratios of the same amount over different bases, such as markup on cost and margin on price, each one needs to say its base, or people will compare them as if they were the same number.

> [!gets] What the user gets
> a summary they can check line by line.

### 5. Show "not set" and 0 differently

Say "not set" in words, and show 0 as $0.00.

{{< cfimage src="images/budget-limits.png" alt="A December budget: Groceries with a $600.00 limit and $412.35 spent, Eating out with 'No limit' and $96.40 spent, and Takeout with a $0.00 limit and $0.00 spent." caption="'No limit' and a $0.00 limit say opposite things, so they look different." scale="49" >}}

The screen keeps apart what the data keeps apart (rule 14 is the data's side). An empty limit says "No limit" in words; a limit of zero shows $0.00. A payment amount that follows the balance says so, and one the person typed says that too, with a way back:

{{< cfimage src="images/payment-amount.png" mobile="images/payment-amount-mobile.png" alt="Two copies of a card payment form. In the first, the amount field shows 1,842.16 in grey with 'Same as statement balance' under it. In the second, it holds 20.00 on an orange tint, with '15.00 below the minimum payment' and 'Set by you · Pay the statement balance' under it." caption="Left empty, the payment follows the statement balance. Typed, it stays, says how far it is below the minimum, and offers the balance back." >}}

> [!gets] What the user gets
> the app never mistakes "I haven't decided" for "zero", and they can always see which one they told it.

### 6. Point warnings at the missing figure

Name the missing figure, on the field that is missing it.

A line that comes to $0 almost always has a number missing, and an invoice with a $0 line undercharges without anyone noticing. Mark the field that causes it, with words:

{{< cfimage src="images/missing-price.png" mobile="images/missing-price-mobile.png" alt="An invoice whose last line, 'Hosting, 12 months', has quantity 12, an empty price field tinted orange with 'No price' under it, and an amount of 0.00 in orange. The summary under the lines is the same as without it." caption="A line with no price says 'No price' on the field that is empty, and its 0.00 stays whole in the warning colour." >}}

A line whose figures are all set and that only rounds down to $0 gets no warning, because there is no field to point at.

> [!gets] What the user gets
> the reason for a strange figure, at the place they can fix it.

### 7. State the limit in the error

Say the limit in the error, and keep what they typed.

{{< cfimage src="images/limit-error.png" alt="A Send money form with 5,000.00 in the amount field, underlined in red, and '3,000.00 or less today' in red under it." caption="An amount over the daily limit. The error says the limit." scale="49" >}}

"3,000.00 or less today" tells the person what to type next, where "Invalid amount" sends them looking for the limit. Keep what they typed in the field so they can correct it, keep every total on the last valid value while the field is wrong, and say that something needs fixing where the app would otherwise say "Saved".

> [!gets] What the user gets
> an error they can act on without leaving the form.

### 8. Put the unit in the label

Say how the number applies, and show what it works out to.

A field that takes a number has to say what kind of number. Overtime shows why. Some people think of it as a multiplier, so time and a half is 1.5; others as a percentage of the rate, 150, or as the premium on top of it, 50. A column headed "Overtime" gets all three, and each line works out a different rate from the one the person meant.

In an estimating tool I built, that column's header reads "OT +%": the unit, and the fact that it's added on top, sit in the label, and the field holds only the number. Under the field the app works out the result, "= $127.50/h", so a 1.5 typed out of habit shows up as a rate barely above the base one. The short header explains itself on hover (an overtime premium, added on top of the hourly rate, where 50 is time and a half), and a screen reader hears the full name.

{{< cfimage src="images/unit-label.png" mobile="images/unit-label-mobile.png" alt="Two copies of a labour table with a Carpenter row and an Electrician row. In the first, the last column is headed 'Overtime' and holds 1.5 in one row and 50 in the other. In the second, the headers read 'Rate $/h' and 'OT +%', both rows hold 50, and under each overtime field the resulting rate is worked out: '= 127.50/h' and '= 144.00/h'." caption="A bare 'Overtime' column gets 1.5 from one person and 50 from another, both meaning time and a half. 'OT +%' says what to type, and the line under the field shows what it did." >}}

Units and currency signs belong in the label for one more reason: inside the field they become text that people select, delete and type around, and that the app has to strip out again before it can read the number.

> [!gets] What the user gets
> they know what to type, and they can see what their number did.

### 9. Make typing a number predictable

Show the plain number while it is typed, and accept what people paste.

{{< video src="images/focused-amount.mp4" poster="images/focused-amount.png" label="A Send money form. The amount field shows 1,150.00. Clicked, it shows 1150 with all of it selected. Typing 980 replaces it; Escape puts 1150 back, selected; clicking away shows 1,150.00 again. The dollar sign stays outside the field throughout." caption="In focus, 1,150.00 becomes 1150 with all of it selected, so typing replaces it. Escape puts the old number back, and leaving the field formats it again. The dollar sign stays outside the field." scale="49" >}}

When the cursor enters a money field, show the plain number with all of it selected, and format it again when the cursor leaves. A field that keeps "0.00" while someone clicks into it ends up holding "10.00" or "0.001". Accept the thousands commas and the currency sign people paste, refuse a decimal in a whole-number field with a message instead of rounding it away, and let Escape put back what the field held before.

> [!gets] What the user gets
> the number they meant to type, on the first try.

## Part 2: Behind the screen

What the back end owes the person reading the figures. Most money bugs on screen start here.

### 10. Store money as integers

Store every amount as a whole number of the currency's smallest unit.

Binary floating point can't hold most decimal amounts exactly. What do these three lines return?

{{< guess hl="3" >}}
```js
0.1 + 0.2               // 0.30000000000000004
3 * 1.10                // 3.3000000000000003
Math.floor(4.35 * 100)  // 434, from 434.99999999999994
```
That last line is a common way to convert a typed price to cents, and it turns $4.35 into $4.34.
{{< /guess >}}

Digits like these end up on screens, in exports and on invoices, and an amount someone typed comes back different from what they typed.

This should be a rule every developer knows by now, yet somehow people still reach senior without learning it. I've shown these three lines to several of them, and each was surprised. So it bears repeating for each new generation of developers.

Choose a finer unit where prices go past the cent:

| Figure | Unit | Example |
| --- | --- | --- |
| Balances, invoice totals, payments | cents | $1,248.52 is `124852` |
| Per-unit prices finer than a cent, like API usage | millionths of a dollar | $0.00042 per request is `420` |
| Exchange rates | millionths | 1.364215 is `1364215` |
| Percentages | basis points | 5% is `500` |

The smallest unit depends on the currency: the yen has no minor unit, and the Kuwaiti dinar has three decimals. [ISO 4217](https://www.six-group.com/en/products-services/financial-information/market-reference-data/data-standards.html) lists each currency's minor unit, so read it from there instead of assuming two.

It pays to store a finer unit than people type. If a form takes prices in whole cents today, store them in a finer unit anyway, because loosening a validation rule later is a one-line change and changing the unit of a live money column is a migration.

> [!gets] What the user gets
> the amount they typed is the amount that was saved, and it comes back to the cent every time.

### 11. Parse typed text without a float

Split the typed text at the point, and round on the first digit you drop.

`parseFloat("1.005") * 100` is `100.49999999999999`, and [`(1.005).toFixed(2)`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/toFixed) is `"1.00"`. A person rounding 1.005 to the cent gets 1.01, and `Math.floor(parseFloat("8.20") * 100)` saves $8.20 as $8.19. Parse the text as a decimal string instead: split it at the point, take the digits, and round on the first digit you drop.

```diff
-const cents = Math.floor(parseFloat(typed) * 100)
+const cents = parseCents(typed) // "8.20": 8 * 100 + 20
```

Multiply in [`BigInt`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/BigInt) or a decimal library once products can pass [2⁵³ − 1](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/MAX_SAFE_INTEGER) (9,007,199,254,740,991), which happens sooner than it sounds when a quantity meets a price in millionths and a couple of percentage factors.

> [!gets] What the user gets
> rounding that agrees with the one they would do on paper.

### 12. Round once, in a place you chose

Make every total a sum of rounded figures, and hand leftover cents out on purpose.

Decide where rounding happens (each line, each tax, each share of a split) and round there once, half up or by whatever rule your jurisdiction sets. Every total above that point is a sum of figures that were already rounded and are already on the screen. A total worked out from unrounded values, shown under lines that were rounded separately, will sometimes be a cent away from what the lines add up to.

The same rule decides how to split an amount. Try a total that doesn't divide evenly, or more people:

{{< widget name="bill-split" fallback="images/bill-split.png" alt="Two versions of a $100.00 dinner bill split three ways. In the first, each share is $33.33 and the collected total is $99.99 in red. In the second, the first share is $33.34, the others $33.33, and the collected total is $100.00 in green." caption="Rounding each share on its own collects a few cents too little or too much; handing the leftover cents out one at a time collects the whole bill." >}}

Work out the shares in whole cents, then hand the leftover cents out one at a time, in an order the person can predict (the first person, or the largest share). Loan schedules work the same way: the last payment absorbs the difference, and the schedule says so.

> [!gets] What the user gets
> lines and shares that add up to the total, which they can check with a calculator.

### 13. Keep one copy of each calculation

Where there are two, test them against each other, and cap inputs so nothing overflows.

When the list of invoices sums its totals in SQL and the invoice page sums them in the app, the two drift apart through a different rounding step or a different order of operations. The user then sees $1,398.98 on the invoice and $1,398.97 in the list, and opens a support ticket. Keep a single implementation, or run both copies on the same data in a test and expect the same cents.

Check what your database does at its limits too. SQLite [turns an integer multiplication that overflows into a floating-point number](https://www.sqlite.org/lang_expr.html#binaryops), and its [`SUM()` fails outright](https://www.sqlite.org/lang_aggfunc.html#sumunc) past 2⁶³. Cap the inputs (the largest quantity, the largest price) so that the biggest possible product still fits in 64 bits.

> [!gets] What the user gets
> the same number for the same thing on every screen.

### 14. Store "not set" apart from 0

Keep "not set" and a chosen value as states of their own, never a copied default.

A budget with no limit and a budget with a $0 limit are opposite instructions, and rule 5 can only show them differently if the data keeps them apart. A payment amount the user never touched should follow the statement balance, and one they typed should stay where they put it. Store the absence as its own state (`null`) and an override as a value the user chose, and never copy a default into the field when saving. A copied default freezes a number nobody chose, and afterwards nothing can tell it apart from a deliberate one.

> [!gets] What the user gets
> settings that mean what they set, and amounts that follow the balance until they decide otherwise.

## The checklist

{{< checklist >}}
On the screen:

1. Make cents smaller and lighter, at 4.5:1 contrast or more, raised to the dollars' digit tops, with the point kept.
2. Set figures in tabular digits, right-aligned, and labels in the text font.
3. Tint every figure an edit changed, with colour only, for under 5 seconds.
4. Lay summaries out as sums, and say what each percentage is a share of.
5. Show "not set" in words and 0 as $0.00.
6. Name the missing figure in a warning.
7. State the limit in an error.
8. Put the unit, and how it applies, in the label, and show what the number works out to.
9. Show the plain number while it is being typed, and accept the commas and currency signs people paste.

Behind the screen:

10. Store amounts as integers in the currency's minor unit, with a finer unit for prices that need one.
11. Parse typed amounts as decimal strings, and multiply in `BigInt` or a decimal type.
12. Round once, at points you chose, so every total is a sum of figures on the screen, and hand leftover cents out on purpose.
13. Keep one implementation of each calculation, or test the copies against each other, and cap inputs so nothing overflows.
14. Store "not set" and an override as states of their own.
{{< /checklist >}}
