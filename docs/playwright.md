# Capture a map from a Playwright check

Import `createWalk` from the plugin's `scripts/playwright.mjs` in a Node
test that already controls a Playwright page. Use a fresh output directory
for each run. Keep each journey sequential and capture at stable assertions.

```js
import { createWalk } from './plugins/screenmap/skills/screenmap/scripts/playwright.mjs'

const walk = createWalk({ appName: 'Example', revision: 'v1', group: 'desktop' })
const capture = walk.journey('Catalog')
await page.goto('http://localhost:3000/')
await capture(page, 'catalog')
await page.getByRole('button', { name: 'Filters' }).click()
await page.getByRole('dialog').waitFor()
await capture(page, 'filters', await page.screenshot())
await walk.write('run')
```

From the repository root, pack the result with
`node plugins/screenmap/skills/screenmap/scripts/pack-map.mjs run --platforms chromium --out catalog.scrmap`.
The standard map contains one node per checkpoint ID. Viewers that
understand `walk` also get journey order, control boxes and hashes for
review. No Argent flow is generated.

- Call `walk.journey(title)` for each sequence. Give distinct states
  distinct stable IDs. Reuse an ID only for byte-identical images.
- Omit the third argument to capture a viewport PNG automatically. If
  reusing a screenshot, supply a fresh, uncropped viewport PNG immediately
  after taking it. Keep the viewport, scroll position and layout stable.
- The helper measures visible controls in the main document and observes
  clicks and completed file selections. Only a single measured control
  between adjacent checkpoints on one page produces an edge. A marker
  records an observed action, not proof it caused the next state. Use
  a new journey after unrelated setup or navigation. The helper does
  not trace gestures, shadow trees, iframes or keyboard shortcuts.
- `write` refuses an existing `.screenmap/out`. Use a separate root per
  parallel worker. Close test pages normally to release the observer.
- Use synthetic data. Titles, IDs, revisions and screenshots go into
  the archive. A screenshot can contain private text even though the
  recorder never reads page text, input values, file names or URLs.

For the optional Chromium check, make `playwright-core` available at the
repository root, install its Chromium build or set `CHROMIUM_PATH`, and run
`node --test fixtures/check-playwright.mjs` with zip and unzip on PATH.
