import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster'
import 'leaflet.markercluster/dist/MarkerCluster.css'
import '@fontsource-variable/manrope'
import {
  createElement,
  Motorbike,
  Search,
  Bookmark,
  LocateFixed,
  Plus,
  Minus,
  Info,
  X,
  Navigation,
  Copy,
  MapPin,
  Building2,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
} from 'lucide'
import { directions, distance, groupPlaces, nearby, status, toPlace } from './model'
import { readFeed } from './feeds.js'
import { createRide } from './ride.js'
import './style.css'

const $ = (id) => document.getElementById(id)
const icons = {
  Navigation,
  ChevronRight,
  Motorbike,
  Search,
  Bookmark,
  LocateFixed,
  Plus,
  Minus,
  Info,
  X,
}
document
  .querySelectorAll('[data-icon]')
  .forEach((node) => node.append(createElement(icons[node.dataset.icon])))
const icon = (symbol) => createElement(symbol).outerHTML
const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const fmt = (m) => (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km')
const time = (stamp) =>
  stamp
    ? new Date(stamp).toLocaleString('en-HK', {
        timeZone: 'Asia/Hong_Kong',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }) + ' HKT'
    : 'Unavailable'
const latLng = ([x, y]) => [y, x]
let origin = [114.1728, 22.2775],
  filter = 'all',
  savedOnly = false
let saved = {},
  groups = [],
  shown = [],
  rows = [],
  byId = new Map()
let streetFeed, parkFeed, detail, notice
try {
  saved = JSON.parse(localStorage.getItem('motopark.saved')) || {}
} catch {}
function toast(text) {
  clearTimeout(notice)
  $('message').textContent = text
  $('message').hidden = false
  notice = setTimeout(() => ($('message').hidden = true), 4500)
}

const bayZoom = 19
const map = L.map('map', {
  zoomControl: false,
  minZoom: 10,
  maxZoom: 23,
  maxBounds: [
    [21.98, 113.65],
    [22.72, 114.65],
  ],
  maxBoundsViscosity: 1,
}).setView(latLng(origin), 16)
map.attributionControl.setPrefix(false)
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxNativeZoom: 19,
  maxZoom: map.getMaxZoom(),
  attribution:
    '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · <a href="https://data.gov.hk">DATA.GOV.HK</a>',
}).addTo(map)
for (const node of document.querySelectorAll('.controls, .legend, #here, #dotControls'))
  L.DomEvent.disableClickPropagation(node)
L.DomEvent.disableScrollPropagation($('dotControls'))
L.DomEvent.on($('dotControls'), 'keydown', L.DomEvent.stopPropagation)
const circle = L.circle(latLng(origin), {
  color: '#3679ef',
  weight: 1.5,
  opacity: 0.6,
  fillOpacity: 0.045,
  dashArray: '5 6',
  interactive: false,
}).addTo(map)
const centre = L.marker(latLng(origin), {
  interactive: false,
  keyboard: false,
  zIndexOffset: 900,
  icon: L.divIcon({ className: 'centre', iconSize: [20, 20] }),
}).addTo(map)
const pins = L.markerClusterGroup({
  maxClusterRadius: (z) => (z < 15 ? 58 : 40),
  showCoverageOnHover: false,
  animate: false,
  iconCreateFunction: (cluster) =>
    L.divIcon({ className: 'cluster', iconSize: [40, 40], html: String(cluster.getChildCount()) }),
}).addTo(map)
const focus = L.layerGroup().addTo(map)
const bays = L.layerGroup().addTo(map)
let showingBays = false
const dotKey = 'motopark.dotSize'
const slider = $('dotSize')
let fixedSize = null
try {
  const stored = Number(localStorage.getItem(dotKey))
  if (stored >= +slider.min && stored <= +slider.max && stored % +slider.step === 0)
    fixedSize = stored
} catch {}

function updateDotSize() {
  const size = fixedSize ?? [4, 6, 12, 20, 28][map.getZoom() - bayZoom]
  $('map').style.setProperty('--dot-size', size + 'px')
  slider.value = size
  slider.setAttribute('aria-valuetext', size + ' pixels')
  $('dotValue').value = size + ' px'
  $('dotAuto').setAttribute('aria-pressed', String(fixedSize === null))
}
function setDotSize(size) {
  fixedSize = size
  updateDotSize()
  try {
    if (size === null) localStorage.removeItem(dotKey)
    else localStorage.setItem(dotKey, String(size))
  } catch {
    toast('Storage unavailable. Dot size will last for this session only.')
  }
}
slider.oninput = () => setDotSize(slider.valueAsNumber)
$('dotAuto').onclick = () => setDotSize(null)

