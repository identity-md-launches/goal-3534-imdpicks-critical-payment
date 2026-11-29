# IMD PICKS design system (as implemented)

Source: `web/src/styles.css` (one stylesheet, tokens in `:root`) and the components in `web/src/*.tsx`. The direction is midnight navy, calm and cinematic. Mint is the only accent. Real sports photography sits under dark scrims. There is no casino styling.

## Tokens

- **Surfaces:** `--bg` #080E19 (page), `--card` #111C2C (cards, panels, sheets), `--card-2` #172538 (rows inside panels, matchup sides, the current tutorial step)
- **Lines:** `--line` #24354D (dividers, bar tracks), `--line-2` #34496A (input, ghost-button, Compare, star and language borders; draw segment of the matchup bar)
- **Text:** `--text` #FFFFFF, `--muted` #A9B6CA
- **Accent:** `--mint` #40E5AC (primary actions, links, league labels, the first competitor's segment in the matchup bar), `--mint-ink` #03140D (text on mint and on `--book`), `--mint-soft` #40E5AC1F (selected tint)
- **Status:** `--bad` #FF8A80 (errors, losses, weak selections), `--warn` #F2C14E (researching, favourite stars), `--book` #7C8DA8 (bookmaker bars and the second competitor's matchup segment)
- **Radius:** `--r` 16px (cards, hero, tiles, sheets), `--r-s` 10px (buttons, inputs, notes, rows)
- **Spacing:** `--s1`–`--s8` = 4, 8, 12, 16, 24, 32, 48, 72px
- **Width:** `--wrap` 1360px (was 1200px), 16px inline padding. `main` is a one-column grid `minmax(0,1fr)` so no child can widen the page.
- **Motion:** `--ease` cubic-bezier(.2,.7,.2,1)
  - Colour and border transitions at 150ms. Event cards lift 2px on hover (200ms, hover-capable pointers only).
  - The matchup panel and the hero "Next up" panel fade up (`rise`, 250ms and 500ms).
  - Meters and bars animate width over 250–400ms. The hero photo drifts slowly (24s, alternating). Skeleton shimmer, and a pulse on the active payment step.
  - Under `prefers-reduced-motion: reduce`, every animation and transition is removed.

## Typography

- **Font tokens:** `--font-body` "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif. `--font-display` "Space Grotesk", "Inter", system-ui, sans-serif.
- **Faces:** both are bundled locally as variable woff2 files (`web/src/fonts`).
  - Space Grotesk 600: headings, the logo wordmark, the hero line, stat values, totals.
  - Inter 400/600: everything else.
- **Scale (six sizes):**
  - `--t-xs` 13px: fine print, chips, badges, the language toggle, Compare, the matchup bar
  - `--t-s` 15px: body
  - `--t-m` 17px: h3, logo
  - `--t-l` 22px: h2, hero line, stat values
  - `--t-xl` 28px: page titles
  - `--t-2xl` 40px, 56px from 900px: hero h1 only

  The probe counted 5 sizes in use at 390 and at 1440.
- **Rules:**
  - Headings: line-height 1.15, -0.01em tracking, `text-wrap: balance`. The hero h1 uses -0.03em.
  - Paragraphs: `text-wrap: pretty`.
  - Numbers: `.num`, tabular figures.
  - No uppercase transforms and no tracked small caps.

## Components

- **Logo** (`Mark` in `main.tsx`, `public/favicon.svg`): an original mark. A rounded navy square holds a mint probability curve rising past a white point (the moment beyond the odds). Wordmark: "IMD" in white, "PICKS" in mint.
- **Header** (`.top`): sticky and blurred. It holds:
  - the logo
  - from 1280px, the six-link nav: Sports, My Picks, My Research, Track Record, Swap, How It Works
  - the **FR/EN language toggle** (`.lang`, 44×44, `lang` attribute set on the button)
  - the Picks count, hidden under 640px
  - the account control. On a wrong network it becomes the switch: under 640px its visible label is just "Ethereum" (`.acct-short`), with the full "Switch to Ethereum" / "Passer sur Ethereum" as its accessible name; from 640px the full label shows (`.acct-long`). Checkout and Swap always show the full label.
  - Under 360px the header gap drops from 12px to 8px, so the logo, FR/EN and the switch fit inside the 16px side padding at 320 (measured right edge 304px).
