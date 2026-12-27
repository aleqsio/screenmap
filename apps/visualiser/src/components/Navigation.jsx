import Review from './Review'
import { network } from '../lib/walk'
import { createPortal } from 'react-dom'
import { MousePointer2 } from 'lucide-react'
import SidePanel from './SidePanel'
import { useEffect, useMemo, useRef, useState } from 'react'
import { nodeLabel } from '../lib/label'

const empty = []
const keys = [
  ['↑ ↓', 'Choose an action'], ['0–9', 'Type an exit number'], ['→ Enter', 'Follow selection'],
  ['←', 'Retrace your steps'], ['Shift ←', 'Switch entrances and exits'], ['V', 'Next screen variant'],
  ['/', 'Search screens and actions'], ['J', 'Journeys'], ['D', 'Route to a destination'],
  ['Space', 'Play or pause a journey'], ['N', 'Find an unexplored branch'], ['G', 'Fit graph'],
  ['R', 'Review captures'], ['E', 'Toggle numbers'], ['Esc', 'Dismiss'], ['?', 'Shortcuts'],
]
const chip = 'whitespace-nowrap rounded-lg px-3 py-1.5 font-mono text-xs hover:bg-secondary focus-visible:outline-2'

function indexMap(map) {
  const frames = new Map()
  const sections = new Set(map.walk?.edges?.filter(e => e.raw === 'Scroll').map(e => e.to))
  for (const node of map.nodes) {
    const variants = [{ name: '', screenshot: node.capture.screenshot }, ...node.capture.states ?? []]
    for (const { name, screenshot } of variants) {
      const id = name ? node.id + '--' + name : node.id
      const title = map.walk?.labels?.[id] ?? (nodeLabel(node) + (name ? ' · ' + name.replaceAll('-', ' ') : ''))
      const label = sections.has(id) ? title : title.split(' · ')[0]
      frames.set(id, { id, node, name, screenshot, title, label, variants })
    }
  }
  return frames
}

