# Private Ledger gotchas — Layout, typography and accessibility

Split out of `docs/gotchas/app.md` on 2026-08-27 (D-158), unchanged. **18 traps.**

**The split was owed rather than chosen.** D-134's rule is that a breach of the byte budget splits
a section along its own seam rather than raising the budget, and D-149 honoured that once already
when `GOTCHAS.md` became an index. `app.md` reached 92% while the paging work was landing, and the
half that had grown fastest was the visual one — the typeface measurements, the colour tokens and
the accessible-name traps. That half is a subject in its own right, which is what makes this a seam
and not just a cut at the halfway mark. What stays behind is auth, routing, session state, client
data flow and the OCR-adjacent traps.

`GOTCHAS.md` keeps the index across every section and is still the way in — it lists every trap in
this file, so a reader finds the one that applies without loading any body. Add a trap here and add
its title to that index; `pnpm check:docs --strict` fails if the two disagree.

Each trap states the symptom, cause, prevention, and verification. What a date on a `Verify:` line
means, and what a backfilled `Dated <date> from <sha>` clause does not, is explained at the top of
`GOTCHAS.md`.


## A `role="status"` added to a static notice breaks every existing spec that looks one up by role

- Symptom: ten owner-session specs that passed the day before all fail at their sign-in step with `strict mode violation: getByRole('status') resolved to 2 elements`, after a change that touched none of them. The new feature's own specs pass.
- Cause: a new section rendered a "this browser cannot do X" notice as `role="status"`. Playwright's `getByRole` is strict, so a second status live region anywhere on the page breaks any helper that resolves one. The new specs passed because they stub the capability the notice reports on — so for them the notice never rendered, while for every other spec, running in headless Chromium without `BarcodeDetector`, it always did. The stub hid the regression from precisely the tests that would have caught it.
- Avoid: `role="status"` is for what just happened, not for what is true. Static explanatory text is a plain paragraph. When adding a live region to a shared page, grep the specs for `getByRole("status")` first — and treat "my new tests pass but old ones fail" as evidence about the new tests' fixtures, not about the old tests.
- Verify: 2026-07-30. Owner suite went 5 passed / 10 failed to 15/15 with the role attribute removed and nothing else changed.

## A second `role="status"` in the shell makes every existing status assertion ambiguous

- Symptom: a live region added to a shared header turns unrelated specs red with `strict mode violation: locator resolved to 2 elements`, on assertions that were not touched.
- Cause: `getByRole("status")` matches every element with that role on the page. Each route here already has exactly one status line, and specs read it unscoped. A shell element carrying `role="status"` — or an `<output>`, which computes to the same role — appears on all of them at once.
- Avoid: a shell-level announcement can use `aria-live="polite"` on a plain element, which announces identically and does **not** compute to `role="status"`, and specs then target it by class. Where a second status role is genuinely wanted, scope the existing assertions to their section first, in a separate change, so the two failures do not arrive together.
- Verify: 2026-07-31. `app/site-header.tsx` uses `aria-live` and `signIn()` reads `.session-state`; owner-session passes 16/16 with per-route status assertions untouched.

## An `aria-label` replaces a button's words rather than adding to them, and axe says nothing

- Symptom: a Playwright locator asking for a button by the words printed on it times out, and the button is plainly there in the trace. It reads as a bad selector.
- Cause: `aria-label` **overrides** the visible text as the accessible name. A button reading `Not this slip` labelled `This slip is not the row dated 10 Jun 2026` has an accessible name that does not contain its own words, so `getByRole("button", { name: "Not this slip" })` cannot match. The real cost is not the test: it breaks WCAG 2.5.3 (label in name), so a voice-control user saying what is written on the button reaches nothing. axe passes it — the element *has* a name, and axe cannot know the name is not the one on screen.
- Avoid: when a repeated control needs a per-row name, **start the label with the visible text** and append the distinguishing detail — `This is it — 10 Jun 2026 at 11:05, balance ฿7,850.00`. Locate it in tests by an anchored prefix on the visible words, and by the row it sits in for the rest.
- Verify: 2026-08-07. Both D-069 controls relabelled; the spec locates them by `/^Not this slip/` and `/^This is it/` and passes, with the two axe passes over the loaded ledger still clean — which is the point: axe was clean before the fix too.

## A control that disables itself takes the focus with it

- Symptom: activating a button by keyboard appears to work — the mode changes, the live region announces it — but the next Tab starts from the top of the document. Nothing is reported by axe, and every text assertion in the suite passes.
- Cause: a browser blurs an element that becomes `disabled`, and focus falls to `<body>`. Any control whose own click disables it does this: `onClick={() => setMatching(id)}` on a button whose `disabled` prop reads the same state. An `aria-live` announcement does **not** restore a position in the tab order — it says what happened and leaves the user nowhere.
- Avoid: when an interaction replaces the controls on screen, move focus deliberately to a control that is certainly present in the new state — the way out of the mode is usually the right one. A `ref` plus a `useEffect` on the mode flag is enough. Assert it: `await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused()`.
- Verify: 2026-08-07. `app/transactions-view.tsx` focuses the picking mode's `Cancel`; `tests/e2e/owner-session.spec.ts` asserts it. Found by review, not by the suite — the axe passes over that exact screen were green before and after.

