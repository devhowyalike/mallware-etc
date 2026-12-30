import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  type Arrival,
  collectActions,
  contextActions,
  type Facade,
  facesDirection,
} from '@/core/index.js'

type View = { player: Arrival; gallery: boolean; dz?: number }
type Action = { kind: 'dialog'; id: 'catalog' } | { kind: 'visit'; id: 'studio' }

const offers = contextActions<'book' | 'arch', View, number, Action, 'studio'>({
  book: {
    label: 'Browse catalog',
    action: { kind: 'dialog', id: 'catalog' },
    when: (view) => view.gallery,
    target: { kind: 'facade', axis: 'z', at: 0, span: [-1, 1], maxPitch: 0.5 },
  },
  arch: {
    label: (year) => 'Visit studio in ' + year,
    action: { kind: 'visit', id: 'studio' },
    blocks: 'studio',
    target: ({ player }) => player.z < 3,
    crossing: ({ player, dz = 0 }) => player.z <= 0 && dz < 0,
  },
})

test('offers resolve in order and physical triggers work when looking away', () => {
  const view = { player: { x: 0, y: 1, z: 2, yaw: 0, pitch: 0 }, gallery: true }
  assert.equal(offers.select(view), 'book')
  view.gallery = false
  assert.equal(offers.select(view), 'arch')
  view.gallery = true
  view.player.yaw = Math.PI
  assert.equal(offers.select(view), 'arch')
  view.player.z = 4
  assert.equal(offers.select(view), undefined)
  view.player.z = 0
  assert.equal(offers.crossing({ ...view, dz: 1 }), undefined)
  assert.equal(offers.crossing({ ...view, dz: -1 }), 'arch')
})

test('the same action drives dialog semantics, variants, suppression and activation', () => {
  assert.deepEqual(offers.prompt('book', 2001), { label: 'Browse catalog', dialog: 'catalog' })
  assert.equal(offers.prompt('arch', 2001)?.label, 'Visit studio in 2001')
  assert.equal(offers.prompt('arch', 2002)?.dialog, undefined)
  assert.equal(offers.prompt(undefined, 2001), undefined)
  assert.equal(offers.blocked('arch'), 'studio')
  assert.equal(offers.blocked('book'), undefined)
  assert.equal(offers.blocked(), undefined)
  const calls: Action[] = []
  for (const id of ['book', undefined, 'arch'] as const)
    offers.activate(id, (action) => calls.push(action))
  assert.deepEqual(calls, [
    { kind: 'dialog', id: 'catalog' },
    { kind: 'visit', id: 'studio' },
  ])
})

test('a facade is visible through an opening or from inside it on either axis', () => {
  for (const axis of ['x', 'z'] as const) {
    const target: Facade = {
      kind: 'facade',
      axis,
      at: 0,
      span: [-3, 3],
      maxPitch: 0.5,
      through: { at: 2, span: [-1, 1] },
    }
    const player = { x: 0, y: 1, z: 0, yaw: axis === 'x' ? Math.PI / 2 : 0, pitch: 0 }
    const side = axis === 'x' ? 'z' : 'x'
    assert.ok(facesDirection({ ...player, [axis]: 4 }, target))
    assert.ok(!facesDirection({ ...player, [axis]: 4, [side]: 2 }, target))
    assert.ok(facesDirection({ ...player, [axis]: 1, [side]: 2 }, target))
    assert.ok(!facesDirection({ ...player, [axis]: 1, [side]: 4 }, target))
  }
})

test('location actions retain their payloads and reject duplicate IDs', () => {
  const desk = {
    actions: {
      book: { label: 'Catalog', action: { kind: 'dialog', id: 'catalog' }, target: () => true },
    },
  } as const
  const studio = {
    actions: {
      arch: { label: 'Visit', action: { kind: 'visit', id: 'studio' }, target: () => true },
    },
  } as const
  const entries = collectActions({ desk, empty: {}, studio })
  const id: 'catalog' = entries.book.action.id
  assert.equal(id, 'catalog')
  assert.deepEqual(Object.keys(entries), ['book', 'arch'])
  assert.throws(() => collectActions({ desk, copy: desk }), /Duplicate action: book/)
})

test('an omitted location action has no prompt, activation or suppression', () => {
  const room: { actions?: { book: { label: string; action: Action; target: () => boolean } } } = {}
  const actions = contextActions(collectActions({ room }))
  assert.equal(actions.prompt('book', 2001), undefined)
  assert.equal(actions.blocked('book'), undefined)
  actions.activate('book', () => assert.fail('Missing action ran'))
})
