// A checkpoint can skip screens or switch people. Only graph edges can route.
export function network(edges, journeys, frames) {
  const exits = new Map(), entrances = new Map(), stops = new Map()
  function append(index, id, item) {
    if (!index.has(id)) index.set(id, [])
    index.get(id).push(item)
  }
  const links = edges.filter(e => e.raw === 'Visible link')
  let count = 0
  for (const e of [...edges.filter(e => e.raw !== 'Visible link'), ...links]) {
    if (!frames.has(e.from) || !frames.has(e.to)) continue
    const link = e.raw === 'Visible link'
    const same = exits.get(e.from)?.filter(s => s.to === e.to)
    if (same?.length && link) {
      if (same.length === 1 && !same[0].box) {
        same[0].box = e.box
        same[0].context = e.context
      }
      continue
    }
    const step = { ...e, link, key: count++ }
    append(exits, e.from, step)
    append(entrances, e.to, step)
  }
  for (const tour of journeys) {
    tour.frames.forEach((id, pos) => append(stops, id, { tour, pos }))
  }
  function options({ id, tour, pos }) {
    const list = [...exits.get(id) ?? []]
    for (const stop of stops.get(id) ?? []) {
      const to = stop.tour.frames[stop.pos + 1]
      if (!frames.has(to)) continue
      const box = stop.tour.boxes?.[stop.pos]
      const matches = list.filter(s => s.to === to && !s.stop)
      const edge = matches.length === 1 ? matches[0] : matches.find(s => box && String(s.box) === String(box))
      const next = { ...edge, to, stop, box: box === undefined ? edge?.box : box, active: stop.tour === tour && stop.pos === pos }
      if (edge) list[list.indexOf(edge)] = next
      else list.push(next)
    }
    const rank = s => s.raw === 'Scroll' ? 6 : s.active ? 0 : s.stop ? 1 : s.box ? 2 : !s.link ? 3 : stops.has(s.to) ? 4 : 5
    return list.sort((a, b) => rank(a) - rank(b))
  }
  // Reverse breadth-first search gives the next step from every possible detour.
  function routes(target, links = false) {
    const paths = new Map([[target, { distance: 0 }]])
    for (const [id, path] of paths) {
      for (const edge of entrances.get(id) ?? []) {
        if (paths.has(edge.from) || (!links && edge.link)) continue
        paths.set(edge.from, { edge, distance: path.distance + 1, suggested: edge.link || path.suggested })
      }
    }
    return paths
  }
  return { options, entrances, stops, routes, count }
}

// Visit branches depth first. Continue through missing and identical frames
// without asking for another decision. Disconnected components come last.
export function walkthrough(frames, net, start, shots, include = () => true) {
  const visited = new Set(), shown = new Set(), order = []
  function append(f, via, stop) {
    const shot = shots[f.id]
    if (!shot || !include(f.id) || shown.has(shot.hash)) return
    shown.add(shot.hash)
    order.push({ ...f, via, stop })
  }
  function visit(id, stop, via) {
    if (!frames.has(id) || visited.has(id)) return
    // Don't enter somebody else's journey halfway through via a shortcut.
    const stops = net.stops.get(id)
    if (id !== start && !stop && stops?.every(s => s.pos > 0)) return
    visited.add(id)
    const f = frames.get(id)
    // An offscreen exit belongs to its measured viewport. Review that
    // viewport before the destination even when it shares the page node.
    if (via?.step.context && shots[id] && include(id) && !shown.has(shots[id].hash)) {
      const section = frames.get(via.step.context)
      const scroll = net.options(via.origin).find(s => s.to === section.id)
      const exit = net.options(section).find(s => s.to === id)
      append(section, { origin: via.origin, step: scroll })
      via = { origin: section, step: exit }
    }
    append(f, via, stop ?? stops?.[0])
    const options = net.options({ id, ...stop })
    const rank = s => s.raw === 'Scroll' ? 6 : s.active ? 0 : s.stop ? 1 : s.box && net.stops.has(s.to) ? 2 :
      !s.link ? 3 : net.stops.has(s.to) ? 4 : 5
    for (const step of options.sort((a,b) => rank(a) - rank(b))) {
      visit(step.to, step.stop && { tour: step.stop.tour, pos: step.stop.pos + 1 }, shots[id] && { origin: f, step })
    }
    for (const variant of f.variants) {
      if (variant.name) visit(f.node.id + '--' + variant.name)
    }
  }
  visit(start)
  for (const [id, stops] of net.stops) visit(id, stops[0])
  for (const id of frames.keys()) visit(id)
  return order
}

// Keep the actual DFS entrance. A more recently visited sibling may also
// point here, but it is not the branch we came back to.
export function handoff(net, order, index, next = order[index+1]) {
  const here = order[index]
  if (!here || !next || net.options(here).some(s => s.to === next.id)) return
  const stop = here.stop
  const source = order.findIndex(f => f.id === next.via?.origin.id)
  return { ...(source < 0 ? {} : next.via), source, title: next.stop?.tour.title ?? next.label,
    start: next.stop?.pos === 0, end: stop && stop.pos === stop.tour.frames.length - 1 }
}
