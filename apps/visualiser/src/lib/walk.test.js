import { test } from 'node:test'
import assert from 'node:assert/strict'
import { network, walkthrough, handoff } from './walk.js'

const tour = { frames: ['a','b','c'], boxes: [[0,0,.2,.3]] }
const other = { frames: ['a','d'] }
const graph = network([
  { from: 'a', to: 'b', raw: 'Open' },
  { from: 'b', to: 'a', raw: 'Back' },
  { from: 'a', to: 'd', raw: 'Visible link' },
  { from: 'a', to: 'b', raw: 'Visible link' },
], [tour, other], new Set('abcd'))

test('shared checkpoint offers both branches and keeps the selected journey first', () => {
  const options = graph.options({ id: 'a', tour: other, pos: 0 })
  assert.deepEqual(options.map(s => s.to), ['d','b'])
  assert.equal(options[0].active, true)
  assert.equal(options[1].raw, 'Open')
  assert.deepEqual(options[1].box, tour.boxes[0])
  assert.equal(graph.count, 3)
})

test('routes skip checkpoint gaps and distinguish visible links through cycles', () => {
  assert.equal(graph.options({ id: 'b' })[0].key, undefined)
  assert.equal(graph.routes('c', true).has('a'), false)
  assert.equal(graph.routes('d').has('a'), false)
  const path = graph.routes('d', true).get('b')
  assert.equal(path.distance, 2)
  assert.equal(path.suggested, true)
  assert.equal(path.edge.to, 'a')
})

test('review follows checkpoints, crosses duplicates and includes disconnected variants', () => {
  const ids = ['a','b','c','d','e','e--alt','missing']
  const frames = new Map(ids.map(id => [id, { id, node: { id }, variants: id === 'e' ? [{ name: 'alt' }] : [] }]))
  const shots = Object.fromEntries(ids.slice(0,-1).map(id => [id, { hash: id === 'b' ? 'a' : id }]))
  const order = include => walkthrough(frames, graph, 'a', shots, include).map(f => f.id)
  assert.deepEqual(order(), ['a','c','d','e','e--alt'])
  assert.deepEqual(order(id => ['b','d'].includes(id)), ['b','d'])
})

test('a shortcut to a later checkpoint does not split a journey', () => {
  const ids = ['start','a','b','c']
  const frames = new Map(ids.map(id => [id, { id, variants: [] }]))
  const shots = Object.fromEntries(ids.map(id => [id, { hash: id }]))
  const net = network([{ from: 'start', to: 'c' }, { from: 'start', to: 'a', raw: 'Visible link' }], [tour], frames)
  assert.deepEqual(walkthrough(frames, net, 'start', shots).map(f => f.id), ids)
})

test('return to the actual fork and keep disconnected openings separate', () => {
  const ids = ['a','b','c','d','isolated']
  const frames = new Map(ids.map(id => [id, { id, variants: [] }]))
  const shots = Object.fromEntries(ids.map(id => [id, { hash: id }]))
  const order = walkthrough(frames, graph, 'a', shots)
  assert.equal(handoff(graph, order, 0), undefined)
  assert.equal(handoff(graph, order, 1), undefined)
  const jump = handoff(graph, order, 2)
  assert.equal(jump.end, true)
  assert.equal(jump.origin.id, 'a')
  assert.equal(jump.step.to, 'd')
  assert.equal(handoff(graph, order, 3).origin, undefined)
  assert.equal(handoff(graph, order, 4), undefined)
})

test('a filtered review never animates through an excluded opening', () => {
  const ids = ['root','left','right','leaf']
  const frames = new Map(ids.map(id => [id, { id, variants: [] }]))
  const shots = Object.fromEntries(ids.map(id => [id, { hash: id }]))
  const tours = [{ frames: ['root','left','leaf'] }, { frames: ['root','right'], boxes: [[.1,.2,.3,.4]] }]
  const net = network([], tours, frames)
  const order = walkthrough(frames, net, 'root', shots, id => id !== 'root')
  const back = handoff(net, order, 1)
  assert.equal(back.origin, undefined)
  assert.equal(order[2].stop.tour, tours[1])
})

test('merging a visible link retains its scrolled context on the observed action only', () => {
  const context = 'scrolled'
  const net = network([{ from: 'a', to: 'b', raw: 'Open' },
    { from: 'a', to: 'b', raw: 'Visible link', context }], [], new Set('ab'))
  const [step] = net.options({ id: 'a' })
  assert.equal(step.context, context)
  assert.equal(step.box, undefined)
})

test('a scrolled region stops before its first exit and remains the entrance for later branches', () => {
  const ids = ['home','upper','lower','first','second','unused','duplicate']
  const frames = new Map(ids.map(id => [id, { id, variants: [] }]))
  const shots = Object.fromEntries(ids.map(id => [id, { hash: id === 'duplicate' ? 'lower' : id }]))
  const edges = [
    { from: 'home', to: 'upper' },
    ...['lower','unused','duplicate'].map(to => ({ from: 'home', to, raw: 'Scroll' })),
    ...['first','second'].flatMap(to => [
      { from: 'home', to, context: 'lower' },
      { from: 'lower', to, box: [.1,.2,.3,.4] },
    ]),
  ]
  const net = network(edges, [], frames)
  const order = walkthrough(frames, net, 'home', shots)
  assert.deepEqual(order.map(f => f.id), ids.slice(0,-1))
  assert.equal(handoff(net, order, 1).origin.id, 'home')
  assert.equal(handoff(net, order, 2), undefined)
  assert.equal(handoff(net, order, 3).source, 2)
  assert.deepEqual(handoff(net, order, 3).step.box, [.1,.2,.3,.4])
})

test('an ambiguous checkpoint suppresses a marker from a different traversal', () => {
  const net = network([{ from: 'a', to: 'b', box: [.1,.2,.3,.4] }],
    [{ frames: ['a','b'], boxes: [null] }], new Set('ab'))
  assert.equal(net.options({ id: 'a' })[0].box, null)
})
