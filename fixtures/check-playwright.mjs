import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createWalk } from '../plugins/screenmap/skills/screenmap/scripts/playwright.mjs'

const pack = fileURLToPath(new URL('../plugins/screenmap/skills/screenmap/scripts/pack-map.mjs', import.meta.url))

test('viewport markers, checkpoint gaps and isolated output', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'walk-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 400, height: 600 } })
  await page.setContent(`<button style="position:absolute;left:40px;top:60px;width:80px;height:60px"
    onclick="this.textContent='Done'">Start</button>
    <label style="position:absolute;left:40px;top:180px;width:80px;height:60px">
      Upload<input hidden type="file">
    </label>`)
  const walk = createWalk({ appName: 'Sample', revision: 'v1' })
  const capture = walk.journey('Form')
  await assert.rejects(capture(page, '../outside'), /filename-safe/)
  await capture(page, 'start')
  await page.locator('button').click()
  await capture(page, 'done', await page.screenshot())
  await page.locator('input').setInputFiles({ name: 'hidden.txt', mimeType: 'text/plain', buffer: Buffer.from('data') })
  await capture(page, 'uploaded')
  await page.locator('button').dblclick()
  await capture(page, 'again')
  await page.locator('button').click()
  await capture(await browser.newPage(), 'other')
  await walk.write(root)
  await assert.rejects(walk.write(root), { code: 'EEXIST' })
  const json = await readFile(path.join(root, '.screenmap/out/graph.json'), 'utf8')
  assert.doesNotMatch(json, /hidden\.txt|about:blank|Upload/)
  const { edges, walk: recorded } = JSON.parse(json)
  assert.deepEqual(recorded.journeys[0].boxes, [[.1,.1,.2,.1], [.1,.3,.2,.1], null, null])
  assert.equal(edges.length, 2)
  assert.equal(recorded.review.shots.done.hash, recorded.review.shots.uploaded.hash)
  const archive = path.join(root, 'example.scrmap')
  execFileSync(process.execPath, [pack, root, '--platforms', 'chromium', '--out', archive])
  const map = JSON.parse(execFileSync('unzip', ['-p', archive, 'map.json'], { encoding: 'utf8' }))
  assert.deepEqual(map.walk, recorded)
})
