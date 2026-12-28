async function json(url, options = {}) {
  const result = await fetch(url, { ...options, signal: AbortSignal.timeout(20000) })
  if (!result.ok) throw Error('Parking feed unavailable')
  return result.json()
}

// GitHub Pages has no server process. Mirror the local importer's short-stay
// selection and keep the operator's timestamp separate from download time.
export function liveParks(info, vacancies, now = new Date()) {
  const reports = new Map(vacancies.map((v) => [String(v.park_Id), v.motorCycle || []]))
  const features = []
  for (const p of info) {
    const entries = reports.get(String(p.park_Id)) || []
    const count = p.motorCycle?.space
    const capacity = Number.isInteger(count) && count > 0 ? count : null
    if (!capacity && !entries.length) continue
    const x = Number(p.longitude),
      y = Number(p.latitude)
    if (!(x >= 113.75 && x <= 114.55 && y >= 22.1 && y <= 22.6)) continue
    const hourly = entries.filter((r) => r.category === 'HOURLY')
    const r =
      hourly.length === 1
        ? hourly[0]
        : entries.length === 1 && !entries[0].category
          ? entries[0]
          : null
    const report =
      r && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.lastupdate)
        ? { type: r.vacancy_type, count: r.vacancy, at: r.lastupdate.replace(' ', 'T') + '+08:00' }
        : null
    features.push({
      type: 'Feature',
      id: 'carpark:' + p.park_Id,
      geometry: { type: 'Point', coordinates: [x, y] },
      properties: {
        name: p.name,
        address: p.displayAddress,
        opening: p.opening_status,
        capacity,
        report,
      },
    })
  }
  if (!features.length || !features.some((f) => f.properties.report))
    throw Error('Empty car park response')
  return { type: 'FeatureCollection', features, fetchedAt: now.toISOString() }
}

export async function readFeed(street) {
  if (street) return json('./v1/parking.geojson')
  if (import.meta.env.MODE !== 'pages') return json('./v1/availability.json')
  try {
    const [info, vacancy] = await Promise.all(
      ['info', 'vacancy'].map((kind) =>
        json(
          'https://api.data.gov.hk/v1/carpark-info-vacancy?data=' +
            kind +
            '&vehicleTypes=motorCycle&lang=en_US',
          { cache: 'no-store', credentials: 'omit' },
        ),
      ),
    )
    return liveParks(info.results, vacancy.results)
  } catch (error) {
    console.warn('Live car park feed unavailable', error)
    return json('./v1/availability.json')
  }
}
