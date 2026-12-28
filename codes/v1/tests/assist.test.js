import test from 'node:test'
import assert from 'node:assert/strict'
import { announcement, recommend, travelHeading, gpsQuality } from '../frontend/pwa_web/assist.js'
import { groupPlaces } from '../frontend/pwa_web/model.js'
import { liveParks } from '../frontend/pwa_web/feeds.js'

const here = { xy: [114.1186, 22.3728], heading: 90, accuracy: 5, at: 1000 }
const bay = (name, x, id = name) => ({
  id: 'street:' + id,
  name,
  kind: 'street',
  xy: [x, here.xy[1]],
  capacity: 1,
})
const groups = groupPlaces([
  bay('west', 114.118),
  bay('east', 114.1196),
  bay('east', 114.1195, 'east2'),
  bay('far', 114.122),
  bay('last', 114.123),
  bay('beyond', 114.145),
])

test('prefer ahead, expand for three backups, skip the whole group despite nearest bay changing', () => {
  const skipped = new Set()
  const { picks, range } = recommend(groups, here, skipped)
  assert.equal(range, 500)
  assert.equal(picks.length, 4)
  assert.equal(picks[0].id, 'street:east2')
  assert.equal(picks[0].ahead, true)
  skipped.add(picks[0].groupId)
  const next = recommend(groups, { ...here, xy: [114.1197, 22.3728] }, skipped)
  assert.ok(!next.picks.some((p) => p.name === 'east'))
  assert.equal(recommend(groups, here, new Set()).picks[0].name, 'east')
})

test('ignore GPS drift and stale fixes, use trusted course or movement', () => {
  assert.equal(travelHeading(null, here), 90)
  assert.equal(travelHeading(null, { ...here, speed: 0 }), null)
  assert.equal(travelHeading(here, { ...here, heading: null }), null)
  const moved = { ...here, xy: [114.119, 22.3728], heading: null, at: 4000 }
  assert.equal(Math.round(travelHeading(here, moved)), 90)
  assert.equal(travelHeading(here, { ...moved, at: 40000 }), null)
})

test('exclude full and closed parks, never announce street capacity as vacancies', () => {
  const at = new Date().toISOString()
  const parks = ['full', 'closed', 'open'].map((name, i) => ({
    id: 'carpark:' + i,
    name,
    kind: 'carpark',
    xy: here.xy,
    opening: i === 1 ? 'CLOSED' : 'OPEN',
    report: { type: 'A', count: i, at },
  }))
  const { picks } = recommend([...groups, ...groupPlaces(parks)], here, new Set(), at)
  assert.equal(picks[0].name, 'open')
  assert.equal(picks.filter((p) => p.kind === 'carpark').length, 1)
  assert.match(announcement(picks[0], 'en-HK', at), /2 reported available/)
  assert.match(announcement(picks[1], 'zh-HK', at), /空位情況未明/)
})

test('Pages import uses hourly motorcycle reports and Hong Kong time', () => {
  const info = [1, 2, 3].map((park_Id) => ({
    park_Id,
    longitude: 114,
    latitude: 22.4,
    name: 'Example',
  }))
  const hourly = {
    category: 'HOURLY',
    vacancy_type: 'B',
    vacancy: 1,
    lastupdate: '2026-12-28 11:00:00',
  }
  const { features } = liveParks(info, [
    { park_Id: '1', privateCar: [hourly] },
    { park_Id: '2', motorCycle: [hourly, { ...hourly, category: 'DAILY' }] },
    { park_Id: '3', motorCycle: [hourly, hourly] },
  ])
  assert.equal(features.length, 2)
  assert.equal(features[0].properties.report.at, '2026-12-28T11:00:00+08:00')
  assert.equal(features[1].properties.report, null)
})

test('GPS distinguishes approximate and stale locations from usable fixes', () => {
  const quality = (accuracy, age = 0) =>
    gpsQuality({ coords: { accuracy }, timestamp: 60000 - age }, 60000)
  assert.equal(quality(150, 30000), 'usable')
  assert.equal(quality(151), 'coarse')
  assert.equal(quality(undefined), 'coarse')
  assert.equal(quality(5, 30001), 'stale')
  assert.equal(quality(1000, 90000), 'stale')
})
