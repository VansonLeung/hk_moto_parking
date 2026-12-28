import test from 'node:test'
import assert from 'node:assert/strict'
import { nearby, groupPlaces, status, directions } from '../frontend/pwa_web/model.js'

const at = '2026-12-28T11:00:00+08:00'
const now = Date.parse(at)
const min = 60000
const park = (type, count, opening = 'OPEN') => ({ report: { type, count, at }, opening })

test('capacity is distinct from a report, a boolean, zero and unknown', () => {
  assert.equal(status({ capacity: 3 }, at, now).vacant, undefined)
  assert.equal(status(park('A', 3), at, now).vacant, 3)
  assert.equal(status(park('B', 1), at, now).available, true)
  assert.equal(status(park('B', 1), at, now).vacant, undefined)
  for (const type of ['A', 'B']) {
    assert.equal(status(park(type, 0), at, now).vacant, 0)
    assert.equal(status(park(type, -1), at, now).vacant, undefined)
  }
})

test('closed, invalid, stale or future reports are never positives', () => {
  assert.equal(status(park('A', 1), at, now + 10 * min).available, true)
  for (const s of [
    status(park('A', 1, 'CLOSED'), at, now),
    status(park('C', 0), at, now),
    status(park('B', 2), at, now),
    status(park('A', 1), at, now - 1),
    status(park('A', 1), at, now + 10 * min + 1),
    status(park('A', 1), 'invalid', now),
    status(park('A', 1), new Date(now - 11 * min).toISOString(), now),
  ])
    assert.ok(!s.available)
})

test('radius includes individual bays across a group boundary', () => {
  const origin = [114.18, 22.27]
  const places = [22.271, 22.2708, 22.2709, 22.26995].map((y) => ({
    kind: 'street',
    name: 'A',
    xy: [114.18, y],
  }))
  const groups = groupPlaces(places)
  assert.equal(groups.length, 2)
  const within = nearby(groups, origin, 100)
  assert.equal(within[0].xy[1], 22.26995)
  assert.deepEqual(within[1].members, [places[1]])
  assert.equal(nearby(groups, origin, 200).flatMap((g) => g.members).length, 4)
})

test('directions use latitude first and driving mode', () => {
  const url = new URL(directions([114.18, 22.27]))
  assert.equal(url.searchParams.get('destination'), '22.27,114.18')
  assert.equal(url.searchParams.get('travelmode'), 'driving')
})