- **Section nav** (`.mnav`): under 1280px, a horizontally scrolling row of all seven pages that fades at the right edge. `aria-current` marks the page.
- **Hero** (`.hero`): a photo under a navy scrim. It holds the h1 "Beyond the Odds.", the mint secondary slogan, one plain line and **Select events**. From 1100px a second column, **Next up** (`.hero-side`), lists the next three events still open for research with time and bookmaker no-vig split, each linking to Sports. When the schedule load failed and nothing is eligible, Next up shows the `.load-fail` block ("Could not load upcoming events." + **Retry schedules**) instead of the empty-slate line, which appears only after a successful load.
- **Event card** (`.game`): a container with three parts.
  1. `.game-hit` button (`aria-pressed`): league, local time, two competitor rows (logo or initial, name, a star when favourited, record, no-vig %), and a footer with the line and Add / Added / Closed.
  2. **Compare** (`.game-more`, `aria-expanded`): a 44px outline button.
  3. **Matchup** (`.matchup`), shown under the card when open. It has two side tiles (44px logo, name, record, favourite star), a segmented bookmaker bar (`role="img"` with a full text label), and a facts list: provider, spread, total, margin, venue, local time, research closes.

  States: selected is a mint border plus mint tint (`.on`). Inside 3 hours of the start the card is `.off`: opacity .55, not selectable, reading "Closed", though Compare still works.
