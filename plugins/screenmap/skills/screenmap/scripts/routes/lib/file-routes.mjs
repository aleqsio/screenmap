// Both file routers use the same groups, layouts, params and link syntax.
// Providers choose which files participate and normalize their route names.
import path from 'node:path'
import { extractHints } from './hints.mjs'
import { importedLinkSources } from './link-sources.mjs'

export function fileRoutes(ctx, appDir, entries) {
  const rel = ctx.rel
  const layoutEntries = entries.filter((e) => e.base === '_layout')
  const screenEntries = entries.filter((e) => e.base !== '_layout')

  const layoutsByDir = {}
  for (const l of layoutEntries) {
    const src = ctx.readFileOrNull(l.abs) ?? ''
    const nav = src.match(/<\s*(NativeTabs|Tabs|Stack|Drawer|Slot)\b/)
    layoutsByDir[l.dir] = { file: rel(l.abs), dir: l.dir, navigator: nav ? nav[1] : null, src }
  }

  function nearestLayout(dir) {
    let d = dir
    while (true) {
      if (layoutsByDir[d]) return layoutsByDir[d]
      if (d === '') return null
      const parent = path.posix.dirname(d)
      d = parent === '.' ? '' : parent
    }
  }

  const presentations = []
  for (const l of Object.values(layoutsByDir)) {
    for (const tag of l.src.match(/<[\w.]*Screen\b[^>]*>/g) ?? []) {
      const name = tag.match(/name\s*=\s*["']([^"']+)["']/)?.[1]
      const presentation = tag.match(/presentation\s*:\s*["']([a-zA-Z]+)["']/)?.[1]
      if (name && presentation)
        presentations.push({ prefix: l.dir ? `${l.dir}/${name}` : name, presentation })
    }
  }

  function toSlug(noExt) {
    let s = noExt === 'index' ? 'index' : noExt.replace(/\/index$/, '')
    s = s.replace(/[()[\]]/g, '').replace(/\.\.\./g, '').replace(/\//g, '_')
    return s || 'index'
  }

  const routes = screenEntries.map((e) => {
    const segments = e.noExt.split('/')
    if (segments[segments.length - 1] === 'index') segments.pop()
    const urlSegments = segments.filter((s) => !(s.startsWith('(') && s.endsWith(')')))
    const urlPath = '/' + urlSegments.join('/')
    const params = segments
      .filter((s) => s.startsWith('[') && s.endsWith(']'))
      .map((s) => s.slice(1, -1).replace(/^\.\.\./, ''))
    const layout = nearestLayout(e.dir)
    const presentation =
      presentations.find((p) => e.noExt === p.prefix || e.noExt.startsWith(p.prefix + '/'))
        ?.presentation ?? null
    const src = ctx.readFileOrNull(e.abs) ?? ''
    const stateHints = extractHints(src)
    if (presentation && /modal/i.test(presentation))
      stateHints.push({ type: 'router-modal', presentation })
    return {
      id: e.noExt, file: rel(e.abs), urlPath, slug: toSlug(e.noExt), params,
      navigator: layout?.navigator ?? null, layoutDir: layout?.dir ?? null,
      presentation, stateHints, _src: src,
    }
  })

  const matchers = routes.map((r) => ({ route: r, re: ctx.routeMatcher(r.urlPath) }))
  const HREF_RE = /href=\{?\s*["'`]([^"'`]+)["'`]/g
  const PATHNAME_RE = /pathname\s*:\s*["'`]([^"'`]+)["'`]/g
  const ROUTER_RE = /(?:router|navigation)\.(?:push|replace|navigate)\(\s*["'`]([^"'`]+)["'`]/g

  // A route's links live in its own source and the modules it imports one hop
  // out (see lib/link-sources.mjs).
  const imported = importedLinkSources(ctx, routes, (r) => r._src)

  const edges = []
  for (const r of routes) {
    const raws = new Set()
    const sources = [r._src, ...imported.get(r).map((m) => m.src)]
    for (const src of sources)
      for (const re of [HREF_RE, PATHNAME_RE, ROUTER_RE])
        for (const m of src.matchAll(re)) raws.add(m[1])
    for (const raw of raws) {
      let t = raw.split(/[?#]/)[0]
      if (/^(https?|mailto|tel):/.test(t)) continue
      if (!t.startsWith('/')) {
        t = path.posix.normalize(path.posix.join(path.posix.dirname(r.urlPath), t))
        if (!t.startsWith('/')) t = '/' + t
      }
      if (t === '') t = '/'
      // group segments are legal in hrefs but absent from urlPath; template-literal
      // params (`/user/${id}`) become a concrete dummy for matching
      const probe =
        t.split('/')
          .filter((s) => !(s.startsWith('(') && s.endsWith(')')))
          .join('/')
          .replace(/\$\{[^}]*\}/g, 'X') || '/'
      const hit = matchers.find((m) => m.re.test(probe))
      edges.push({ from: r.id, to: hit?.route.id ?? null, raw, target: t })
    }
  }

  for (const r of routes) delete r._src
  const layouts = Object.values(layoutsByDir).map(({ src, ...l }) => l)
  return { appDir: rel(appDir), layouts, routes, edges }
}