const radius = () => +$('radius').value
const zoom = () => (radius() <= 200 ? 17 : radius() <= 500 ? 16 : radius() <= 1000 ? 15 : 14)
function setOrigin(xy) {
  closePlace()
  origin = xy
  circle.setLatLng(latLng(xy)).setRadius(radius())
  centre.setLatLng(latLng(xy))
  map.setView(latLng(xy), zoom(), { animate: false })
  $('here').hidden = true
  $('query').value = ''
  $('matches').hidden = true
  $('list').scrollTop = 0
  if (savedOnly) switchSaved()
  else renderList()
}
map.on('moveend', () => {
  const c = map.getCenter()
  $('here').hidden = distance(origin, [c.lng, c.lat]) < 50
  if (ride.active()) return
  const atBayZoom = map.getZoom() >= bayZoom
  if (showingBays !== atBayZoom) renderPins()
  else if (showingBays) renderBays()
})
map.on('click', (e) => {
  const xy = [e.latlng.lng, e.latlng.lat]
  if (ride.active()) ride.choosePoint(xy)
  else setOrigin(xy)
})
$('here').onclick = () => setOrigin([map.getCenter().lng, map.getCenter().lat])
$('radius').onchange = () => setOrigin(origin)
$('plus').onclick = () => map.zoomIn()
$('minus').onclick = () => map.zoomOut()
$('locate').onclick = () => {
  const fallback = () => toast('Location unavailable. Tap the map to choose a search point.')
  if (!navigator.geolocation) return fallback()
  navigator.geolocation.getCurrentPosition(
    ({ coords: c }) => {
      if (ride.active()) return
      if (c.latitude < 22.1 || c.latitude > 22.6 || c.longitude < 113.75 || c.longitude > 114.55)
        return toast('Parking coverage is limited to Hong Kong. Tap the map to search.')
      setOrigin([c.longitude, c.latitude])
    },
    fallback,
    { timeout: 10000, maximumAge: 0 },
  )
}

function state(p) {
  return status(p, parkFeed?.fetchedAt)
}
function capacity(members) {
  return members.reduce((n, p) => n + (p.capacity ?? 0), 0)
}
function label(p) {
  if (p.kind === 'carpark') return state(p).label
  const n = capacity(p.members)
  return (n ? n + (n === 1 ? ' space' : ' spaces') : 'Capacity unknown') + ' · Occupancy unknown'
}
function render() {
  if (ride.active()) return ride.refresh()
  shown = savedOnly
    ? groupPlaces([...byId.values()].filter((p) => saved[p.id]))
    : groups.filter(
        (p) =>
          filter === 'all' ||
          p.kind === filter ||
          (filter === 'available' && p.kind === 'carpark' && state(p).available),
      )
  renderPins()
  renderList()
}

function renderPins() {
  showingBays = map.getZoom() >= bayZoom
  pins.clearLayers()
  const locations = showingBays ? shown.filter((p) => p.kind === 'carpark') : shown
  pins.addLayers(
    locations.map((p) => {
      const available = p.kind === 'carpark' && state(p).available
      const marker = L.marker(latLng(p.xy), {
        title: p.name,
        icon: L.divIcon({
          className: 'pin ' + (available ? 'green' : p.kind),
          iconSize: [34, 34],
          html: 'P',
        }),
      })
      return marker.on('click', () => openPlace(p))
    }),
  )
  renderBays()
}

// Use the original point for each bay. Clustering or spreading these points
// would move adjacent spaces away from their actual coordinates.
function renderBays() {
  bays.clearLayers()
  $('dotControls').hidden = !showingBays || !shown.some((p) => p.kind === 'street')
  if (!showingBays) return
  updateDotSize()
  const bounds = map.getBounds().pad(0.15)
  const selected = detail?.group.members[detail.index].id
  for (const group of shown) {
    if (group.kind !== 'street') continue
    group.members.forEach((p, index) => {
      const xy = latLng(p.xy)
      if (!bounds.contains(xy)) return
      const active = p.id === selected
      const title = 'Bay ' + p.id.split(':')[1]
      L.marker(xy, {
        title,
        zIndexOffset: active ? 3000 : 2000,
        icon: L.divIcon({
          className: 'bay-point' + (active ? ' selected' : ''),
          iconSize: null, // CSS resizes every point without rebuilding the marker layer.
          html: active ? '<span>' + esc(title) + '</span>' : '',
        }),
      })
        .on('click', () => {
          // Retain the nearby list's distance order when switching within that group.
          const current = detail?.group
          const i = current?.members.findIndex((m) => m.id === p.id)
          if (i >= 0) openPlace(current, i, true)
          else openPlace(group, index, true)
        })
        .addTo(bays)
    })
  }
}

