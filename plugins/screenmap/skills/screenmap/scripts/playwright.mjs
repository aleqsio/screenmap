// Adapt existing Playwright checks without adding a test runner dependency.
// Screen names are supplied by the test. Never derive them from page content.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const pages = new WeakMap()

// Runs in the page. Measure at capture time, before scrolling or navigation.
function watch(binding) {
  window[binding + '_stop']?.()
  const controller = new AbortController()
  window[binding + '_stop'] = () => controller.abort()
  const controls = 'a[href],button,summary,input,select,textarea,[role=button],[role=tab]'
  const boxes = new WeakMap()
  for (const control of document.querySelectorAll(controls)) {
    const target = control.matches('input[type=file]') ? control.closest('label') ?? control : control
    const { left, top, width, height, bottom, right } = target.getBoundingClientRect()
    if (!width || !height || left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) continue
    if (!target.contains(document.elementFromPoint(left + width / 2, top + height / 2))) continue
    boxes.set(control, [left / innerWidth, top / innerHeight, width / innerWidth, height / innerHeight])
  }
  function record(event) {
    const control = event.target.closest(controls)
    if (!control || control.matches('input[type=file]') !== (event.type === 'change')) return
    window[binding](boxes.get(control) ?? null)
  }
  for (const type of ['click', 'change'])
    document.addEventListener(type, record, { capture: true, signal: controller.signal })
}

async function observe(page) {
  let state = pages.get(page)
  if (!state) {
    state = { binding: '__screenmap_' + randomUUID(), pending: null }
    await page.exposeBinding(state.binding, ({ frame }, box) => {
      const pending = state.pending
      if (!pending || frame !== page.mainFrame()) return
      pending.count++
      if (Array.isArray(box) && box.length === 4 && box.every(n => Number.isFinite(n) && n >= 0 && n <= 1))
        pending.box = box
    })
    pages.set(page, state)
  }
  if (state.pending) state.pending.closed = true
  const pending = { count: 0, box: null, closed: false }
  await page.evaluate(watch, state.binding)
  state.pending = pending
  return pending
}

export function createWalk({ appName, revision, group = 'web' }) {
  if (!appName || !revision) throw new Error('Provide an app name and capture revision')
  const images = new Map()
  const shots = Object.create(null)
  const journeys = []
  const edges = []

  function journey(title) {
    const frames = [], boxes = []
    journeys.push({ title, frames, boxes })
    let lastPage, pending
    return async function capture(page, id, png) {
      if (typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id) || id.includes('--') || id in Object.prototype)
        throw new Error('Use a filename-safe checkpoint ID without double hyphens')
      const bytes = png ?? await page.screenshot({ animations: 'disabled', type: 'png' })
      if (!Buffer.isBuffer(bytes) || bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a')
        throw new Error('Expected a Playwright PNG buffer')
      const hash = createHash('sha256').update(bytes).digest('hex')
      if (shots[id] && shots[id].hash !== hash) throw new Error('Different screenshots for checkpoint ' + id)
      if (frames.length) {
        const box = lastPage === page && !pending.closed && pending.count === 1 ? pending.box : null
        boxes.push(box)
        // Gaps and participant changes are checkpoints only, never graph edges.
        if (box) edges.push({ from: frames.at(-1), to: id, raw: 'Observed control', box })
      }
      lastPage = page
      pending = await observe(page)
      frames.push(id)
      images.set(id, bytes)
      shots[id] = { hash, revision }
    }
  }

  async function write(root) {
    if (!images.size || journeys.some(j => !j.frames.length)) throw new Error('Capture each journey before writing')
    const base = path.join(root, '.screenmap')
    await mkdir(base, { recursive: true })
    const out = path.join(base, 'out')
    // Refuse to mix a previous run's screenshots or flows into a new archive.
    await mkdir(out)
    await mkdir(path.join(out, 'screens'))
    const routes = []
    for (const [id, bytes] of images) {
      routes.push({ id, slug: id, title: id.replaceAll('-', ' ') })
      await writeFile(path.join(out, 'screens', id + '.png'), bytes)
    }
    const walk = { start: journeys[0].frames[0], journeys, edges, review: { group, revision, shots } }
    await writeFile(path.join(out, 'graph.json'), JSON.stringify({ appName, mode: 'playwright', routes, edges, walk }))
  }
  return { journey, write }
}
