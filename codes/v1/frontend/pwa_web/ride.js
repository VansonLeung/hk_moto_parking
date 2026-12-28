import { distance, directions } from './model.js'
import { travelHeading, recommend, announcement } from './assist.js'

const $ = (id) => document.getElementById(id)

export function createRide({
  map,
  L,
  centre,
  circle,
  sources,
  format,
  label,
  escape,
  toast,
  onStop,
}) {
  let trip = null
  const layer = L.layerGroup()
  const speech = window.speechSynthesis
  const voice = $('voice')
  if (!speech || !window.SpeechSynthesisUtterance) voice.disabled = true

  function speak(text) {
    if (!text || !voice.value || !speech || document.hidden) return
    speech.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = voice.value
    const match = speech
      .getVoices()
      .find((v) => (voice.value === 'zh-HK' ? /^(zh-HK|yue)/i.test(v.lang) : /^en/i.test(v.lang)))
    if (match) utterance.voice = match
    utterance.onerror = (e) => {
      if (trip && !['interrupted', 'canceled'].includes(e.error))
        toast('Voice unavailable. Check your device speech settings.')
    }
    speech.speak(utterance)
  }
  voice.onchange = () => {
    speech?.cancel()
    if (!trip || !voice.value) return
    const { fetchedAt } = sources()
    speak(
      trip.picks.length
        ? announcement(trip.picks[0], voice.value, fetchedAt)
        : voice.value === 'zh-HK'
          ? '已開啟搵位提示'
          : 'Parking announcements enabled.',
    )
  }

  function clearTarget(message) {
    layer.clearLayers()
    $('tripActions').hidden = true
    $('navigate').removeAttribute('href')
    $('recommendation').textContent = message
    $('backups').replaceChildren()
    $('tripStats').textContent = ''
    if (trip) {
      trip.picks = []
      trip.target = null
    }
    speech?.cancel()
  }

  function refresh(forceVoice = false) {
    if (!trip?.fix || document.hidden) return
    const { groups, fetchedAt, ready } = sources()
    const { fix, skipped } = trip
    const { picks, range } = recommend(
      groups,
      fix,
      skipped,
      fetchedAt,
      trip.target,
      Date.now(),
      trip.preferred,
    )
    trip.picks = picks
    const first = picks[0]
    const here = [fix.xy[1], fix.xy[0]]
    centre.setLatLng(here)
    circle.setLatLng(here).setRadius(range)
    layer.clearLayers()
    if (!first) {
      map.setView(here, 15, { animate: false })
      clearTarget(
        !ready
          ? 'Loading parking locations…'
          : 'No more candidates within 2 km. Move closer or stop to browse the map.',
      )
      return
    }
    const bounds = L.latLngBounds([here])
    picks.forEach((p, index) => {
      const xy = [p.xy[1], p.xy[0]]
      bounds.extend(xy)
      L.marker(xy, {
        title: p.name,
        keyboard: false,
        interactive: false,
        zIndexOffset: index ? 1000 : 2000,
        icon: L.divIcon({
          className: index ? 'trip-pin' : 'trip-pin primary',
          html: index ? String(index + 1) : 'P',
          iconSize: index ? [28, 28] : [36, 36],
        }),
      }).addTo(layer)
    })
    map.fitBounds(bounds, { padding: [50, 46], maxZoom: 18, animate: false })
    const reportTime =
      first.report?.at && !Number.isNaN(Date.parse(first.report.at))
        ? ' · ' +
          new Date(first.report.at).toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'Asia/Hong_Kong',
          }) +
          ' HKT'
        : ''
    $('recommendation').innerHTML =
      `<small>${first.ahead ? 'Ahead' : 'Nearby'} · ${format(first.dist)}</small>
      <h2>${escape(first.name)}</h2>${first.zh ? '<div>' + escape(first.zh) + '</div>' : ''}
      <p>${escape(label(first))}${reportTime}</p>`
    $('tripActions').hidden = false
    $('navigate').href = directions(first.xy)
    $('backups').innerHTML = picks
      .slice(1)
      .map(
        (p, i) => `<button data-pick="${escape(p.groupId)}">
      <b>${i + 2}</b><span>${escape(p.name)}<small>${escape(label(p))}</small></span><strong>${format(p.dist)}</strong></button>`,
      )
      .join('')
    $('tripStats').textContent =
      'Within ' + format(range) + ' · ' + skipped.size + ' skipped this trip'
    const changed = trip.target !== first.groupId
    const approaching = first.dist <= 75 && !trip.approached
    const now = Date.now()
    if (forceVoice || ((changed || approaching) && now - trip.spokenAt > 15000)) {
      speak(announcement(first, voice.value, fetchedAt))
      trip.spokenAt = now
    }
    if (changed) trip.approached = false
    if (first.dist <= 75) trip.approached = true
    trip.target = first.groupId
  }

  function unwatch() {
    if (trip.watch !== null) navigator.geolocation.clearWatch(trip.watch)
    trip.watch = null
    clearTimeout(trip.timeout)
    trip.fix = null
    trip.anchor = null
  }

  function stop(message) {
    if (!trip) return
    const last = trip.fix?.xy
    unwatch()
    trip = null
    clearTarget('')
    layer.remove()
    document.body.classList.remove('riding')
    $('tripBar').hidden = $('assist').hidden = true
    onStop(last)
    if (message) toast(message)
  }

  function watch() {
    const session = trip
    $('gpsState').textContent = 'Finding GPS…'
    const received = ({ coords: c, timestamp }) => {
      if (trip !== session || document.hidden) return
      if (c.longitude < 113.75 || c.longitude > 114.55 || c.latitude < 22.1 || c.latitude > 22.6)
        return stop('Parking Assist covers Hong Kong only.')
      if (Date.now() - timestamp > 30000 || c.accuracy > 150) {
        $('gpsState').textContent = 'Waiting for accurate GPS…'
        return
      }
      const fix = {
        xy: [c.longitude, c.latitude],
        accuracy: c.accuracy,
        heading: c.heading,
        speed: c.speed,
        at: timestamp,
      }
      fix.heading = travelHeading(trip.anchor, fix)
      if (
        !trip.anchor ||
        fix.at - trip.anchor.at > 30000 ||
        distance(fix.xy, trip.anchor.xy) >= Math.max(12, fix.accuracy, trip.anchor.accuracy)
      )
        trip.anchor = fix
      trip.fix = fix
      $('gpsState').textContent = 'GPS ±' + Math.round(c.accuracy) + ' m'
      clearTimeout(trip.timeout)
      trip.timeout = setTimeout(() => {
        if (trip !== session || document.hidden) return
        unwatch()
        clearTarget('Waiting for a fresh location…')
        watch()
      }, 45000)
      refresh()
    }
    session.watch = navigator.geolocation.watchPosition(
      received,
      (err) => {
        if (session !== trip || document.hidden) return
        if (err.code === 1)
          return stop('Location permission denied. Tap the map to search manually.')
        $('gpsState').textContent = 'Waiting for GPS…'
        trip.fix = null
        clearTarget('GPS unavailable. Retrying automatically.')
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    )
  }

  function start(exclude) {
    trip = { watch: null, skipped: new Set(exclude ? [exclude] : []), picks: [], spokenAt: 0 }
    $('tripBar').hidden = $('assist').hidden = false
    document.body.classList.add('riding')
    clearTarget('Looking for nearby motorcycle parking…')
    map.invalidateSize()
    layer.addTo(map)
    watch()
  }
  $('stopTrip').onclick = () => stop()
  $('skip').onclick = () => {
    if (!trip?.picks.length) return
    trip.skipped.add(trip.picks[0].groupId)
    trip.target = null
    trip.preferred = null
    refresh(true)
  }
  $('backups').onclick = (e) => {
    const id = e.target.closest('[data-pick]')?.dataset.pick
    if (!id || !trip) return
    // Promote a chosen alternative without claiming any public vacancy change.
    trip.target = id
    trip.preferred = id
    refresh(true)
  }
  document.addEventListener('visibilitychange', () => {
    if (!trip) return
    if (document.hidden) {
      unwatch()
      clearTarget('Tracking paused while hidden.')
    } else watch()
  })
  window.addEventListener('pagehide', () => stop())
  return { start, stop, refresh, active: () => !!trip }
}
