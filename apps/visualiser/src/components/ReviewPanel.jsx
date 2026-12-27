import { useEffect, useRef } from 'react'

export default function ReviewPanel({ mode, dismiss, order, index, reviewed, net, images, flags, notes, jump, saveNote }) {
  const dialog = useRef(null)
  const progress = mode === 'progress'
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    el.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'center' })
    return () => el.close()
  }, [])
  const groups = []
  if (progress) order.forEach((f,i) => {
    const title = net.stops.get(f.id)?.[0].tour.title ?? (i === 0 ? f.label : 'Other screens')
    if (groups.at(-1)?.title !== title) groups.push({ title, indices: [] })
    groups.at(-1).indices.push(i)
  })
  return <dialog ref={dialog} onCancel={dismiss} aria-label={progress ? 'Review progress' : 'Flag note'}
    className={'panel m-auto max-h-[85vh] overflow-auto bg-background p-5 text-foreground backdrop:bg-black/50 ' + (progress ? 'w-[min(1000px,94vw)]' : 'w-[min(430px,94vw)]')}>
    {progress ? <>
      <header className="sticky -top-5 z-10 -mx-5 -mt-5 flex items-center justify-between border-b bg-background p-4 text-sm">
        <strong>Review progress · {reviewed.size} / {order.length}</strong>
        <span>✓ Reviewed　● Current　⚑ Flagged</span>
        <button onClick={dismiss}>Close · G</button>
      </header>
      {groups.map(({ title, indices }) =>
        <section key={indices[0]} className="flex items-start gap-4 border-b py-4">
          <div className="w-32 shrink-0 text-sm"><strong>{title}</strong>
            <div className="mt-1 font-mono text-xs">{indices.filter(i => reviewed.has(i)).length} / {indices.length}</div>
            <div className="mt-2 flex gap-0.5">{indices.map(i =>
              <span key={i} className={'h-1 w-2 rounded-full ' + (flags.includes(order[i].id) ? 'bg-orange-500' : reviewed.has(i) ? 'bg-primary' : 'bg-secondary')} />)}</div>
          </div>
          <div className="flex flex-wrap gap-3">{indices.map(i => {
            const f = order[i]
            return <button key={i} aria-current={index === i} title={f.title} onClick={() => jump(i)}
              className="relative w-16 rounded-lg p-1 text-xs hover:bg-secondary aria-current:ring-2 aria-current:ring-primary">
              <img src={images.get(f.screenshot)} className={'mx-auto h-24 rounded object-contain ' + (reviewed.has(i) && i !== index ? 'opacity-50' : '')} alt={f.title} />
              <span className="mt-1 block font-mono">{i === index ? '● ' : ''}{i+1}{reviewed.has(i) ? ' ✓' : ''}</span>
              {flags.includes(f.id) && <span className="absolute right-0 top-0 rounded bg-orange-500 px-1 text-black">⚑</span>}
            </button>
          })}</div>
        </section>)}
    </> : <form onSubmit={e => { e.preventDefault(); saveNote(e.currentTarget.elements.note.value.trim()) }}>
      <label className="block font-bold">Flag · {order[index].label}
        <textarea autoFocus name="note" defaultValue={notes[order[index].id]} rows={4} placeholder="What caught your eye?"
          className="mt-3 block w-full rounded-lg border bg-card p-3 font-sans text-sm font-normal"
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form.requestSubmit() }} />
      </label>
      <div className="mt-3 flex justify-between text-sm"><button type="button" onClick={dismiss}>Cancel · Esc</button>
        <button className="rounded-lg bg-primary px-3 py-2 text-primary-foreground">Save flag</button></div>
    </form>}
  </dialog>
}
