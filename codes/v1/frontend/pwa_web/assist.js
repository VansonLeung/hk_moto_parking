import { distance, nearby, status } from './model.js'

export function gpsQuality({ coords, timestamp }, now = Date.now()) {
  if (!Number.isFinite(timestamp) || now - timestamp > 30000) return 'stale'
  if (!Number.isFinite(coords.accuracy) || coords.accuracy < 0 || coords.accuracy > 150)
    return 'coarse'
  return 'usable'
}

export function bearing([x, y], [u, v]) {
  const rad = Math.PI / 180
  const delta = (u - x) * rad
  const east = Math.sin(delta) * Math.cos(v * rad)
  const north =
    Math.cos(y * rad) * Math.sin(v * rad) - Math.sin(y * rad) * Math.cos(v * rad) * Math.cos(delta)
  return (Math.atan2(east, north) / rad + 360) % 360
}

// A stationary fix or a few metres of GPS drift cannot establish travel direction.
export function travelHeading(previous, fix) {
  if (Number.isFinite(fix.speed) && fix.speed < 1) return null
  if (Number.isFinite(fix.heading) && fix.heading >= 0 && fix.heading < 360) return fix.heading
  if (!previous || fix.at - previous.at > 30000) return null
  if (distance(previous.xy, fix.xy) < Math.max(12, previous.accuracy, fix.accuracy)) return null
  return bearing(previous.xy, fix.xy)
}

export function recommend(
  groups,
  fix,
  skipped,
  fetchedAt,
  currentId,
  now = Date.now(),
  preferredId,
) {
  const options = groups.filter((g) => {
    if (skipped.has(g.id)) return false
    if (g.kind === 'street') return true
    const report = status(g, fetchedAt, now)
    return report.label !== 'Closed' && report.vacant !== 0
  })
  // nearby() uses the nearest in-radius member as the destination. Preserve
  // the original group ID so moving to the next bay cannot undo a skip.
  const candidates = nearby(options, fix.xy, 2000)
  const choices = candidates
    .map((p) => {
      const direction = bearing(fix.xy, p.xy)
      const turn = Number.isFinite(fix.heading)
        ? Math.abs(((direction - fix.heading + 540) % 360) - 180)
        : null
      const ahead = turn !== null && turn <= 65 && p.dist > 20
      const live = p.kind === 'carpark' && status(p, fetchedAt, now).available
      const capacity = p.members.reduce((n, m) => n + (m.capacity ?? 0), 0)
      // Scores are in equivalent metres, not road distances or vacancy predictions.
      const score =
        (p.groupId === preferredId ? -3000 : 0) +
        p.dist +
        (turn !== null && turn > 110 && p.dist > 35 ? 200 : 0) -
        (ahead ? 90 : 0) -
        (live ? 125 : 0) -
        Math.min(capacity, 20) * 1.5 -
        (p.groupId === currentId ? 60 : 0)
      return { ...p, ahead, score, capacity }
    })
    .sort((a, b) => a.score - b.score)
  const picks = choices.slice(0, 4)
  const range =
    [200, 500, 1000, 2000].find((r) => picks.length && picks.every((p) => p.dist <= r)) ?? 2000
  return { picks, range }
}

export function announcement(p, lang, fetchedAt) {
  const zh = lang === 'zh-HK'
  const metres = Math.round(p.dist / 10) * 10
  const location = zh ? p.zh || (p.name === 'Street parking' ? '路邊電單車泊位' : p.name) : p.name
  const report = status(p, fetchedAt)
  const intro = zh ? (p.ahead ? '前方' : '附近') : p.ahead ? 'Ahead' : 'Nearby'
  if (zh) {
    const spaces =
      p.kind === 'street'
        ? '共' + p.capacity + '個泊位，空位情況未明'
        : report.available
          ? report.vacant
            ? '最新報告有' + report.vacant + '個空位'
            : '有空位，數目未明'
          : '空位情況未明'
    return intro + (metres ? '約' + metres + '米，' : '，') + location + '。' + spaces + '。'
  }
  const spaces =
    p.kind === 'street'
      ? p.capacity + ' spaces. Occupancy unknown.'
      : report.available
        ? report.vacant
          ? report.vacant + ' reported available.'
          : 'Availability reported. Count unknown.'
        : 'No current report.'
  return intro + (metres ? ', about ' + metres + ' metres. ' : '. ') + location + '. ' + spaces
}