function renderList() {
  $('savedCount').textContent = Object.keys(saved).length
  $('heading').textContent = savedOnly ? 'Favourites' : 'Nearby parking'
  $('radius').hidden = savedOnly
  rows = nearby(shown, origin, savedOnly ? Infinity : radius())
  const street = rows.filter((p) => p.kind === 'street').flatMap((p) => p.members)
  const parks = rows.filter((p) => p.kind === 'carpark')
  const count = parks.reduce((n, p) => n + (state(p).vacant || 0), 0)
  const stats = []
  if (streetFeed && (savedOnly || ['all', 'street'].includes(filter)))
    stats.push(
      capacity(street) +
        ' street spaces' +
        (street.some((p) => p.capacity == null) ? ' + unknown' : ''),
    )
  if (parkFeed && (savedOnly || filter !== 'street'))
    stats.push(parks.length + (parks.length === 1 ? ' car park' : ' car parks'))
  if (count) stats.push(count + ' reported vacant')
  if (parks.some((p) => state(p).available && !state(p).vacant))
    stats.push('Additional availability uncounted')
  if (!streetFeed) stats.push('Street data pending')
  if (!parkFeed) stats.push('Car park data pending')
  $('totals').textContent = stats.join(' · ')
  const missing =
    savedOnly && streetFeed && parkFeed ? Object.entries(saved).filter(([id]) => !byId.has(id)) : []
  $('list').innerHTML =
    rows
      .map((p, i) => {
        const favourite = p.members.find((m) => saved[m.id])
        const park = p.kind === 'carpark'
        return `<article>
      <button class="result" data-index="${i}">
        <span class="symbol ${p.kind}">${icon(park ? Building2 : MapPin)}</span>
        <span class="body"><strong>${esc(p.name)}</strong>
        <span class="meta">${fmt(p.dist)} · ${park ? 'Car park' : esc(p.zh || 'Street')}</span>
        <span class="status ${park && state(p).available ? 'positive' : ''}">${esc(label(p))}</span></span>
      </button>
      <button class="square save" aria-pressed="${!!favourite}" data-save="${esc(favourite?.id || p.id)}" aria-label="Toggle favourite for ${esc(p.name)}">${icon(Bookmark)}</button>
    </article>`
      })
      .join('') +
    missing
      .map(
        ([id, name]) =>
          `<article>${esc(name)} · Unavailable <button class="remove" data-save="${esc(id)}">Remove</button></article>`,
      )
      .join('')
  if (!rows.length && !missing.length)
    $('list').innerHTML =
      '<p class="empty">' +
      (savedOnly
        ? 'Use a bookmark to save a parking location here.'
        : !streetFeed && !parkFeed
          ? 'Waiting for the first data import. Retrying automatically.'
          : filter === 'available'
            ? 'No open car parks reporting motorcycle vacancies here in the past 10 minutes. Zoom out to search elsewhere.'
            : 'No matches here. Try a larger radius or another area.') +
      '</p>'
}
function toggleSaved(id) {
  if (saved[id]) delete saved[id]
  else saved[id] = byId.get(id).name
  try {
    localStorage.setItem('motopark.saved', JSON.stringify(saved))
  } catch {
    toast('Storage unavailable. Changes will last for this session only.')
  }
  if (savedOnly) render()
  else renderList()
}
$('list').onclick = (e) => {
  const button = e.target.closest('button')
  if (!button) return
  if (button.dataset.save) toggleSaved(button.dataset.save)
  else openPlace(rows[button.dataset.index])
}
function switchSaved() {
  closePlace()
  savedOnly = !savedOnly
  $('saved').setAttribute('aria-pressed', String(savedOnly))
  document.querySelector('.filters').hidden = savedOnly
  render()
  if (savedOnly && rows.length)
    map.fitBounds(
      rows.map((p) => latLng(p.xy)),
      { padding: [55, 55], maxZoom: 17 },
    )
  else map.setView(latLng(origin), zoom())
}
$('saved').onclick = switchSaved
for (const btn of document.querySelectorAll('[data-filter]'))
  btn.onclick = () => {
    closePlace()
    $('list').scrollTop = 0
    filter = btn.dataset.filter
    for (const b of document.querySelectorAll('[data-filter]'))
      b.setAttribute('aria-pressed', String(b === btn))
    render()
  }
