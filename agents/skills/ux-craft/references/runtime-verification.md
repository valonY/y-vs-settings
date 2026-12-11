# Runtime Check (`ego-browser` + `ux-runtime-eval.ts`)

The static audit (`ux-audit.ts`) only catches deterministic source defects. It cannot show the rendered contrast, a double focus ring, whether an active tab pill actually renders, whether an indicator moves, or how the page looks. This page is the recipe for SKILL.md Section 6. When to run it, and when to stop, is decided there: it runs only when a runnable Web/PWA URL exists, verification is not prohibited and `ego-browser` is installed. If `ego-browser` is missing or fails to load, skip this page and report the runtime and screenshot checks as not run.

---

## 1. `ego-browser` rules

- Use the installed `ego-browser` CLI (find it with `command -v ego-browser`). Do not assume a path.
- Use **one TaskSpace** and reuse `p1`. Use **absolute paths** everywhere. Use only the documented API: `taskSpace`, `page.goto`, `page.snapshot`, `page.screenshot`, `page.click`, `page.evaluate`, `page.cdp`, `task.finish`.
- Unless the user keeps the page open for preview, close the TaskSpace with a separate last script call: `await task.finish({ keep: [] })`.

---

## 2. States to capture

Do not capture only the clean initial state. Capture light desktop, plus each of the following that the UI has and the change touches. Trigger each state for real and screenshot it:

1. **`light-desktop`**: overall hierarchy, no nested cards, no hard borders, spacing rhythm.
2. **`error-focused`**: submit empty or invalid input so validation focuses the field in error, then screenshot at once. Look for a red ring plus a blue ring, the error surface and the recovery hint.
3. **`input-focused`**: click or focus a composite input with a suffix or icon (for example a slug field), then screenshot at once. Look for the inner `<input>` focus line cutting through the wrapper.
4. **`tabs-switched`**: switch a segmented option and a tab panel, and record the indicator's position before and after (Section 3). Look for a missing active pill, a distorted radius, label weight jitter and the roving `tabIndex`.
5. **`dark-desktop`**: elevated dark surfaces, no white wire frames, no white modal flash, enough contrast.
6. **`mobile-393`**: switch to `393×852` with `Emulation.setDeviceMetricsOverride`. Look for horizontal overflow, touch targets `>= 44px` and small-screen layout.

---

## 3. Evaluating the capture (`ux-runtime-eval.ts`)

Print the browser-side collector once:

```bash
bun ~/.claude/skills/ux-craft/scripts/ux-runtime-eval.ts --collector
```

The output is the source of a function. Keep it as a string (`collectorSrc`) and **invoke it** in each captured state: `page.evaluate("(" + collectorSrc + ")()")`. Passing the function source without calling it returns no metrics, and the evaluator rejects that state.

Write one JSON file with an absolute path: `{ "url": "...", "states": [ ... ] }`. Each state is `{ "name": "<state name>", "screenshotPath": "<path>", ...metrics }`, where the metrics are the object the collector returned. A relative `screenshotPath` is read from the capture file's folder. For `tabs-switched`, add `"motionChecks": [{ "control": "<label>", "movedPx": <after.x - before.x>, "minExpectedPx": 10 }]`, using the indicator's `getBoundingClientRect()` before the click and after the transition. Then run:

```bash
bun ~/.claude/skills/ux-craft/scripts/ux-runtime-eval.ts /abs/path/runtime-capture.json --profile <web|mobile|desktop|glass> --strict
```

`--profile` only labels the report. Mobile target sizes (`>= 44px`) apply to each state whose viewport is narrower than 768px.

Besides overflow, WCAG contrast, target size, unlabeled icon buttons, broken images, white frames in dark mode, blur left under reduced transparency and console errors, the evaluator checks four runtime contracts:

- **`RT-A11Y-06` (double focus ring)**: the focused `<input>`/`<textarea>` draws its own visible outline while a wrapper (`[data-slot="input-group"]`, `.input-wrap`, or an ancestor up to 3 levels that hugs the input) also paints a focus or error ring.
- **`RT-ST-01` (active state not distinguishable)**: in each `[role="tablist"]` / `[role="radiogroup"]`, the active item looks the same as its inactive siblings and no visible indicator (`[data-slot="segmented-thumb"]`, `[data-slot="tabs-indicator"]`) covers it.
- **`RT-A11Y-07` (DOM accessibility contract)**: `tabindex > 0`, `aria-hidden="true"` around focusable content, dangling `aria-describedby`/`aria-controls`/`aria-labelledby` IDREFs, and a `tablist`/`radiogroup` whose count of `tabindex="0"` items is not exactly 1.
- **`RT-MOT-01` (indicator motion)**: checked only when the state includes `motionChecks`. The indicator must actually move after the switch, not jump in place. Without `motionChecks` the report lists it under "Not checked".

---

## 4. Screenshot review

A clean script result is not proof that the interface is right: a detector's result is evidence of defects, not proof of quality (`impeccable/polish.md`). `Read` every screenshot and assume defects exist. Check each point:

1. **Edges and shadows**: soft light and surface layers, or stiff 1px wire frames?
2. **Focus and error**: the input in error and the focused composite input show no double ring and no cutting line.
3. **Active controls**: every active tab, segment and selected card is clear and centred, with its pill present and its radius intact.
4. **Restraint**: no card inside a card, no coloured eyebrow above a heading, no empty `min-h` gap, no flat saturated blue everywhere, no review jargon leaked into the product UI.
5. **Squint and mobile**: squinting, the main focus and the single primary button are clear within a second; nothing is squeezed or clipped at `393px`.

Fix and re-capture as SKILL.md Section 6 says: one more round for findings inside the requested scope, then report what is left.