## A token that inverts between colour schemes makes every hardcoded partner a latent failure

- Symptom: a surface is unreadable in exactly one colour scheme — white text on a light fill, or dark text on a dark one — while looking perfect in the other. Nothing in the file draws attention to it, and whichever scheme you develop in is the one that looks right.
- Cause: a rule pairs a **variable** with a **literal** — `background: var(--navy); color: white`. `--navy` is the *text* colour, so it flips from near-black to near-white between schemes while the literal cannot. `app/globals.css` had three: `.skip-link` and `.brand-mark` were white-on-cream in dark, and `.stage-nav li.active span` and `.secondary-button:hover` were white on the brightened action colour at 2.5:1. `.primary-button` had the identical pairing **and** a dark-mode override, which is what made the other two look deliberate.
- Avoid: pair a variable with a variable. `background: var(--navy); color: var(--paper)` is correct in both directions by construction, with no override to keep in step. Where a literal is unavoidable, the test is mechanical: **grep the file for every rule that sets both a `var(--…)` background and a literal colour, and check each one has a dark-mode partner.** An override on one such rule is evidence the author knew, not evidence the others were considered.
- Verify: 2026-08-21 (D-136), all three found while reasoning about every filled surface at once during a palette change — not by looking at the app, which is the point. Neither browser suite's axe check caught them: they run in the default scheme.
- **Closed 2026-09-01 (D-180), and the prediction held.** This entry said the pairings "are still in this file and will fail again"; when the dark schemes landed there were **eleven** of them. All are tokens now, and the grep this entry prescribes is a committed assertion rather than a habit — `tests/ui-theme.test.ts` strips the token blocks out of `app/globals.css` and fails on any colour literal left in an ordinary rule, with one named exception for the QR plate. **The axe gap named in the line above is closed too**: `tests/e2e/theme-picker.spec.ts` runs axe over every route in each dark scheme, on both projects. What is *not* closed is the variant below, which the same review found and neither guard would have caught.

## A variable used for a role that flips is the same trap, and no contrast floor reports it

- Symptom: a surface is wrong in one colour scheme in a way every accessibility check passes. Measured here as a modal backdrop that **brightened** the page it was supposed to dim — 19% luminance in the light scheme against 38% in all three dark ones — so opening a dialog glared, in exactly the scheme meant for a dark room.
- Cause: `.detail-dialog::backdrop` was `color-mix(in srgb, var(--navy) 65%, transparent)`. Nothing is hardcoded, so the entry above does not catch it: **both operands are variables and the pairing is still wrong**, because `--navy` is the *text* colour and a scrim needs a colour that is dark in every scheme. A token names a role, and using one for a second role only works while the two roles happen to move together. Contrast floors are blind to it — a light scrim and a dark scrim both have ample contrast with everything around them, and only the *direction* is wrong.
- Avoid: when a token is used for something other than what its name says, give the new role its own token. Then assert the property that actually matters, which is usually a **direction rather than an amount**: a backdrop must composite *darker* than the ground it covers, in every scheme. Before trusting such an assertion, break the value and watch it fail — this one reproduces the 38% reading exactly. The general form: **grep for every `var(--…)` used as a fill, a shadow or a scrim rather than as text, and ask what its name says it is.**
- Verify: 2026-09-01 (D-180), found by `/code-review high` and red-proved. `--scrim` in `app/globals.css`; the assertion is "dims the page behind a dialog rather than brightening it" in `tests/ui-theme.test.ts`.

## The browser suite that covers the signed-in app is desktop-only, so phone width is unmeasured there

> Update 2026-12-29: `tests/e2e/owner-phone-audit.spec.ts` now measures the signed-in routes at phone width under the owner config. The other owner specs are still desktop only.

- Symptom: an accessibility or layout question about a phone gets answered from the CSS, because "the browser suite passes" feels like it covers it. It does not, for any surface behind a sign-in.
- Cause: `playwright.isolated.config.ts` has both a `desktop` and a `mobile` project, but it **ignores both owner specs** — so its mobile project only ever sees the signed-out shell. `playwright.owner.config.ts`, which is the one that signs in and drives the ledger, slips and import, declares `projects: [{ name: "desktop" }]` and nothing else. The gap is invisible because the two configs are read separately and each looks complete.
- Avoid: before answering anything about small-screen behaviour, check which config renders the surface and what projects it declares. For a one-off measurement, a throwaway config under `.runtime/` pointing `testDir` at itself is enough — but **set `webServer.cwd`**, because Playwright defaults it to the config file's own directory and `pnpm build` then runs inside `.runtime/` and fails on a module it cannot resolve.
- Verify: 2026-08-21 (D-136). `.runtime/mobile-audit.spec.ts` found a 47px heading floor, four sub-44px tap-target classes and a clipped active-route marker, none of which any passing suite had ever rendered.

