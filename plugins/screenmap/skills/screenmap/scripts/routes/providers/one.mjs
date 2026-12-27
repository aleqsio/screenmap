// One file routes, web target. Do not execute user configuration or route modules.
import fs from 'node:fs'
import path from 'node:path'
import { fileRoutes } from '../lib/file-routes.mjs'

export const meta = { id: 'one', title: 'One', reach: 'deep-link' }

function directory(ctx) {
  return ['routes', 'src/routes', 'app'].map(dir => path.join(ctx.projectRoot, dir))
    .find(dir => fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory())
}

export function detect(ctx) {
  if (!ctx.deps().one) return { score: 0, evidence: ['no one dependency'] }
  const dir = directory(ctx)
  return dir
    ? { score: 1, evidence: ['one in package.json', ctx.rel(dir) + '/ route tree'] }
    : { score: 0, evidence: ['no supported One route directory'] }
}

export function deepLinkTemplates(scheme) {
  return { devBuild: scheme ? scheme + '://<urlPath minus leading slash>' : null }
}

export function parse(ctx) {
  if (['routes.ts', 'src/routes.ts'].some(file => fs.existsSync(path.join(ctx.projectRoot, file))))
    throw new Error('one: declarative route trees require the custom provider')
  const root = directory(ctx)
  if (!root) throw new Error('one: expected routes/, src/routes/ or app/')
  const entries = new Map()
  for (const abs of ctx.walk(root)) {
    const file = path.relative(root, abs).split(path.sep).join('/')
    if (!/\.[jt]sx?$/.test(file) || /\.(d|native|android|ios|macos)\.[jt]sx?$/.test(file)) continue
    const stem = file.replace(/\.[jt]sx?$/, '')
    const web = stem.endsWith('.web')
    const noExt = stem.replace(/\.web$/, '').replace(/\+(ssg|ssr|spa)$/, '')
    const base = path.posix.basename(noExt)
    if (base.startsWith('+') || base.endsWith('+api') || base.startsWith('_') && base !== '_layout') continue
    const previous = entries.get(noExt)
    if (previous?.web === web) throw new Error('one: duplicate route ' + noExt)
    if (previous && !web) continue
    const dir = path.posix.dirname(noExt)
    entries.set(noExt, { abs, web, noExt, base, dir: dir === '.' ? '' : dir })
  }
  return fileRoutes(ctx, root, [...entries.values()])
}