let matches = []
$('query').oninput = () => {
  const q = $('query').value.trim().toLowerCase()
  $('matches').hidden = !q
  matches = groups
    .filter((p) =>
      (p.name + ' ' + (p.zh || '') + ' ' + (p.address || '')).toLowerCase().includes(q),
    )
    .sort((a, b) => distance(a.xy, origin) - distance(b.xy, origin))
    .slice(0, 8)
  $('matches').innerHTML =
    matches
      .map(
        (p, i) =>
          `<button data-match="${i}">${esc(p.name)} ${esc(p.zh)} · ${fmt(distance(origin, p.xy))}</button>`,
      )
      .join('') || '<p>No matching locations</p>'
}
function choose(p) {
  if (!p) return
  document.querySelector('[data-filter="all"]').click()
  setOrigin(p.xy)
  $('query').blur()
}
$('matches').onclick = (e) => choose(matches[e.target.dataset.match])
$('query').onkeydown = (e) => {
  if (e.key === 'Enter' && !$('matches').hidden) choose(matches[0])
  if (e.key === 'Escape') $('matches').hidden = true
}
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.search')) $('matches').hidden = true
})

function openPlace(group, index = 0, keepView = false) {
  detail = { group, index }
  const p = group.members[index]
  focus.clearLayers()
  if (p.kind === 'street') {
    if (!keepView) {
      const bounds = L.latLngBounds(group.members.map((m) => latLng(m.xy)))
      map.fitBounds(bounds, { padding: [62, 70], maxZoom: 21, animate: false })
    }
    if (map.getZoom() < bayZoom) map.setView(latLng(p.xy), bayZoom, { animate: false })
    map.panInside(latLng(p.xy), { padding: [54, 62], animate: false })
    renderBays()
  } else {
    map.setView(latLng(p.xy), Math.max(17, map.getZoom()), { animate: false })
    L.circleMarker(latLng(p.xy), {
      radius: 25,
      color: '#f96028',
      fillOpacity: 0.15,
      weight: 3,
      interactive: false,
    }).addTo(focus)
  }
  const options = group.members
    .map(
      (m, i) =>
        `<option value="${i}">${esc(m.id.split(':')[1])} · ${fmt(distance(m.xy, origin))}</option>`,
    )
    .join('')
  const title = p.name === 'Street parking' ? 'Bay ' + p.id.split(':')[1] : p.name
  const chooser =
    group.members.length > 1
      ? `<div class="bay-picker">
    <button id="previous" class="square" aria-label="Previous bay">${icon(ChevronLeft)}</button>
    <select id="bay" aria-label="Choose a bay">${options}</select>
    <button id="next" class="square" aria-label="Next bay">${icon(ChevronRight)}</button>
  </div>`
      : ''
  $('content').innerHTML = `<small>${p.kind === 'street' ? 'Street parking' : 'Car park'}</small>
    <h2>${esc(title)}</h2><p>${p.zh || p.address ? esc(p.zh || p.address) + ' · ' : ''}${fmt(distance(p.xy, origin))} from search point</p>
    <strong id="availability"></strong>
    ${chooser}
    <p>${p.kind === 'street' ? esc([p.meter === 'M' ? 'Metered' : '', ...p.rules].filter(Boolean).join(' · ')) + ' Check posted signs and temporary restrictions.' : p.capacity ? p.capacity + ' motorcycle spaces in total.' : 'Capacity unknown.'}</p>
    <p id="reported"></p>
    <div class="actions"><a target="_blank" rel="noopener noreferrer" href="${directions(p.xy)}">${icon(Navigation)} Google Maps ${icon(ArrowUpRight)}</a>
    <button class="square save" id="bookmark" aria-label="Toggle favourite" aria-pressed="${!!saved[p.id]}">${icon(Bookmark)}</button></div>
    <button id="fullHere">Full here · find another</button>
    <button id="copy">${icon(Copy)} ${latLng(p.xy).join(', ')}</button>`
  if ($('bay')) {
    $('bay').value = index
    const chooseBay = (i, control) => {
      const count = group.members.length
      openPlace(group, (i + count) % count, true)
      $(control).focus({ preventScroll: true })
    }
    $('bay').onchange = (e) => chooseBay(+e.target.value, 'bay')
    $('previous').onclick = () => chooseBay(index - 1, 'previous')
    $('next').onclick = () => chooseBay(index + 1, 'next')
  }
  $('bookmark').onclick = () => {
    toggleSaved(p.id)
    $('bookmark').setAttribute('aria-pressed', String(!!saved[p.id]))
  }
  $('fullHere').onclick = () => startRide(group.groupId ?? group.id)
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(latLng(p.xy).join(', '))
      $('copy').textContent = 'Coordinates copied'
    } catch {
      window.prompt('Copy coordinates', latLng(p.xy).join(', '))
    }
  }
  updateDetail()
  if (!$('dialog').open) $('dialog').show()
}
function updateDetail() {
  if (!detail) return
  const { group, index } = detail
  const p = byId.get(group.members[index].id)
  $('availability').textContent = !p
    ? 'Unavailable'
    : p.kind === 'street'
      ? label(group)
      : state(p).label
  $('reported').textContent = p?.report ? 'Last report · ' + time(p.report.at) : ''
}
function closePlace() {
  if (!detail) return
  detail = null
  $('dialog').close()
  focus.clearLayers()
  renderBays()
}
$('close').onclick = () => (detail ? closePlace() : $('dialog').close())
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && detail) closePlace()
})
$('about').onclick = () => {
  closePlace()
  $('content').innerHTML = `<small>MotoPark HK</small><h2>Using the map</h2>
  <p>Tap the map to search around a point, or use the location button. Distances are straight lines. Select a street or zoom in to see individual bays. Tap an orange dot to select its published location. Use Dot size to adjust the markers or Auto to size them by zoom level.</p>
  <p>Find parking now follows GPS while the app is visible. It favours options in your direction of travel. Full · Next skips the entire group for this session. You can enable voice announcements and stop tracking at any time. Use controls only when safely stopped.</p>
  <p>Street counts show capacity. Available shows open car parks with positive motorcycle reports from the past 10 minutes. Check signs on arrival.</p>
  <p>Street data · ${time(streetFeed?.modified)}<br>Car parks checked · ${time(parkFeed?.fetchedAt)}</p>
  <p>Parking data © HKSAR Government and contributors including the Transport Department, Digital Policy Office and EKEO via <a href="https://data.gov.hk/en/terms-and-conditions">DATA.GOV.HK</a>. Map © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.</p>`
  $('dialog').showModal()
}