## A colour declared outside the stylesheet does not move when the stylesheet does

- Symptom: a phone shows a band of the *previous* palette in the browser's own chrome above the page, while the page itself is correct. On desktop everything looks right, and no screenshot shows it — a headless capture renders the page, never the surrounding browser.
- Cause: `themeColor` in `app/layout.tsx` is a `<meta>` value, not a custom property, so a palette change in `app/globals.css` leaves it behind. It sat at the pre-retheme `#eaf0f4` for a day and across two production deployments. Nothing in this repo's gate reads it: tsc sees a valid string, ESLint sees a valid string, and both browser suites assert on page content.
- Avoid: treat `app/layout.tsx`'s `viewport` export as part of the palette. `themeColor` must equal `--mist`, and `colorScheme` must match what the stylesheet actually declares — the file says so at the declaration. The general rule is the part worth carrying: **grep for colour literals outside the stylesheet before calling a retheme done** — `themeColor`, `public/manifest.webmanifest`, any inline `style`, and any SVG shipped with a fill.
- Verify: 2026-08-21 (D-137), found by reading `app/layout.tsx` for an unrelated reason — and the sweep this entry prescribes then found **three more the same minute**: `public/manifest.webmanifest` carried the old blue-grey as both `background_color` and `theme_color` (the installed-app splash and chrome), and `public/icon.svg` was still a navy plate with blue-grey rules (the app icon and favicon). Four stale colours, none of which any suite, any type-check or any screenshot would ever have reported. `grep -rn "eaf0f4\|1f3d57\|102b46\|1769aa" app public lib` is the check worth repeating.

## An element selector cannot reset a property a class set, and the rule still reads as if it did

- Symptom: a responsive override looks complete and is ignored for the one element it was written for. `table, tbody { display: block; min-width: 0; }` inside a phone media query, with a table that keeps a 1280px minimum width anyway.
- Cause: specificity, not the media query. `table` is 0,0,1 and `.ledger-table { min-width: 1160px }` is 0,1,0, so the class wins wherever both apply — a media query changes **when** a rule is considered, never how strongly it competes. The rule reads as a blanket reset because it names the element every table is, which is exactly what makes it convincing in review. The damage here needed a second rule to become visible: `.table-scroll { overflow: visible }` in the same block removed the scroll container that had been holding the width in, so the overflow escaped to the document and the whole page zoomed out on a real device.
- Avoid: reset at the specificity that set it — name the class, or every class, in the override. When a media block relaxes a container's `overflow`, check what that container was holding: an `overflow-x: auto` on a wrapper is often the only thing standing between a `min-width` and the viewport. And treat `1fr` in a grid as `minmax(auto, 1fr)`: its floor is min-content, so a track holding a `<select>` with a long option will not shrink and the grid overflows instead. Write `minmax(0, 1fr)` when shrinking is the point.
- Verify: 2026-08-21 (D-138), found by the owner on his own phone after a deployment, then red-proved with `.runtime/mobile-audit.spec.ts` reporting `scrollWidth 1296 vs 390` before the fix and 390 after.

## A layout audit against a page that loads nothing measures the absence of the thing it was written for

- Symptom: a measurement harness reports every route clean, and the defect it was written to find is sitting in production. The numbers are not wrong — the page it measured genuinely had no overflow, because it had no content.
- Cause: nothing in this app loads until an action asks it to, so a harness that signs in and reads the DOM sees empty shells. A `min-width` on a table that was never rendered cannot be measured, and an audit reporting "overflow: none" about a page with no table reads exactly like an audit reporting it about a table that fits. **This is worse than a wrong number**, because a wrong number invites a second look and a clean report closes the question.
- Avoid: make the harness **assert the subject exists** before it measures — `expect(page.locator("table")).toHaveCount(1)` — so a run that finds nothing fails instead of passing. Then seed whatever the route needs: for `source_transactions` that means `set session_replication_role = replica` (it is append-only and refuses DELETE), a 64-hex-character `fingerprint`, `fingerprint_version = 'fingerprint-v1'`, and components at `position` 1 or 2. The general form: **an audit's first assertion should be that it is looking at something.**
- Verify: 2026-08-21 (D-138). The previous version of that audit reported four clean routes on the same commit whose ledger table was 1280px wide at 390px; the gap had been named in D-136 and in `PLAN.md` task 28 the day before, and naming it did not stop it.

