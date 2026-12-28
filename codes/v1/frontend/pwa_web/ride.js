import { distance, directions } from './model.js'
import { travelHeading, recommend, announcement, gpsQuality } from './assist.js'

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
    if (trip?.manual || !text || !voice.value || !speech || document.hidden) return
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
      `<small>${trip.manual ? 'From map pin' : first.ahead ? 'Ahead' : 'Nearby'} · ${format(first.dist)}</small>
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
    trip.request = null
    clearTimeout(trip.waitTimer)
    clearTimeout(trip.timeout)
    trip.fix = null
    trip.anchor = null
  }

  function stop(message) {
    if (!trip) return
    const last = trip.fix?.xy
    unwatch()
    trip = null
    $('gpsHelp').hidden = true
    voice.disabled = !speech || !window.SpeechSynthesisUtterance
    clearTarget('')
    layer.remove()
    document.body.classList.remove('riding')
    $('tripBar').hidden = $('assist').hidden = true
    onStop(last)
    if (message) toast(message)
  }

  function gpsHelp(state, hint) {
    clearTimeout(trip.waitTimer)
    clearTarget('')
    $('gpsState').textContent = state
    $('gpsHint').textContent = hint
    $('gpsHelp').hidden = false
  }

  function choosePoint(xy) {
    if (!trip || $('gpsHelp').hidden) return
    unwatch()
    trip.manual = true
    voice.disabled = true
    trip.fix = { xy, heading: null }
    gpsHelp(
      'Map pin · GPS off',
      'Tap another point to move the pin. Retry GPS to resume live tracking.',
    )
    refresh()
  }

  function watch() {
    const session = trip
    const request = Symbol()
    session.request = request
    session.manual = false
    voice.disabled = !speech || !window.SpeechSynthesisUtterance
    const active = () => trip === session && trip.request === request && !document.hidden
    $('gpsHelp').hidden = true
    $('gpsState').textContent = 'Finding GPS…'
    clearTarget('Allow location access to find nearby motorcycle parking.')
    const fallback = () => {
      if (!active()) return
      trip.fix = null
      clearTimeout(trip.timeout)
      gpsHelp(
        'GPS unavailable',
        'Tap your location on the map to find parking, or retry GPS with precise location enabled.',
      )
    }
    session.waitTimer = setTimeout(fallback, 10000)
    const received = ({ coords: c, timestamp }) => {
      if (!active()) return
      const quality = gpsQuality({ coords: c, timestamp })
      if (quality === 'stale') {
        if (!trip.fix)
          gpsHelp(
            'Old GPS reading',
            'Waiting for a fresh location. Tap the map to search from a pin, or retry GPS.',
          )
        return
      }
      if (c.longitude < 113.75 || c.longitude > 114.55 || c.latitude < 22.1 || c.latitude > 22.6)
        return stop('Parking Assist covers Hong Kong only.')
      if (quality === 'coarse') {
        if (trip.fix) return
        const estimated = Number.isFinite(c.accuracy) ? 'GPS ±' + format(c.accuracy) : 'Weak GPS'
        gpsHelp(
          estimated,
          'Location is too imprecise for live guidance. Tap your location on the map to see parking now, or enable precise location and retry GPS.',
        )
        if (!trip.previewed) {
          trip.previewed = true
          const here = [c.latitude, c.longitude]
          centre.setLatLng(here)
          circle
            .setLatLng(here)
            .setRadius(Number.isFinite(c.accuracy) && c.accuracy > 0 ? c.accuracy : 1000)
          map.fitBounds(circle.getBounds(), { maxZoom: 16, animate: false })
        }
        return
      }
      clearTimeout(trip.waitTimer)
      $('gpsHelp').hidden = true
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
        if (!active()) return
        unwatch()
        watch()
      }, 45000)
      refresh()
    }
    session.watch = navigator.geolocation.watchPosition(
      received,
      (err) => {
        if (!active()) return
        if (err.code === 1)
          return stop('Location permission denied. Tap the map to search manually.')
        fallback()
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    )
  }

  function start(exclude) {
    trip = { watch: null, skipped: new Set(exclude ? [exclude] : []), picks: [], spokenAt: 0 }
    $('tripBar').hidden = $('assist').hidden = false
    document.body.classList.add('riding')
    map.invalidateSize()
    layer.addTo(map)
    watch()
  }
  $('retryGps').onclick = () => {
    if (!trip) return
    unwatch()
    trip.previewed = false
    watch()
  }
  $('manualSearch').onclick = () => {
    stop()
    $('query').focus()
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
    if (!trip || trip.manual) return
    if (document.hidden) {
      unwatch()
      clearTarget('Tracking paused while hidden.')
    } else watch()
  })
  window.addEventListener('pagehide', () => stop())
  return { start, stop, refresh, choosePoint, active: () => !!trip }
}