async function load(street) {
  try {
    const feed = await readFeed(street)
    if (street) streetFeed = feed
    else parkFeed = feed
    const places = [streetFeed, parkFeed].flatMap((f) => f?.features.map(toPlace) || [])
    byId = new Map(places.map((p) => [p.id, p]))
    groups = groupPlaces(places)
    if ($('query').value.trim() && !$('matches').hidden) $('query').oninput()
    render()
    updateDetail()
    setTimeout(() => load(street), street ? 3600000 : 120000)
  } catch (error) {
    console.warn(error)
    setTimeout(() => load(street), 5000)
  }
}
const ride = createRide({
  map,
  L,
  centre,
  circle,
  format: fmt,
  label,
  escape: esc,
  toast,
  sources: () => ({ groups, fetchedAt: parkFeed?.fetchedAt, ready: !!streetFeed && !!parkFeed }),
  onStop(last) {
    map.invalidateSize()
    pins.addTo(map)
    render()
    setOrigin(last || origin)
  },
})
function startRide(excluded) {
  if (!navigator.geolocation) return toast('GPS unavailable. Tap the map to search manually.')
  closePlace()
  // A nearby row may be clipped to the radius, or the selection may be a single saved bay.
  const group = excluded && groups.find((g) => g.members.some((m) => m.id === excluded))
  if (savedOnly) switchSaved()
  pins.remove()
  bays.clearLayers()
  ride.start(group?.id)
}
$('startTrip').onclick = () => startRide()
setOrigin(origin)
load(true)
load(false)
// Repaint only when a status expires, preserving keyboard focus between updates.
let lastStatuses
function checkExpiry() {
  const current = groups
    .filter((p) => p.kind === 'carpark')
    .map((p) => state(p).label)
    .join('|')
  if (current !== lastStatuses) {
    lastStatuses = current
    render()
    updateDetail()
  }
}
setInterval(checkExpiry, 5000)
document.addEventListener('visibilitychange', checkExpiry)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js')