## A descendant's accessible name joins its ancestor's, and axe reports no violation for it

- Symptom: a landmark or heading is announced with text that belongs to a control inside it — measured here as the ledger region named `"Transactions About these transactions Everything committed to the ledger…"` once a disclosure was open. Every accessibility check still passes.
- Cause: accessible-name computation walks descendants. A `<button>` inside an `<h2>` contributes its own name to the heading's, and if that heading is an `aria-labelledby` target the whole thing becomes the `<section>`'s name too. **axe has nothing to report**: the name is non-empty and contains the visible text, which is all it checks.
- Avoid: put an interactive affordance **beside** the heading, not inside it, whenever the heading names a region. `aria-label` on the button does not help — an ancestor's name computation uses a descendant's `aria-label` just as readily as its text.
- Verify: `tests/e2e/ledger.spec.ts`, "keeps the disclosure out of the name of the heading and the landmark", which matches with `exact: true` — the only form that catches it. Red-proved by putting the button back inside the `<h2>` and watching it fail. Dated 2026-08-26.

## `display: block` on a flex item is blockified away, so it cannot break onto its own line

- Symptom: a panel written as `display: block` inside an `inline-flex` wrapper renders *beside* its trigger instead of below it, shrink-to-fit against whatever width is left — at 390px a narrow tall column wedged into a heading. The rule reads as if it should work and the comment beside it says so.
- Cause: a flex container blockifies every child's `display`, so `block` is exactly equivalent to the `flex item` it already was. Nothing about `display` affects line breaking inside a flex row.
- Avoid: `flex-wrap: wrap` on the container and `flex-basis: 100%` on the item that must own a line. `.session-state` in `app/globals.css` was already doing it that way.
- Verify: `app/globals.css`, `.heading-note` / `.note-panel`. Dated 2026-08-26, found by `/code-review`.

## A typeface's cap height, not its `font-size`, decides how big it looks

- Symptom: one face in a switcher renders far larger than the others at identical CSS sizes — measured here as Press Start 2P at **1.43x** IBM Plex — and stepping down individual selectors fixes only the elements somebody thought to name, leaving headings and buttons wrong.
- Cause: `font-size` sets the em, and faces place their capitals differently within it. Cap heights per 100px: IBM Plex **70**, Press Start 2P **100** (a full em, which is unusual), Pixelify Sans and Silkscreen **63**.
- Avoid: give each face a measured `size-adjust` on its own `@font-face`, so one CSS size means one visual size everywhere. That requires declaring the face locally — a descriptor cannot be added to someone else's `@font-face` — and under a **distinct family name**, because two rules with matching descriptors resolve by declaration order and CSS bundling does not promise one. **Widths do not normalise with heights**, so column-width step-downs still have to be measured separately.
- Verify: measure with canvas `TextMetrics.actualBoundingBoxAscent` on a capital, per face, at a fixed size — do not judge by eye. `tests/e2e/font-picker.spec.ts` re-checks viewport overflow per face at phone width. Dated 2026-08-26.

## A disclosure component that renders a `<p>` breaks the moment it is used inside one

- Symptom: a line of text escapes its paragraph and the layout below it shifts, with no error anywhere. Only in the places where the component was nested in a `<p>`.
- Cause: `<p>` cannot contain `<p>`. The parser closes the outer one where the inner begins, so the remaining siblings land outside it. A component that was written for one container gets reused in another and nothing warns.
- Avoid: render a shared inline-ish component as a `<span>` and give it `display: block` in CSS. When it must also work as a flex item, carry **both** `display: block` and `flex-basis: 100%` — a flex container blockifies the first and a paragraph ignores the second, so each container uses the mechanism the other drops.
- Verify: `app/ledger-note.tsx` and `.note-panel` in `app/globals.css`; the component is used beside a heading in a flex row and inside `<p class="ledger-status">`. Dated 2026-08-26.

## Wrapping existing children in a element to make them collapsible re-lays-out every viewport

- Symptom: adding a phone-only disclosure around header controls silently changes the desktop layout, because what were several flex items of the header became one.
- Cause: a new wrapper is a new box in the parent's formatting context. The children stop participating in the layout that was tuned around them.
- Avoid: `display: contents` on the wrapper at the sizes where it should not exist, and a real `display` only inside the media query where it should. The desktop layout then stays byte-identical rather than being re-derived and re-tested. Check the wrapper carries no semantics of its own first — `display: contents` on a landmark or a list removes it from the accessibility tree.
- Verify: `.header-panel` in `app/globals.css`, `display: contents` above 700px and a flex row below it. Dated 2026-08-26.

## The phone stacked-table mode renders `attr(data-label)`, so a table without those attributes becomes unlabelled figures

