import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { loadBundle, withPlatform } from '../lib/loadBundle'
import ReviewPanel from './ReviewPanel'
import { walkthrough, handoff } from '../lib/walk'
import { MousePointer2 } from 'lucide-react'

const button = 'rounded-lg px-2 py-1 hover:bg-secondary aria-pressed:bg-primary aria-pressed:text-primary-foreground disabled:opacity-40'
const scopes = ['Everything', 'Changes', 'Flagged']

export default function Review({ bundle, platform, frames, net, phone, onReview, onLocate, onPreview, active, close }) {
  const { map, images, archive, manifest } = bundle
  const { group, shots, revision } = map.walk.review
  const key = 'review-' + [manifest.app.name, platform, group].join('-')
  const [saved, save] = useState(() => JSON.parse(localStorage.getItem(key) ?? '{}'))
  const [scope, choose] = useState(saved.scope ?? scopes[0])
  const [flags, flag] = useState(saved.flags ?? [])
  const [base, baseline] = useState()
  const [before, compare] = useState(false)
  const [crossing, cross] = useState(false)
  const [playing, play] = useState(false)
  const [panel, setPanel] = useState('')
  const notes = saved.notes ?? {}
  const [gallery, show] = useState(false)
  const cacheKey = '/' + encodeURIComponent(key) + '.scrmap'
  const previous = base?.map.walk.review.shots
  const missing = frames.size - Object.keys(shots).length
  const removed = previous ? Object.keys(previous).filter(k => !shots[k]) : []
  const order = useMemo(() => walkthrough(frames, net, map.walk.start, shots, id =>
    scope === 'Everything' || (scope === 'Flagged' ? flags.includes(id) : previous && previous[id]?.hash !== shots[id].hash)
  ), [frames, net, map, shots, scope, flags, previous])
  const signature = order.map(f => f.id + ':' + shots[f.id].hash).join(',')
  const record = saved[scope]?.signature === signature ? saved[scope] : { index: 0, seen: 0 }
  const { index, seen, gaps } = record
  const reviewed = useMemo(() => {
    const set = new Set(Array.from({ length: seen }, (_,i) => i))
    for (const i of gaps ?? []) set.delete(i)
    return set
  }, [seen, gaps])
  const current = order[index], next = order[record.resume ?? index+1]
  const id = current?.id
  const shot = shots[id]
  const old = previous?.[id]
  const oldImage = old && base.images.get(current.screenshot)
  const findings = flags.map(k => frames.get(k)).filter(f => f && shots[f.id])
  const boundary = handoff(net, order, index, next)
  const via = crossing && boundary?.origin
  const screen = via || current
  const matches = next && current ? net.options(current).filter(s => s.to === next.id) : []
  const transition = crossing ? boundary?.step : matches.find(s => s.stop) ?? (matches.length === 1 ? matches[0] : null)
  const edge = transition?.key != null && screen.node !== next.node ? screen.node.id + '→' + next.node.id : null
  const box = transition?.box
  const last = useRef()
  const locate = useRef(onLocate)
  locate.current = onLocate

  useEffect(() => {
    let live = true
    let loaded
    async function read() {
      const response = await (await caches.open('screenmap')).match(cacheKey)
      loaded = response && withPlatform(await loadBundle(await response.arrayBuffer()), platform)
      if (live) baseline(loaded ?? null)
      else loaded?.images.forEach(url => URL.revokeObjectURL(url))
    }
    read().catch(e => toast.error(String(e)))
    return () => { live = false; loaded?.images.forEach(url => URL.revokeObjectURL(url)) }
  }, [cacheKey, platform])
  async function pin() {
    play(false)
    if (!confirm('Save this map in this browser as the comparison baseline? This replaces the previous local snapshot, including older captures.')) return
    try {
      await (await caches.open('screenmap')).put(cacheKey, new Response(archive))
      baseline(bundle)
      change('Everything')
      toast.success('Baseline saved')
    } catch (e) { toast.error(String(e)) }
  }
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify({ ...saved, flags, scope })) }
    catch (e) { toast.error(String(e)) }
  }, [key, saved, flags, scope])
  useEffect(() => {
    if (screen && last.current !== screen.id) locate.current(screen.node.id, screen.name)
    else if (active && screen && active !== screen.id) close(true)
    last.current = screen?.id
  }, [active, screen, close])
  useEffect(() => {
    const seenHashes = new Set([...reviewed].map(i => shots[order[i].id].hash))
    const marks = new Map()
    for (const f of frames.values()) {
      const node = f.node.id
      if (flags.includes(f.id)) marks.set(node, 'flag')
      else if (marks.get(node) !== 'flag') {
        if (!shots[f.id]) marks.set(node, 'missing')
        else if (!seenHashes.has(shots[f.id].hash)) marks.set(node, 'pending')
        else if (!marks.has(node)) marks.set(node, 'seen')
      }
    }
    onReview(marks)
    return () => onReview(null)
  }, [flags, frames, onReview, order, reviewed, shots])
  useEffect(() => {
    onPreview(edge)
    return () => onPreview(null)
  }, [edge, onPreview])
  function openPanel(name) {
    play(false); compare(false); setPanel(name)
  }
  function saveNote(note) {
    save({ ...saved, notes: { ...notes, [id]: note } })
    if (!flags.includes(id)) flag([...flags, id])
    setPanel('')
  }
  function move(to, jump = false) {
    compare(false)
    const forward = !jump && to === index+1
    let resume
    if (forward) {
      to = record.resume ?? to
      if (!crossing && boundary) {
        if (boundary.origin && !reviewed.has(boundary.source)) {
          // A thumbnail jump may have skipped the entrance. Stop there,
          // then resume at the intended exit without replaying the detour.
          resume = to
          to = boundary.source
        } else { cross(true); return }
      }
    }
    cross(false)
    const done = to >= order.length
    if (done) { play(false); show(true) }
    const completed = new Set(reviewed)
    if (forward) completed.add(index)
    const limit = Math.max(-1, ...completed) + 1
    const skipped = Array.from({ length: limit }, (_,i) => i).filter(i => !completed.has(i))
    save({ ...saved, [scope]: { signature, resume, index: Math.max(0, Math.min(to, order.length-1)), seen: limit, gaps: skipped } })
  }
  function change(name) {
    choose(name); play(false); compare(false); show(false)
  }
  function toggle() {
    if (!id) return
    const updated = flags.includes(id) ? flags.filter(k => k !== id) : [...flags, id]
    flag(updated)
    if (flags.includes(id) && notes[id]) save({ ...saved, notes: { ...notes, [id]: undefined } })
    if (scope === 'Flagged' && !updated.length) change('Everything')
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(['Screenmap findings', ...findings.map(f => '- ' + f.id + ' · ' + f.node.file + (notes[f.id] ? ' — ' + notes[f.id] : ''))].join('\n'))
      toast.success('Findings copied')
    } catch (e) { toast.error(String(e)) }
  }
  useEffect(() => {
    if ((!playing && !crossing) || gallery || before || !current || active !== screen.id) return
    const timer = setTimeout(() => move(index+1), crossing ? 1650 : 2500)
    return () => clearTimeout(timer)
  })
  useEffect(() => {
    function pause() { play(false); compare(false); cross(false) }
    function release(e) { if (e.key === 'b') compare(false) }
    function keydown(e) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.defaultPrevented) return
      const k = e.key
      if (crossing) {
        if (k === 'ArrowRight' || k === 'Enter') move(index+1)
        else if (k === 'ArrowLeft' || k === 'Escape') pause()
        else if (k === 'e' && via) close(true)
        e.preventDefault(); e.stopImmediatePropagation()
        return
      }
      if (panel) {
        if (panel === 'progress' && k === 'g') { e.preventDefault(); setPanel('') }
        if (k === 'Escape') { e.preventDefault(); setPanel('') }
        e.stopImmediatePropagation()
        return
      }
      if (k === 'g' && !gallery) openPanel('progress')
      else if (k === 'Escape' && gallery) show(false)
      else if (k === 'Escape' || k === 'r' || k === 'e') close(k === 'e')
      else if (!current || gallery) return
      else if (k === 'ArrowRight' || k === 'ArrowLeft') { pause(); move(index + (k === 'ArrowRight' ? 1 : -1)) }
      else if (k === 'n') openPanel('note')
      else if (k === 'f' && !e.repeat) toggle()
      else if (k === 'b' && oldImage) compare(true)
      else if (k === ' ' && !e.repeat) play(!playing)
      else return
      e.preventDefault(); e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', keydown, true)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', pause)
    document.addEventListener('visibilitychange', pause)
    return () => {
      window.removeEventListener('keydown', keydown, true)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', pause)
      document.removeEventListener('visibilitychange', pause)
    }
  })
  const title = current?.title.replace(' · prior capture', '').replace(/ · \+\d+$/, '')
  const route = current?.stop
  const arrival = handoff(net, order, index-1)
  const jump = next && !transition
  return <>
    {panel && <ReviewPanel {...{ order, index, reviewed, net, images, flags, notes, saveNote }} mode={panel}
      dismiss={() => setPanel('')} jump={i => { setPanel(''); move(i, true) }} />}
    {screen && screen.id === active && phone && createPortal(
      <div className="pointer-events-none absolute inset-[5px]">
        {before && oldImage ? <img src={oldImage} alt="Baseline" /> : box &&
          <span className="absolute rounded-sm" style={{ left: box[0]*100+'%', top: box[1]*100+'%', width: box[2]*100+'%', height: box[3]*100+'%',
            boxShadow: '0 0 0 1px white, 0 0 0 3px #1463ed, 0 0 0 4px white' }}>
            <MousePointer2 size={18} color="white" fill="#1463ed" className="absolute bottom-0 right-0 translate-y-1/2" />
          </span>}
      </div>, phone)}
    {crossing ? <>
      <aside className={'panel absolute z-20 flex flex-col gap-3 p-4 text-sm ' + (via
        ? 'left-4 top-[100px] w-60' : 'left-1/2 top-1/2 w-72 -translate-x-1/2 -translate-y-1/2 text-center')}>
        <strong>{via ? 'Back to ' + via.label : 'Separate entry'}</strong>
        <button className="flex items-center justify-center gap-3" onClick={() => move(index+1)}>
          <img className="h-36 rounded shadow" alt="" src={images.get(next.screenshot)} />
          <span className="first-letter:uppercase">{boundary.title} →</span>
        </button>
      </aside>
      {!via && <div className="absolute inset-0 z-10 bg-background/90" />}
      <div className="panel absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 gap-3 p-1 text-xs">
        <button className={button} onClick={() => { cross(false); play(false) }}>← Back</button>
        <button className={button} aria-pressed="true" onClick={() => move(index+1)}>Continue →</button>
      </div>
    </> : <>
    <aside className="panel absolute left-4 top-[88px] z-10 flex max-h-[calc(100%-206px)] w-64 flex-col gap-3 overflow-auto p-3 font-sans text-xs">
      <div className="flex items-center justify-between"><strong>Review</strong>
        <button onClick={() => close(false)}>Close · Esc</button></div>
      <div className="flex justify-between">{scopes.map(s =>
        <button key={s} className={button} aria-pressed={scope===s} onClick={() => change(s)}>{s}</button>)}</div>
      {current ? <>
        <div className="flex justify-between"><b>{index+1} / {order.length}</b><span>{reviewed.size} reviewed</span></div>
        <div role="progressbar" aria-valuenow={reviewed.size} aria-valuemax={order.length} className="h-1 shrink-0 overflow-hidden rounded-full bg-secondary">
          <div className="h-full bg-primary" style={{ width: reviewed.size/order.length*100+'%' }} />
        </div>
        <div>
          {arrival?.origin && <div className="mb-1 text-muted-foreground">From {arrival.origin.label}</div>}
          {route && <small className="block font-mono uppercase tracking-wide">{route.tour.title} · {route.pos+1}/{route.tour.frames.length}</small>}
          <strong className="block text-lg first-letter:uppercase">{title}</strong>
        </div>
        <div title={shot.revision}>{shot.revision === revision ? 'Current revision' : 'Prior capture'}{previous && (!old ? ' · New' : old.hash !== shot.hash ? ' · Changed' : ' · Unchanged')}</div>
        {boundary ? <button className="rounded-lg bg-secondary p-3 text-left" onClick={() => move(index+1)}>
          {boundary.end && <strong className="block">{route.tour.title} ends here</strong>}
          {boundary.origin ? 'Back to ' + boundary.origin.label : 'Separate entry'} → {boundary.title}
        </button> : <div className={jump ? 'rounded bg-secondary p-2' : ''}>{next ? (transition ? transition.raw === 'Scroll' ? 'Scroll' : transition.key == null ? 'Checkpoint' : transition.link ? 'Link' : 'Next' : 'Jump') + ' → ' + next.label : 'Last screen'}</div>}
        {notes[id] && <button className="truncate rounded bg-secondary p-2 text-left" onClick={() => openPanel('note')}>⚑ {notes[id]}</button>}
        {oldImage && <strong>{before ? 'Showing baseline' : 'Hold B for baseline'}</strong>}
      </> : <span>{scope === 'Changes' && !previous ? 'Open Review options and save a baseline to compare future captures.' : 'No screens in this selection.'}</span>}
      <div className="flex items-center justify-between border-t pt-2">
        <button className={button} onClick={() => { play(false); show(true) }}>⚑ Flags · {findings.length}</button>
        <button className={button} onClick={() => openPanel('progress')}>Progress · G</button>
      </div>
      {scope === 'Changes' && removed.length > 0 && <details><summary>{removed.length} no longer captured</summary>{removed.join(', ')}</details>}
      <details>
        <summary className="cursor-pointer text-muted-foreground">Review options · {missing} missing</summary>
        <div className="mt-2 flex flex-col gap-1">
          <button className={button} disabled={base === undefined} onClick={pin}>{base ? 'Replace baseline' : 'Save baseline'}</button>
          <button className={button} onClick={() => { save({ ...saved, [scope]: undefined }); change(scope) }}>Restart review</button>
        </div>
      </details>
    </aside>
    {current && <div className="panel absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 p-1 text-xs">
      <button className={button} disabled={!index} onClick={() => move(index-1)}>← Back</button>
      <button className={button} onClick={() => play(!playing)}>{playing ? 'Pause' : 'Play'} · Space</button>
      <button className={button} aria-pressed={flags.includes(id)} onClick={toggle}>⚑ Flag · F</button>
      <button className={button} onClick={() => openPanel('note')}>{notes[id] ? 'Edit note' : 'Note'} · N</button>
      <button className={button} onClick={() => close(true)}>Explore · E</button>
      <button className={button} aria-pressed="true" onClick={() => move(index+1)}>{boundary?.origin ? 'Back to ' + boundary.origin.label : next ? 'Next' : 'Finish'} →</button>
    </div>}
    {gallery && <div className="absolute inset-0 z-30 grid place-items-center bg-black/40"><section className="panel max-h-[75%] w-4/5 overflow-auto p-5 font-sans">
      <header className="mb-4 flex justify-between"><strong>{reviewed.size === order.length ? 'Review complete · ' : reviewed.size + ' / ' + order.length + ' reviewed · '}{findings.length} flagged</strong>
        <button disabled={!findings.length} onClick={copy}>Copy findings</button><button onClick={() => show(false)}>Close · Esc</button></header>
      <div className="grid grid-cols-4 gap-4 text-xs">{findings.map(f =>
        <button key={f.id} onClick={() => { locate.current(f.node.id, f.name); close(true) }}>
          <img className="mx-auto max-h-72" src={images.get(f.screenshot)} alt={f.title} />{f.id}
          {notes[f.id] && <span className="mt-1 block whitespace-pre-wrap break-words text-left font-sans">{notes[f.id]}</span>}
        </button>)}</div>
    </section></div>}
    </>}
  </>
}