export default function Navigation({ bundle, platform, onReview, map, phone, selected, state, onLocate, onPreview, onOverview, hidden }) {
  const frames = useMemo(() => indexMap(map), [map])
  const edges = map.walk?.edges ?? map.edges
  const journeys = map.walk?.journeys ?? empty
  const net = useMemo(() => network(edges, journeys, frames), [frames, edges, journeys])
  const [sidebar, toggle] = useState(window.innerWidth > 900)
  const list = useRef(null)
  const [reviewing, review] = useState(false)
  const [enabled, enable] = useState(false)
  const [digits, type] = useState('')
  const [trail, setTrail] = useState([])
  const [panel, setPanel] = useState('')
  const [query, setQuery] = useState('')
  const [incoming, setIncoming] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [playing, play] = useState(false)
  const [visited, visit] = useState(new Set())
  const [taken, take] = useState(new Set())
  const [target, setTarget] = useState('')
  const current = trail.at(-1)
  const { id, tour, pos } = current ?? {}
  const frame = frames.get(id)
  const routing = panel === 'destination'
  const search = panel === 'search' || routing
  const library = panel === 'journeys'
  const path = useMemo(() => {
    if (!target) return
    const observed = net.routes(target)
    return observed.get(id) ?? net.routes(target, true).get(id)
  }, [net, id, target])
  function exits(entry) {
    const list = net.options(entry)
    const preferred = entry === current && path?.edge
    if (preferred) list.sort((a,b) => Number(b.key === preferred.key) - Number(a.key === preferred.key))
    return list
  }
  const choices = []
  function add(to, action, step = {}) {
    const dest = frames.get(to)
    if (dest) choices.push({ ...step, dest, action })
  }
  if (library) {
    for (const journey of journeys) add(journey.frames[0], journey.title, { journey })
  } else if (search) {
    const term = query.trim().toLowerCase()
    for (const f of frames.values()) {
      if ((!routing || f.id !== id) && (f.title + ' ' + f.id).toLowerCase().includes(term)) add(f.id, f.title)
    }
    if (term && !routing) for (const edge of edges) {
      if (edge.raw?.toLowerCase().includes(term)) add(edge.to, edge.raw)
    }
  } else if (incoming) {
    for (const edge of net.entrances.get(id) ?? []) add(edge.from, edge.raw, edge)
  } else if (current) {
    for (const step of exits(current)) add(step.to, step.raw, step)
  }
  const pick = choices[cursor]
  const from = frame?.node.id
  const to = pick?.dest.node.id
  const preview = !reviewing && enabled && !hidden && !panel && pick?.key != null && from !== to
    ? (incoming ? to + '→' + from : from + '→' + to) : null
  useEffect(() => {
    onPreview(preview)
    return () => onPreview(null)
  }, [onPreview, preview])
  const next = choices.find(s => s.active)
  function branch() {
    for (let i = trail.length - 1; i >= 0; i--) {
      const list = exits(trail[i])
      const offset = i === trail.length - 1 && !incoming ? cursor + 1 : 0
      const unseen = s => s.key != null && !taken.has(s.key)
      const step = [...list.slice(offset), ...list.slice(0, offset)].find(unseen)
      if (step) return { i, index: list.indexOf(step) }
    }
  }
  const pending = branch()
  const fresh = journeys.find(j => !visited.has(j.frames[0]))
  const all = [...frames.values()]
  const jump = fresh ? frames.get(fresh.frames[0]) : all.find(f => !visited.has(f.id)) ??
    all.find(f => net.options(f).some(s => s.key != null && !taken.has(s.key)))
  function reset(nextPanel = '') {
    type(''); setPanel(nextPanel); setCursor(0); setIncoming(false); setQuery(''); play(false)
  }
  function enter(entry, previous = trail, autoplay = false) {
    reset()
    if (entry.id === target) setTarget('')
    visit(new Set(visited).add(entry.id))
    setTrail([...previous, entry])
    const f = frames.get(entry.id)
    onLocate(f.node.id, f.name)
    play(autoplay && entry.pos + 1 < entry.tour.frames.length)
  }
  const active = selected && state ? selected + '--' + state : selected
  useEffect(() => {
    if (reviewing && !hidden) return
    if (!active || hidden) { enable(false); reset(); return }
    if (active !== id && frames.has(active)) {
      reset()
      visit(old => new Set(old).add(active))
      setTrail(old => [...old, { id: active, ...net.stops.get(active)?.[0] }])
      if (active === target) setTarget('')
    }
  }, [active, hidden, frames, net, id, target, reviewing])
  function open(name = '') {
    if (!active) enter(current ?? { id: map.walk?.start || map.nodes[0].id }, current ? trail.slice(0,-1) : [])
    enable(true)
    reset(name)
  }
  function go(entry, autoplay, choice) {
    enter(entry, [...trail.slice(0, -1), { ...current, cursor: search || library ? 0 : choice ?? cursor, incoming, target }], autoplay)
  }
  function variant() {
    const list = [...frames.values()].filter(f => f.node === frame.node)
    go({ id: list[(list.indexOf(frame) + 1) % list.length].id })
  }
  function follow(option, autoplay = false) {
    if (!option) return
    const id = option.dest.id
    if (routing) { setTarget(id); reset(); return }
    if (!incoming && option.key != null) take(new Set(taken).add(option.key))
    const stop = option.stop
    const checkpoint = option.journey ? { tour: option.journey, pos: 0 }
      : stop ? { tour: stop.tour, pos: stop.pos + 1 }
      : net.stops.get(id)?.find(s => s.pos + 1 < s.tour.frames.length)
    go({ id, ...checkpoint }, autoplay, choices.indexOf(option))
  }
  function rewind(i, index) {
    reset()
    const entry = trail[i]
    if (entry.id === target) setTarget('')
    if (index == null) setIncoming(!!entry.incoming)
    setCursor(index ?? (target === entry.target ? entry.cursor ?? 0 : 0))
    setTrail(trail.slice(0, i + 1))
    const f = frames.get(entry.id)
    onLocate(f.node.id, f.name)
  }
  function exploreNext() {
    if (pending) rewind(pending.i, pending.index)
    else if (jump) go({ id: jump.id, ...net.stops.get(jump.id)?.[0] })
  }
  function toggleNumbers() {
    if (enabled) { enable(false); reset() } else open()
  }
  function dismiss() {
    if (!panel) enable(false)
    reset()
  }
  function space() {
    if (!next || target) return
    setCursor(choices.indexOf(next))
    play(!playing)
  }
  useEffect(() => {
    if (!playing) return
    if (!next) return
    const timer = setTimeout(() => follow(next, true), 2000)
    return () => clearTimeout(timer)
  })
  useEffect(() => {
    list.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
  }, [cursor, current, panel, incoming, enabled])
  useEffect(() => {
    if (!digits) return
    const timer = setTimeout(() => follow(choices[Number(digits)-1]), 500)
    return () => clearTimeout(timer)
  })
  function number(k) {
    play(false)
    const value = Number(digits + k)
    if (!value || value > choices.length) { type(''); return }
    if (value * 10 > choices.length) follow(choices[value-1])
    else { type(String(value)); setCursor(value-1) }
  }
  useEffect(() => {
    function key(e) {
      if (reviewing || hidden || !map.nodes.length || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.defaultPrevented) return
      const k = e.key
      if (document.querySelector('dialog[open],[role=dialog]')) return
      if (e.target.closest('input,textarea,select,[contenteditable=true]') &&
        !(search && ['ArrowDown','ArrowUp','Enter','Escape'].includes(k))) return
      if (k === 'r' && map.walk?.review) startReview()
      else if (k === 'e') toggleNumbers()
      else if (k === 'g') { reset(); enable(false); onOverview() }
      else if (k === '?') open(panel === 'help' ? '' : 'help')
      else if (k === '/') open('search')
      else if (k === 'j') open(library ? '' : 'journeys')
      else if (k === 'd') open('destination')
      else if (!enabled) return
      else if (k === 'Escape') dismiss()
      else if (panel === 'help') return
      else if ((k === 'Enter' || k === ' ') && e.target.closest('button:focus-visible')) return
      else if (k === 'ArrowUp' || k === 'ArrowDown') {
        type(''); play(false)
        setCursor((cursor + (k === 'ArrowDown' ? 1 : -1) + choices.length) % (choices.length || 1))
      } else if (k === 'ArrowLeft' && e.shiftKey && !panel) { reset(); setIncoming(!incoming) }
      else if (k === 'ArrowLeft') { if (panel) dismiss(); else if (trail.length > 1) rewind(trail.length - 2) }
      else if (k === 'ArrowRight' || k === 'Enter') { if (pick) follow(pick); else if (!panel && !incoming) exploreNext() }
      else if (/^[0-9]$/.test(k)) number(k)
      else if (k === 'n' && !panel) exploreNext()
      else if (k === 'v' && !panel && frame.variants.length > 1) variant()
      else if (k === ' ' && !panel) space()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  function startReview() {
    enable(false); reset(); review(true)
  }
  if (hidden || !map.nodes.length) return null
  if (reviewing) return <Review {...{ bundle, platform, frames, net, phone, onReview, onLocate, onPreview, active }}
    close={explore => { review(false); enable(explore) }} />
  const hint = pending ? (pending.i === trail.length - 1 ? 'Unexplored exit ' + (pending.index + 1) : 'Back to ' + frames.get(trail[pending.i].id).label) : jump && 'Jump to ' + (fresh?.title ?? jump.label)
  return <>
    {!enabled && !map.flows.length && journeys.length > 0 && <SidePanel title="Journeys" count={journeys.length}
      open={sidebar} onToggle={() => toggle(!sidebar)}
      items={journeys.map((tour, key) => ({
        key, kind: 'flow', label: tour.title, title: tour.frames.length + ' checkpoints',
        onClick: () => { enable(true); enter({ id: tour.frames[0], tour, pos: 0 }) },
      }))} />}
    <div className="panel absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 p-1 text-xs">
      {map.walk?.review && <button className={chip} onClick={startReview}>Review · R</button>}
      <button className={chip + ' aria-pressed:bg-primary aria-pressed:text-primary-foreground'} aria-pressed={enabled}
        onClick={toggleNumbers}>Numbers · E</button>
      <button className={chip} onClick={() => open('search')}>Find · /</button>
      <button className={chip} onClick={() => open('destination')}>Route · D</button>
      <button className={chip} onClick={() => open('help')}>?</button>
    </div>
    {enabled && frame && <>
      {!panel && !incoming && active === id && phone?.querySelector('img') && createPortal(
        <div className="pointer-events-none absolute inset-[5px]">
          {choices.map((step, i) => {
            if (!step.box) return null
            const shared = choices.flatMap((s, j) => String(s.box) === String(step.box) ? [j] : [])
            if (i !== (shared.includes(cursor) ? cursor : shared[0])) return null
            const [x,y,w,h] = step.box
            const chosen = cursor === i
            const color = chosen ? '#1463ed' : taken.has(step.key) ? '#526278' : '#00776a'
            return <button key={i} aria-label={step.dest.title} title={step.dest.title}
              className="nodrag nopan pointer-events-auto absolute rounded-sm hover:outline-2 hover:outline-white"
              onClick={e => { e.stopPropagation(); follow(step) }}
              style={{ left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%',
                zIndex: chosen ? 2 : 1, boxShadow: chosen ? '0 0 0 1px white, 0 0 0 3px #1463ed, 0 0 0 4px white, 0 2px 8px 3px #00266966' : '0 0 0 1px ' + color + ', 0 0 0 2px white' }}>
              <span className="absolute -left-1 -top-1 grid h-3 min-w-3 place-items-center rounded-full px-0.5 font-mono text-[8px] font-bold text-white ring-1 ring-white" style={{ background: color }}>{shared.map(j => j + 1).join('/')}</span>
              {chosen && <MousePointer2 size={18} color="white" fill={color} className="pointer-events-none absolute drop-shadow-md"
                style={{ left: x + w > .9 ? '76%' : '92%', top: y + h > .93 ? '-12px' : '75%', transform: y + h > .93 ? 'scaleY(-1)' : undefined }} />}
            </button>
          })}
        </div>, phone)}
      <aside className="panel absolute left-4 top-[88px] z-10 flex max-h-[calc(100%-208px)] w-[min(252px,calc(50vw-110px))] flex-col gap-2 p-3 text-xs max-md:top-auto max-md:bottom-20 max-md:max-h-[25%] max-md:w-64">
        <div className="flex items-center justify-between gap-1">
          <button onClick={() => trail.length > 1 && rewind(trail.length-2)} disabled={trail.length < 2}
            title={trail.map(t => frames.get(t.id).title).join(' → ')} className="truncate text-left font-semibold">
            {trail.length > 1 && '← '}{tour ? tour.title + ' · ' + (pos+1) + '/' + tour.frames.length : frame.label}
          </button>
          <button className="shrink-0" onClick={() => open(library ? '' : 'journeys')}>Journeys · J</button>
        </div>
        {panel === 'help' ? <div className="overflow-auto">{keys.map(([label, hint]) =>
          <p key={label} className="border-t py-2"><kbd className="inline-block w-14">{label}</kbd>{hint}</p>)}</div> : <>
          {search ? <input autoFocus aria-label={routing ? 'Destination' : 'Search'} value={query} placeholder={routing ? 'Route to…' : 'Find screen or action…'}
            className="rounded border bg-card p-2" onChange={e => { setQuery(e.target.value); setCursor(0) }} />
            : !library && <>
              {target && <button className="rounded bg-secondary p-2 text-left" role="status" onClick={() => { setTarget(''); reset() }}>
                → {frames.get(target).title} ×<br/>
                {path ? path.distance + (path.distance === 1 ? ' step' : ' steps') + (path.suggested ? ' · Includes visible links' : ' · Observed') : 'No mapped route from here'}</button>}
              <div className="flex justify-between border-t pt-2">
                <button onClick={() => { reset(); setIncoming(!incoming) }}>{incoming ? '← Entrances' : 'Exits →'} {digits}</button>
                {next && !target && <button onClick={space}>{playing ? 'Pause' : 'Play'} · Space</button>}
                {frame.variants.length > 1 && <button onClick={variant}>Variant · V</button>}
              </div>
            </>}
          <div ref={list} className="min-h-0 overflow-auto">
            {choices.map(({ dest, action, journey, stop, key, link }, i) => {
              const context = stop ?? net.stops.get(dest.id)?.find(s => s.pos + 1 < s.tour.frames.length)
              const named = action && !link && action !== dest.title && !['Observed tap', 'Tap button', 'Follow link'].includes(action)
              const badge = journey ? journey.frames.length + ' checkpoints' : [
                !incoming && key != null && key === path?.edge.key && '→ Route',
                context?.tour.title,
                stop && key == null ? 'Checkpoint' : link ? 'Link' : key != null && 'Observed',
                taken.has(key) ? '✓ Taken' : visited.has(dest.id) && 'Visited',
              ].filter(Boolean).join(' · ')
              return <button key={i} onPointerMove={() => { if (!playing && !digits && cursor !== i) setCursor(i) }}
                aria-current={cursor === i} title={dest.title} onClick={() => follow(choices[i])}
                className="flex w-full items-center gap-2 rounded-md p-2 text-left hover:bg-muted aria-current:bg-primary aria-current:text-primary-foreground">
                <kbd className="w-5 shrink-0 text-center">{i + 1}</kbd>
                <span className="min-w-0">
                  <b className="block truncate first-letter:uppercase">{journey || named ? action : dest.title}</b>
                  {badge && <small className="block opacity-80">{badge}</small>}
                </span>
              </button>
            })}
            {!pick && <p className="py-2">{search ? 'No matches' : library ? 'No recorded journeys' : incoming ? 'No known entrances' : 'No known exits'}</p>}
          </div>
          {!panel && hint && <button className="shrink-0 truncate border-t pt-2 text-left" onClick={exploreNext}>{hint} · N</button>}
          <button className="text-left text-[10px] text-muted-foreground" title="Reset progress"
            onClick={() => { visit(new Set([id])); take(new Set()); setTrail([current]); setTarget(''); reset() }}>
            {visited.size}/{frames.size} screens · {taken.size}/{net.count} transitions ↺
          </button>
        </>}
      </aside>
    </>}
  </>
}