- Symptom: a new table is correct on desktop and, at phone width, becomes several screens of bare numbers with no idea which column each belongs to. Nothing fails: every figure is present and every one is right.
- Cause: below 700px `globals.css` turns `table` into stacked cards, hides `thead`, and puts the column name back with `td::before { content: attr(data-label) }`. A table whose cells carry no `data-label` renders the content and no name. The same block also imposes the ledger's card geometry — a 145px minimum row height and full-width spans on the 2nd, 3rd and last cells — which is wrong for any table with a different column count.
- Avoid: give **every** `<td>` a `data-label`, and scope a new table out of the ledger's geometry with its own rules inside the same media query. A `<th scope="row">` needs its own treatment too; it is not a `<td>` and the `::before` rule does not reach it.
- Verify: `.stats-section` in `app/globals.css` and the `data-label` attributes in `app/statistics-view.tsx`; `.runtime/statistics-audit.spec.ts` screenshots the page at 390px, which is how this was found. Dated 2026-08-27 (D-161).

## A colour that passes as a chart mark can still fail as text

- Symptom: a palette is validated, ships, and the same value reused for coloured figures is unreadable for some readers — with nothing failing, because the check that passed was the wrong check.
- Cause: a chart mark needs **3:1** against its surface; body text needs **4.5:1**. A validator run for categorical marks answers the first question and says nothing about the second. This app's chart green measures 4.03 on its paper — a pass as a bar, a fail as a figure.
- Avoid: keep two steps of the hue, one for marks and one for text, and measure the text step against the real surface rather than assuming a validated palette transfers. Reusing one value for both is the failure.
- Verify: `--money-in` (#4a6f14, 5.75) against the chart's `#5c8a1a` (4.03) in `app/globals.css`. Dated 2026-08-27 (D-163).

## A pixel typeface applied to figures makes digits transposable

- Symptom: numbers are misread — by the owner at a glance, and by an agent reading a screenshot. Two figures on the deployed statistics page were reported as not reconciling when they did.
- Cause: `--font-data` is redefined per typeface, so choosing a pixel face silently applies it to every `.numeric` cell as well as to prose. At table sizes those faces render `0`, `2`, `5` and `8` close enough to transpose.
- Avoid: give figures their own token — `--font-money`, a mono stack that no typeface choice overrides — and let the pixel character stay on prose, headings and labels. Remove the per-face `font-size` step-downs at the same time; they existed to shrink pixel glyphs and will otherwise shrink a mono face that never needed it.
- Verify: `.numeric` uses `var(--font-money)` in `app/globals.css` under all four `data-font` values. Dated 2026-08-27 (D-163, after D-162).

## A single space right after a closing inline tag vanishes when the text after it wraps to a new source line

- Symptom: two words run together in the rendered page — `andthe`, `unambiguous.Binds` — even though the JSX source has a plain space between `</b>` (or `</em>`, `</strong>`) and the word that follows it.
- Cause: `<b>and</b> the date came\n            from the QR…` puts the space and "the date came" in one text node whose *own* first line ends before the next source line break; whatever compiles this repo's JSX (Next.js via SWC, not Babel) drops that leading space rather than keeping it, even though it is not the text node's true first character in the visual sentence. The identical text laid out on one physical source line does not lose it — only a tag-then-wrap does.
- Avoid: after any inline tag (`<b>`, `<em>`, `<strong>`) that sits mid-sentence and is followed by text continuing onto a wrapped line, write an explicit `<b>…</b>{" "}` before that continuation — the pattern this file already uses elsewhere (`app/statement-batch.tsx`'s confirmation banner). Cheaper still: keep the whole sentence on one source line when it is short enough to.
- Verify: read the rendered page, not just the source — `eslint`/`tsc` are silent on this, and `get_page_text` reproduces the same missing space a real reader would see. Dated 2026-09-16 (D-197, found reading the deployed `/import` and `/slips` pages after D-196).

## A row hover cannot separate rows on a phone

- Symptom: a table reads as distinct rows on a desktop and as one continuous field of figures on a phone, and the hover treatment that fixes it on desktop appears to do nothing.
- Cause: the stacked card mode gives each row the page background and a single hairline, which is not separation. The desktop remedy is `tbody tr:hover` — and **there is no hover on a touch screen**, so the device with the problem is the one the remedy never reaches.
- Avoid: make the stacked rows real cards — a margin between them, a border, and the app's existing panel shadow — rather than relying on an interaction the device does not have. Check a phone-width screenshot, not a desktop one with a narrow window.
- Verify: `tbody tr` inside the ≤700px block in `app/globals.css`; `.runtime/statistics-audit.spec.ts` screenshots at 390px. Dated 2026-08-27 (D-163).

## A table does not widen when a cell overflows, so `table.scrollWidth` cannot see a control that does not fit

- Symptom: a check asserting `table.scrollWidth <= 1280` passes with a deliberately broken 70-character unbreakable label sitting in a 140px column, in all four typefaces, reporting exactly 1280 every time.
- Cause: the table carries a `min-width` and its cell content overflows the **cell** rather than pushing the table wider, so the number being asserted is the stylesheet's own minimum and not a measurement of the content at all. Same family as the audit that measured against `documentElement.clientWidth` — which grows to contain an overflow — and the guard that compared `scrollWidth` to `innerWidth`: a reference that does not move cannot fail.
- Avoid: measure the **cell against itself**, `scrollWidth` against `clientWidth` on the `td`. Then prove the check can fail before trusting it: put an unbreakable token in and watch the number move. Keep the table width as a second reading if it is worth having, never as the check.
- Verify: 2026-08-27. Under the deliberate break the Status cell read **457px** (IBM Plex) and **523px** (Press Start 2P) against a 148px box while the table read 1280 throughout; with the real control it reads 148 against 148 in every face (D-165).

## Text capped by width occupies a face-dependent number of lines, so it reflows the box around it

- Symptom: switching the typeface moves the whole page down 16-17px, on every route, with no element's own height changing except one flex row in the shell header.
- Cause: a sentence in a `max-width` box wraps by how many characters fit, and the pixel faces here are up to 30% wider per character than IBM Plex — so the same copy is two lines in one face and three in another, and the container grows. `size-adjust` cannot help: it pins cap height and explicitly not advance width. Vertical descriptors (`ascent-override` and friends) cannot help either where every line height in the stylesheet is written as an explicit ratio, because then the font's own metrics never reach layout at all.
- Avoid: do not put width-capped prose in a container whose height other things depend on. Fold standing copy behind the `(i)` — a message about an action the owner just took stays, a principle does not — or give the text its own full-width row so it is one line in every face. Then assert per-box heights across every face in a committed spec, on the phone project as well as the desktop one.
- Verify: 2026-08-27. `.header-side` measured 71px in IBM Plex against 88px in Press Start 2P with the picker's note in place, and 48px in both with it folded; the phone's privacy chip at a 130px cap gave 83px against 100px, and 350px of its own row gives one line in every face. The header went from 171px to 148px in every face (D-166).

## `grid-column: span 2` in a one-column grid does not clamp, it invents a second column

- Symptom: a control bar that reads correctly at desktop and tablet width collapses at phone width — one control runs off the left edge of the page and two labels print on top of each other, while nothing overflows the document and every automated check stays green.
- Cause: a `span` is a request for that many tracks, not a request capped by how many exist. Placed in a grid whose media query has narrowed `grid-template-columns` to a single track, it creates an **implicit** second column that no rule sizes — so the implicit track is zero wide and every item that lands in it renders on top of its neighbour. The explicit-track count is what changed at the breakpoint; the span was written against the desktop count and nothing tied the two together.
- Avoid: `grid-column: 1 / -1` where the intent is "the whole row", since `-1` is the last line the grid actually has at any track count. Where the intent is genuinely "two of four", reset the span in every media query that changes the track count. And do not trust an overflow check to find this: the page width never moves, because zero-width tracks add nothing to it.
- Verify: 2026-09-01 at 390px, on `/ledger`. Before the reset, `document.documentElement.scrollWidth` read **390 against a 390 viewport** — clean by every measure the phone audit takes — while the Reload button sat outside the page and the Order and Status labels printed as "ORDSTATUS". `.ledger-controls > .ledger-filter { grid-column: auto; }` inside the ≤700px block in `app/globals.css` is the fix, and the screenshot is what found it (D-182).

## A background token equal to the surface behind it paints nothing, and nothing is what review sees

- Symptom: a rule declares a background and the element has no band on screen, in every colour scheme. Contrast tests pass, screenshot review passes, axe passes, and reading the CSS shows an ordinary `background: var(--…)` that looks correct.
- Cause: the token resolves to the same value as whatever is actually behind the element. `.ledger-band` paints no surface, so the ledger table sits straight on `html`, which `globals.css` paints `var(--mist)` — and the day heading's band was also `var(--mist)`. The declaration is not wrong in isolation; it is wrong about what is underneath it, which the stylesheet never states in one place. The contrast floors cannot catch it either: they measure the pairs somebody thought to list, and nobody lists a colour against itself.
- Avoid: before choosing a surface token, read what the element's ancestors actually paint rather than assuming the nearest panel class paints one — several classes here are layout-only. Prefer a token one step up the `mist → paper → paper-strong` ladder from the ground, and assert the *token name* in a test, since the ratio between two ladder steps is already measured for every scheme.
- Verify: 2026-09-01, in the running app. `getComputedStyle` on the day heading and on `documentElement` both returned `rgb(30, 36, 64)` under Night — the band had been invisible in all four schemes since the day it shipped (D-182, fixed in D-185).

## `border-collapse: collapse` discards an equal-width border, so the lower cell's rule never paints

- Symptom: a heading row inside a table declares a bright `border-top` and a dull line paints instead. The computed style reports the colour and width you asked for, so every measurement agrees with the source and the screen disagrees with both.
- Cause: under `border-collapse: collapse` adjacent borders are resolved into one, and the winner is decided by width first, then style, then position — the cell higher up and further left wins a tie. A heading's `border-top: 1px solid var(--navy)` meeting the preceding row's `border-bottom: 1px solid var(--line)` is an exact tie on width and style, so the row above wins and the heading's border is thrown away. `getComputedStyle` reports the *declared* value, not the collapse winner, so it confirms nothing here.
- Avoid: make the border you want to win **wider** than the one it meets — 2px against 1px — and say in a comment that the width is load-bearing, because reducing it to 1px looks like a tidy-up and silently restores the bug. Pin the width in a test. Alternatively `border-collapse: separate`, or an inset `box-shadow`, neither of which participates in the collapse.
- Verify: 2026-09-01, on `/ledger`. Distinguishing test in the browser: the heading's border forced to red at 1px did not appear, and at 3px it did. Fixed at 2px, red-proved in `tests/ui-theme.test.ts` (D-185).

## `position: sticky` is inert inside a horizontally scrolling wrapper, because the other axis is dragged along

- Symptom: `position: sticky` with `top: 0` on a table heading does nothing at all. The computed style says `sticky`, no rule overrides it, the ancestors look ordinary — and the element scrolls away exactly as if it were `static`. Scrolling 500px moves it the full 500px.
- Cause: a wrapper set `overflow-x: auto` so a wide table could be reached, and CSS does not allow one axis to scroll while the other stays `visible` — the used value of `overflow-y` becomes `auto` too. That makes the wrapper a scroll container, so it, not the viewport, is the sticky element's scrollport. The wrapper has no height of its own and therefore never scrolls vertically, so the sticky element has no room to move within it and pins nowhere. `overflow-y: clip` does not escape it either: paired with `overflow-x: auto` it computes to `hidden`, which is still a scroll container.
- Avoid: the scroll container has to stop being one, which means only enabling sticky at widths where the horizontal scroller is not needed — a `min-width` media query that sets `overflow: visible` and `position: sticky` together, so the pair can never be separated. Scope the `overflow` change to the one wrapper that wants it (`:has(> .thing)`) rather than every element sharing the class. Measure the width where the page stops overflowing rather than deriving it: a gutter built from `clamp(…, 5vw, …)` scales with the viewport, and assuming it fixed put the estimate 200px out.
- Verify: 2026-09-01 on the deployed ledger. Sticky alone moved the heading 500px on a 500px scroll; with the wrapper unstuck it pinned at 0 across the same scroll. The page still overflows at 1320px and does not at 1360px, so the gate is 1400px (D-186).

## A collapsed table border does not travel with a `position: sticky` cell

- Symptom: a sticky table heading that looks correct in flow arrives at the top of the viewport with its top border missing, while its background and text pin normally. `getComputedStyle` keeps reporting the border's full width and colour.
- Cause: under `border-collapse: collapse` the resolved border belongs to the **table**, not the cell, so it is painted at the row's original position in the table's own layout and stays there when the cell is pinned somewhere else. Nothing about the declaration changes, which is why every measurement agrees with the source and only the screen disagrees — the same blind spot as the collapse tie-break trap above.
- Avoid: redraw the rule on the cell itself with `box-shadow: inset 0 Npx 0 <colour>`, which is painted by the cell and therefore travels with the pin. Keep the border's width for layout and set `border-top-color: transparent`, or the in-flow headings draw the line twice — once from the border and once from the shadow. Add an outer `0 1px 0 <line>` if the pinned cell needs a bottom edge against the rows moving under it.
- Verify: 2026-09-01, in an isolated repro over invented rows, pinned and in flow, with the shadow on and off. Shadow off: the pinned heading has no rule above it. Shadow on: it does, and the in-flow headings are unchanged (D-186).

## `display: block` on a table cell releases neither its column's width nor its row's height

- Symptom: a stacked "rows become cards on a phone" mode turns a table into blocks, and one cell renders far narrower than the row it is the only child of — then its wrapped content paints straight through whatever is drawn below it. The cell's computed `display` is `block`, no rule in the phone breakpoint mentions a size, and the content that overflows reports its full height while the cell reports a smaller one.
- Cause: `display: block` changes how a box participates in layout; it does not discard a `width` or `height` resolved from elsewhere. A desktop rule sizing columns — `th:nth-child(1) { width: 115px }`, which sits outside every media query precisely *because* it sizes a column — still matches the cell after the switch, and a `colspan` heading is its row's first child, so it collects the first column's width. The height half is worse because nothing declares it: the cell's used height stayed fixed while its in-flow child grew, so the box never grew to contain its content and the overflow painted over the next element instead of being absorbed.
- Avoid: reset **both** axes in the stacked block, not only the one whose symptom you can see — `width: auto; height: auto`. Read the sibling rules first: if the `td` rule in the same block already resets `height` and `min-width`, the `th` beside it needs the same and its omission *is* the bug. Assert that the cell fills its row, which holds regardless of how long the content happens to be.
- Verify: 2026-09-04, on the deployed ledger at 390px. The heading cell measured 115×58 inside a 358px row against a 70.4px child, and 117 of 122 headings overflowed, the worst by 39.4px; with both resets it measured 358×33.8 and none overflowed. `width: auto` alone left the box at 58px, and forcing a wrap back reproduced the spill at +3.6px (D-187).

## An SVG hit target centred on an edge point runs outside the plot, and the root `<svg>` hides it

- Symptom: a chart looks correct and behaves correctly, and a layout audit reports an element escaping its container by a few pixels. Nothing on screen is wrong, no page pans, and the offending element has `fill="transparent"`.
- Cause: hover targets are usually drawn as a band centred on each data point, one band wide per point. The first and last points sit exactly on the plot's edges, so half of each end band lies outside it. This is invisible while a window holds hundreds of points and the band is a pixel or two wide, and becomes real once the band is wide — band width is `plotWidth / count`, so a short window makes it large. The outermost `<svg>` clips to its viewport by default, so the excess never paints; `getBoundingClientRect` still reports the unclipped geometry, which is what an audit sees. **The part that is clipped is the end point's own hit area**, so the visible symptom is a data point that is harder to hover than its neighbours, not a drawing error.
- Avoid: clamp each band to the plot rectangle rather than centring it unconditionally. Do not dismiss the audit's report as an SVG false positive — nothing paints wrong, but the geometry is claiming room the chart does not have, and the target it costs you is a real one. Note that centred bands of width `plotWidth / count` never quite tile either, since points are spaced `plotWidth / (count - 1)` apart; the gap is negligible at hundreds of points and is half the chart at two.
- Verify: 2026-09-04, at 390px over a twelve-day window. The last band left an 820-unit `viewBox` by 12.7 units — about 6px rendered — with a right padding of 18. Clamped at both ends, the audit passes and the end points hover across their whole visible width (D-188).

## A `td span` display rule also reaches spans nested inside the cell's text

- Symptom: text that should read on one line inside a table cell breaks at every inline span — an account label renders as label / `····` / digits on three lines, and a reference splits at each digit run.
- Cause: `td time, td strong, td span, td small { display: block }` is written to stack a cell's parts, but a descendant selector matches spans at any depth, so the spans *inside* one of those parts (`.figure`, a `nowrap` group) become blocks too. `white-space: nowrap` on the span does not help; a block always starts a line.
- Avoid: when a cell rule stacks parts by element, restore nested spans explicitly (`td span span { display: inline }`), or target direct children (`td > span`).
- Verify: 2026-09-16 (D-203), measured on the deployed ledger — the account label's box went from 60px to 19px at phone width once nested spans were inline.

## Folding a grid card's buttons behind a toggle does not shrink the card while the toggle keeps their grid row

- Symptom: a phone card hides its action buttons behind a "⋯" disclosure, the buttons measure `display: none`, and the card is the same height as before.
- Cause: the toggle is itself a full-height tap target (44px here) and sits in the same `grid-template-areas` row the buttons occupied, so that row's height is unchanged; hiding the buttons only removed what shared the row with it.
- Avoid: while folded, move the cell holding the toggle into a row that already exists (here `"acct status"`, keyed on `tr:has(.row-more):not(:has(.actions-open))`), and give it its own full row back only when open. Measure the card height folded and open, not the buttons' visibility.
- Verify: 2026-09-16 (D-205), deployed ledger at 360px — folded in its own row 257px (open 265px); beside the account label 223px folded, 257px open.

## An absolutely positioned `::after` tap area starts inside the border, so `inset: -9px` on a bordered 26px circle draws 42px, not 44

- Symptom: an inline (i) keeps its 26px circle and gets a "44px" hit area from `::after { position: absolute; inset: -9px }`, yet clicks just inside the expected edge miss, and a live measure reads 42×42.
- Cause: an absolute box is laid out against its containing block's **padding box**, and the 1px border is outside it: 24 + 2 × 9 = 42. A size check built from `getBoundingClientRect()` (the border box, 26px) plus the inset agrees with the wrong arithmetic and passes.
- Avoid: size the inset from the padding box (`inset: -10px` here, 24 + 20 = 44), and measure the same way: `clientWidth/clientHeight` minus the `::after` insets (`tests/e2e/owner-phone-audit.spec.ts`).
- Verify: 2026-10-04 (D-242), the phone audit fails on `/ledger` with `-9px` and passes with `-10px`; live hit-testing at 375px landed on 8 of 8 edge points.