- **Upcoming events on Home:** only events more than 3 hours away (still open for research). Events with a bookmaker line come first; eligible events without one fill the remaining of four slots. When none qualify it says "No events open for research right now".
- **Load failure** (`.load-fail`, `.err-text`): plain `--bad` text with a ghost **Retry** button below it, no filled surface. Used for ESPN schedule failures on Home and Sports (**Retry schedules** starts a fresh load for every view, keeping the selection and route) and for Ethereum read failures inside Home's Recent research and Verified performance cards ("Could not load from Ethereum. Totals are unavailable."). Elsewhere a read failure is the filled `.note.err` with Retry.
- **Dates and times:** `timeFmt`, `dayFmt`, `stampFmt` and `dateFmt` in `games.tsx` format with the selected language (`fr-FR` for FR, the browser's English locale or `en-US` for EN) in the browser's own time zone, e.g. "samedi 28 novembre" and "sam. 28 nov., 19:27".
- **Filters:** sport chips with live counts plus a **Favorites** chip. When a sport's ESPN league did not answer and it has no events, the count is "–" (`.count`) with "Schedule unavailable" as screen-reader text and `title`, never a 0. `.chips` is `position:relative`, so that visually hidden text (`.sr`, `position:absolute`) stays inside the chip row's own horizontal scroller and cannot widen the page. The "No upcoming events" sentence appears only when every league in view loaded. A League select appears when the sport has more than one league (football, tennis, or All). Also a Date select and search. Under the hint line, a fixed sentence explains the 3-hour research deadline.
- **Selection panel** (`.slip`):
  - n/14 with a meter, and the list with × remove
  - "Saved automatically in this browser" and Clear all
  - an optional follow-up question (`textarea`, 280 characters, saved in the browser), with its cost explained once text is entered
  - "One analysis 1 IMD · plus Ethereum gas"
  - the primary action and save-by-name

  The internal split is not shown anywhere in the customer interface.
- **Dock** (`.dock`): under 1100px, a fixed bottom bar whenever a selection exists.
- **Checkout** (`.sheet`):
  - the live Intake price check, bounded at 25s
  - "Complete analysis of n events 1 IMD", a "follow-up question included" row, and estimated gas
  - four neutral steps (approval, then payments 1–3 of 3)
  - the age confirmation and the pay button
  - while the release gate `PAID_RESEARCH_OPEN` (`config.ts`) is false: an alert "Paid research is paused while we verify report delivery and recovery." above the price check, and the pay button stays disabled whatever the price check says
  - a link to the payment terms
- **Research view:**
  - a progress list, and a **Waiting** note with elapsed time. Past 6 hours it adds a longer-than-usual note; past 48 hours, an overdue note on `--bad`.
  - the report card, with Download report, Download predictions (JSON) and Download share card (a 1200×630 PNG drawn on canvas in the brand colours, offered only when the predictions verified against Ethereum and at least one prediction row exists), strongest and weakest selection, and the answer to the follow-up
  - pick cards showing the most probable winner and an "Insufficient evidence" verdict
  - a parlay card whose legs are checkboxes, so removing a leg recalculates both parlay probabilities
  - the follow-up card
- **My Research** (`#/mine`): balances, saved selections, orders in this browser, analyses recovered from Ethereum logs (refreshed every 2 minutes), transactions, and a Notifications card.
- **Interactive tutorial** (`.tut`): seven steps, each read live from the wallet, balances and selection. The current step has a `--card-2` background, `aria-current="step"` and one action button. Done steps show a mint pip.
- **Admin** (`#/admin`): the former Token Economy accounting. Another address sees "Restricted". The developer address alone is not enough: the card then offers **Sign in to open accounting**, which asks for a `personal_sign` of a one-time message (operator address, origin, ISO time, 16-byte nonce). The accounting renders only after the signature verifies against the developer address, by ecrecover or by ERC-1271 for a contract wallet. The proof lasts for the session and is dropped when the account changes.
- **Home rows** (`.steps`, `.chart-grid`): `repeat(auto-fit, minmax(min(100%, 260px|320px), 1fr))`. Empty tracks collapse, so at 1440 the three step cards and the Recent research / Verified performance pair span the full 56–1384px content row (measured).
- **Language default:** English for every new visitor whatever the browser language. The selector choice is saved (`imd-picks:lang`) and used on the next visit (`detect`, `web/src/i18n.ts:28`).
- **Language** (`i18n.ts`, `i18n-flow.ts`, `i18n-langs.ts`, `i18n-pay.ts`, `i18n-ui/`): English source strings are the keys. French has its own tables (`i18n.ts`, `i18n-flow.ts`, plus `FR_NEW`, `FR_PAY`, `FR_UI`). The other eight languages use rows aligned with three key lists: core, payment and tutorial, and everything else. Landmark names (`aria-label`) go through the same lookup. Every interface string has an entry in every language, enforced by `web/scripts/i18n-check.mjs`. A missing entry would fall back to English. Operator-only accounting figures stay in English.
- **Charts** (`charts.tsx`): SVG bars, calibration, line and Swarm-vs-bookmaker. Each has a stated empty state and never shows sample data.


### Added in the Global upgrade (`styles.css`, end of file)

- **Language select** `.lang-sel`: a native `<select>` with a visually hidden label "Language" (translated). It is 44px tall, on `--card-2` with a `--line-2` border, in 600 `--t-xs` Inter. Each option reads "EN · English" and carries its own `lang`. The max width is 9.5rem, 4.75rem under 480px and 3.5rem under 360px, so the header fits at 320.
- **Matchup Center** `.center`: a top rule (`--line`), then a two-column `.center-grid` (`auto-fit, minmax(min(100%,220px),1fr)`) with one `.center-col` per side.
  - Each side has the name `.center-h` (`--t-s`, 600, wraps), then the form pips `.form-pip`: 28px circles. W is mint on `--mint-ink`, L is `--bad` on #2A0B08, D/T are `--line-2`. Each pip has a screen-reader text with the opponent and score.
  - Below the pips sit a momentum line, then the injury report as `<details class="inj">`.
  - Head-to-head is a `.dots` list. The source line is `.fine`.
- **Market table** `.mkt` inside a pick card: in a focusable, horizontally scrollable region `.mkt-wrap`, with a visually hidden caption. The type is `--t-xs`, and the numeric columns are right-aligned with tabular figures.
  - The highest-probability and best-value rows get a 3px inset mint bar.
  - Inline `.tag` pills read Highest probability, Best value and Recommended (mint on `--mint-soft`). `.tag.warn` uses `--warn`.
- **Names**: `.tname` and `.mu-name` wrap with `overflow-wrap:anywhere` instead of ellipsis truncation, and team names carry a `title`.

## Responsive behaviour

- **320–639px:** one column. Header shows the logo, FR/EN and Connect. The section nav scrolls. Event cards are full width. The dock carries the main action. Matchup side tiles stay two-up.
- **640–1099px:** the Picks count appears. The grid fills with cards of at least 320px.
- **1100px and up:** the selection panel becomes a sticky 340px sidebar, the dock disappears, and the hero gains the Next up column.
- **1280px and up:** the full header nav replaces the section nav.
- **Layout bounds:** content tops out at 1360px. The probe measured no horizontal scroll at 320, 390 and 1440. The interaction test measured none on every page at 390 and on My Picks at 1440.

### Global upgrade additions

- The header language select narrows to 4.75rem under 480px and 3.5rem under 360px. Measured by the design probe, the page is 320 wide at 320.
- The Matchup Center columns stack under about 470px of card width, because each `auto-fit` track needs 220px.
- The market table scrolls horizontally inside its card on narrow screens instead of widening the page. No horizontal overflow was measured at 390 on any page in any of the 9 non-English languages tested.
- Type scale unchanged: the probe counts 5 sizes at 390 (13, 15, 17, 22, 40px) and 1440 (13, 15, 17, 22, 56px), two families (Space Grotesk, Inter) and two weights (400, 600).

## Global Intelligence V5 additions (`web/src/styles.css`, `web/src/pages.tsx`)

- **Market comparison table** (`MarketTable`, web/src/pages.tsx:399): reuses `.mkt` (font-size `--t-xs`, `--line` row borders, tabular numerals). There is one `<tbody>` per market, separated by a 2px `--line` border. The market name is a `th scope="rowgroup"` (`.mkt-name`: `--text`, weight 600, min-width 7.5rem, wraps anywhere), followed by "settles automatically/manually" in `.fine`. The selection column has min-width 8rem and wraps. The rows for highest probability and best value get a 3px inset `--mint` bar on the first data cell (web/src/styles.css:333). Labels use the existing `.tag` pill: `--mint-soft` background, `--mint` text. Numbers are right-aligned. A dash means the report gives no value.
- **Calculation checks** (`details.checks`, web/src/styles.css:338): the summary is `--muted`, at least 44px tall for touch. Error rows use `.bad-t` (`--bad`).
- **Report summary**: the existing `.facts` definition list now holds "Highest-probability call", "Least certain call" and "Best estimated value".
- **Checkout**: the existing `.stages` list now shows four payment steps; no new styles.
- No new colours, fonts or type sizes. The scale stays at the five tokens `--t-xs` to `--t-xl`.
- **Responsive behaviour**: the 8-column table scrolls horizontally inside the focusable, labelled `.mkt-wrap` region on narrow screens, so the page itself never scrolls sideways. At desktop widths it fits the report card.

## Payment engine additions (`web/src/escrow.tsx`, `web/src/styles.css`)

No new tokens, colours, type sizes or families. Everything below reuses the existing variables (`--mint`, `--bad`, `--muted`, `--line`, `--s1`–`--s7`) and classes.

- **Escrow checkout** (`EscrowCheckout`, `web/src/escrow.tsx:104`). It reuses the existing `.sheet-bg` / `.sheet.wide` dialog with `role="dialog"`, `aria-modal`, `aria-labelledby`, the shared `useDialog` focus trap, and Escape to close unless a wallet step is in progress. The content runs top to bottom:
  1. the paused or verification notices (`.note.err`, `role="alert"`)
  2. **Selected events** (`h3` and `.sel-list`)
  3. `dl.facts` with "Complete analysis of n events · 1 IMD", the estimated gas in ETH and the IMD balance (`.num`, tabular numerals)
  4. one full-width primary button at a time ("Allow exactly 1 IMD for this payment", then "Pay 1 IMD and start the Swarm"), disabled until every condition holds
  5. the refund disclosure in `.fine`, with an Etherscan link to the contract
- **Status view** (`EscrowStatus`, `web/src/escrow.tsx:26`). It reuses `ol.stages` / `.stage` / `.pip` with three stages: Payment of 1 IMD, Swarm research running, Report ready.
  - A done stage is mint, the active one pulses as before, and every stage carries a text label, so state never depends on colour alone.
  - Phase messages use `.note.ok` (running, ready) or `.note.err` with `role="alert"` (failed, timeout).
  - The only action is `.btn.small.primary` "Get 0.5 IMD back" (`web/src/escrow.tsx:44-45`), shown for a failed or timed-out order. There is no re-run control: the contract has no `retry`, and an earlier draft's "Run again for free" ghost button was removed with it. `.btn.small.ghost` appears only as "Retry" for a failed order-history read (`web/src/escrow.tsx:190`).
  - The order id and Swarm task id appear in `.fine`.
- **Admin ledger** (`EscrowLedger`) is internal and in English. It is a `.card.stack` with a reconciliation `.note`, a `dl.facts` of eight totals, and a `ul.history` of escrow events.
- **`.sel-list`** (`web/src/styles.css:210`): a padded list with `gap: var(--s1)`, `max-height: 12rem`, scrolling inside itself, and `overflow-wrap: anywhere`. Fourteen long matchup names therefore never push the pay button off a 390px screen or overflow at 320px.
- **`.load-fail.spaced`** (`web/src/styles.css:72`, used at `web/src/main.tsx:86`): `margin-bottom: var(--s7)` under the home page's "ESPN schedules could not be loaded" block. Without it, the retry button sat within 40px of the next section heading and read as a kicker label.

Responsive behaviour: the escrow sheet inherits the existing sheet rules (full-width bottom sheet on phones, centred wide dialog on desktop). Buttons are `.block` (full width) with a minimum height of 44px, and the facts rows wrap with `overflow-wrap: anywhere`.

## Final payment-engine audit round (2026-11-28)

The interface is unchanged in this round: no token, colour, type size, family, component or breakpoint was added or changed. `npm run build` reproduces the committed `dist/` byte for byte. The values above were checked against `web/src/styles.css:1-12` (`:root`) and `web/src/escrow.tsx` after the last source change. One correction: the status view's actions are described as they are now (refund only, no re-run). The optional full-refund reserve (`contracts/src/ImdPicksRefundReserve.sol`) adds no UI. Its top-up is paid by the indexer's keeper, and the checkout copy keeps the disclosed 0.5 IMD refund until a reserve is deployed and funded.

## V8 additions: dynamic research deadlines (`web/src/games.tsx`, `web/src/escrow.tsx`, `web/src/styles.css`)
- **Countdown** (web/src/games.tsx:208): `<span class="countdown">`, "Closes in {x}". It uses `--mint`, `white-space:nowrap` and
  tabular numerals, and re-renders every 15 s. Units are localized with `Intl.NumberFormat` (short style).
  `.countdown.closed` uses `--muted` and reads "Closed". It appears in the matchup "Research closes" row after the local
  time, and in each selection-panel line after the start time.
- **Deadline basis line** (web/src/games.tsx:221): a `.fine` paragraph under the Sports filters. It gives the lead time for each
  tier (1–3, 4–7 and 8–14 events), and says whether that lead was measured or is a conservative default.
- **Removed-events notice** (web/src/games.tsx:438): `.note.err` with `role="status"` in the selection panel, naming the events
  that missed their deadline. It is followed by a `.fine` estimated-delivery line.
- **Late-report state** (web/src/escrow.tsx:46): `.note.err` alert with a "Get 0.5 IMD back" button. The status badge uses the
  existing refund style (`s3`).
- No new tokens, sizes or breakpoints. Responsive behaviour is unchanged; the countdown wraps as one unit.

## V9.1 revision notes (from the final source)

- **Event labels** (`web/src/engine/labels.ts`): participant names keep their original Unicode spelling and are never truncated. Selection, checkout and Next up rows wrap (`.hs-name` and slip rows set no `text-overflow`).
- **Dialogs** (`useDialog`, `web/src/wallet.tsx:143`): Tab and Shift+Tab wrap through links, buttons, inputs, selects, textareas, `[tabindex]` and native `summary` elements, so the checkout's **Payment terms, refunds and coverage** disclosure (`web/src/tiers.tsx:44`) can be reached and opened from the keyboard.
- **Report view, delivery time pending** (`web/src/pages.tsx`): while the block time loads, a `.fine` status line says timing is checked once confirmed. If the read fails, a `.note.err` with a ghost **Retry** appears. The report body and every download button stay rendered.
- **Late-refund line**: the report timeline states the order's own escrowed half (0.5, 0.75 or 1 IMD) and switches from "is refundable" to "was refunded" for a refunded order.


## Deployed-contract integration components (this round)

No new tokens, fonts or sizes. The additions reuse the existing classes and spacing scale (`--s1` 4px, `--s2`).

- **`ReserveLine`** (`web/src/escrow.tsx`): under a refunded order in *Payment contract orders*. A `.reserve-line`
  row (`flex-basis: 100%`, wraps, `gap: var(--s2)`, `margin-top: var(--s1)`, `web/src/styles.css` end) with one
  `.fine` status sentence (`role="status"`) and, only when the reserve is eligible and funded, a `.btn.small.ghost`
  "Return the 0.5 IMD Swarm share". A failed read shows the `.btn.small.ghost` Retry; an error uses `.note.err` with
  `role="alert"`. At 320–390 the row wraps under the order title and badge; at desktop widths it spans the row.
- **`DeploymentCard`** (`#/admin`, after the operator signature): `.card.stack` with an `h2` and the existing
  `.facts` definition list (escrow, reserve, verifier, block, tx as Etherscan links, two live checks, payment status)
  and a `.fine` line with a "Check again" `.btn.small.ghost`. `.facts` already reflows to one column on phones.
- **`EscrowLedger`** gained an `h3` "Refund reserve" with a second `.facts` list and a `.note.err` when the reserve
  is unfunded. The transaction history now starts at the deployment block.
- Customer copy: the reserve disclosure in *Payment terms* (`PayTerms`) and *How It Works* now states the
  report-delivered exception, the one-day-after-outer-bound timing and that the balance may be zero; *How It Works*
  names the two live contracts and that customer payments stay closed.

## V11 revision (2026-11-29, from the final source)
- No new tokens, sizes, families, weights or breakpoints. The probe again counts 4 sizes in use at 390 (5 with one-offs: 13, 15, 17, 22, 40px) and at 1440 (56px display).
- Sport chips: "–" for an unavailable league (`web/src/games.tsx:398`), the same `.count num` style as the number.
- Report viewer: reads `report.json`, then `report.md`, then attachments, up to 32 files. Missing required files are listed. The primary text is `report.md` (`web/src/swarm.ts:245`).
