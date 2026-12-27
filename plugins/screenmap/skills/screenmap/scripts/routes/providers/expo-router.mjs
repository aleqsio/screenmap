// expo-router — file-based routing under app/. The directory tree *is* the URL
// space, so every route is deep-linkable and reachability needs no inference.

import fs from 'node:fs'
import path from 'node:path'
import { fileRoutes } from '../lib/file-routes.mjs'

export const meta = {
  id: 'expo-router',
  title: 'Expo Router',
  reach: 'deep-link',
}

const APP_DIRS = ['app', 'src/app']

function findAppDir(ctx) {
  return APP_DIRS.map((d) => path.join(ctx.projectRoot, d)).find((d) => fs.existsSync(d)) ?? null
}

// An `app/` directory is not by itself expo-router — plenty of react-navigation
// apps use app/ as a source root. The route tree is what distinguishes them:
// expo-router needs a _layout, and the dependency seals it.
export function detect(ctx) {
  const evidence = []
  let score = 0
  const appDir = findAppDir(ctx)
  if (!appDir) return { score: 0, evidence: ['no app/ or src/app/'] }

  const files = ctx.walk(appDir, { skip: null })
  const hasLayout = files.some((f) => /(^|\/)_layout\.[jt]sx?$/.test(ctx.rel(f)))
  if (hasLayout) {
    score += 0.6
    evidence.push(`${ctx.rel(appDir)}/ contains a _layout route`)
  } else {
    evidence.push(`${ctx.rel(appDir)}/ exists but has no _layout`)
  }

  if (ctx.deps()['expo-router']) {
    score += 0.35
    evidence.push('expo-router in package.json')
  }
  // A bare app/ tree of .tsx files with no _layout and no dependency is more
  // likely a source root than a router tree, so it stays below the threshold.
  if (!hasLayout && !ctx.deps()['expo-router']) score = 0.1

  return { score: Math.min(score, 1), evidence, appDir: ctx.rel(appDir) }
}

export function parse(ctx) {
  const appDir = findAppDir(ctx)
  if (!appDir) throw new Error('expo-router: no app/ or src/app/ directory')

  const EXTS = new Set(['.tsx', '.jsx', '.ts', '.js'])
  const NON_ROUTE_BASES = new Set(['+html', '+native-intent', '+middleware'])

  const entries = ctx.walk(appDir, { skip: null })
    .filter((f) => EXTS.has(path.extname(f)))
    .map((f) => {
      const relApp = path.relative(appDir, f).split(path.sep).join('/')
      const noExt = relApp.slice(0, -path.extname(relApp).length)
      const base = path.posix.basename(noExt)
      const dir = path.posix.dirname(noExt)
      return { abs: f, noExt, base, dir: dir === '.' ? '' : dir }
    })
    .filter((e) => !e.base.endsWith('+api') && !NON_ROUTE_BASES.has(e.base))

  return fileRoutes(ctx, appDir, entries)
}
