export function distance([x, y], [u, v]) {
  const r = Math.PI / 180
  const a =
    Math.sin(((y - v) * r) / 2) ** 2 +
    Math.cos(y * r) * Math.cos(v * r) * Math.sin(((x - u) * r) / 2) ** 2
  return 12742000 * Math.asin(Math.sqrt(a))
}

export function status(park, fetchedAt, now = Date.now()) {
  const fresh = (stamp) => {
    const age = now - Date.parse(stamp)
    return age >= 0 && age <= 600000
  }
  const { opening, report } = park
  const recent = report && fresh(report.at)
  if ((fresh(fetchedAt) && opening === 'CLOSED') || (recent && report.type === 'C'))
    return { label: 'Closed' }
  if (fresh(fetchedAt) && opening === 'OPEN' && recent) {
    const { type, count } = report
    if (['A', 'B'].includes(type) && count === 0) return { label: 'Full', vacant: 0 }
    if (type === 'A' && Number.isSafeInteger(count) && count > 0)
      return { label: count + ' reported available', vacant: count, available: true }
    if (type === 'B' && count === 1) return { label: 'Available · count unknown', available: true }
  }
  return { label: 'No current report' }
}

export function toPlace(f) {
  const name = f.properties.name?.trim() || f.properties.zh || 'Street parking'
  return { ...f.properties, name, id: f.id, xy: f.geometry.coordinates, kind: f.id.split(':')[0] }
}

// Keep each bay's coordinates for radius counts, directions and bookmarks.
// Group only bays on the same street close to a common representative.
export function groupPlaces(places) {
  const streets = new Map(),
    groups = []
  for (const p of places) {
    const siblings = streets.get(p.name) || []
    let group = p.kind === 'street' && p.name && siblings.find((g) => distance(p.xy, g.xy) <= 30)
    if (!group) {
      group = { ...p, members: [] }
      groups.push(group)
      if (p.kind === 'street') {
        siblings.push(group)
        streets.set(p.name, siblings)
      }
    }
    group.members.push(p)
  }
  return groups
}

export function nearby(groups, origin, radius) {
  const results = []
  for (const group of groups) {
    if (distance(origin, group.xy) > radius + 30) continue
    const members = group.members
      .filter((p) => distance(origin, p.xy) <= radius)
      .sort((a, b) => distance(origin, a.xy) - distance(origin, b.xy))
    if (members.length)
      results.push({
        ...members[0],
        groupId: group.id,
        members,
        dist: distance(origin, members[0].xy),
      })
  }
  return results.sort((a, b) => a.dist - b.dist)
}

export function directions([lon, lat]) {
  return (
    'https://www.google.com/maps/dir/?api=1&destination=' +
    encodeURIComponent(lat + ',' + lon) +
    '&travelmode=driving'
  )
}
