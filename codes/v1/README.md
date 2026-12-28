# MotoPark HK

A mobile web app for the [six v1 parking requirements](../../docs/v1/REQUIREMENTS.md). The [study](../../docs/v1/STUDY.md) describes the sources and limitations.

## Run locally

Use Node.js 22.12+ or 24 and Python 3.9+. From this directory run the following commands.

```sh
npm ci
npm start
```

Open [MotoPark HK](http://127.0.0.1:8765). Allow the initial download to finish. The server listens on loopback only. Set `PORT` to change the port. Run `npm test` for the offline unit tests. Run `npm run build` to rebuild the frontend while the server is running.

## Find parking

- Start in Wan Chai, choose your location, tap a point or search a street name in English or Traditional Chinese. The car park feed uses English. Panning offers **Search this area**. The nearby list uses the blue point and straight-line distance.
- Circles count groups of pins. Street pins group bays on the same street within 30 m of a representative point. The list counts only individual bays inside the radius.
- Open a street group or zoom in to level 19 to see individual bay positions. Tap an orange dot, use the arrows or select a bay ID to highlight the destination and update directions and favourites. Dots mark published coordinates. The source does not specify bay outlines or positions inside car parks.
- Use **Dot size** above the map legend to set a fixed diameter from 4 to 32 pixels. The browser remembers your setting. Choose **Auto** to restore zoom-based sizing. If dots overlap, zoom in or reduce their size.
- **Available** includes open car parks with a positive motorcycle report within ten minutes. Street spaces show capacity only. The car park status depends on both the last successful import and the operator's timestamp, interpreted in Hong Kong time.
- Favourites stay in browser storage for this origin. Google Maps receives the selected destination when opened. It provides driving directions and may use a nearby road instead of the exact bay. Check road signs and access restrictions.

## Parking Assist

- While safely stopped, choose **Find parking now** and allow location access. Keep the app visible. GPS updates pause while the browser is hidden, including when opening another navigation app.
- If GPS is older than 30 seconds, less accurate than ±150 m or silent for 10 seconds, follow the on-screen prompt. Tap the map to search from a fixed pin without live tracking, choose **Search by name** to return to browsing or **Retry GPS** to restart location access. A precise fix resumes guidance automatically unless you have selected a manual method.
- With a reliable course, **Ahead** means within 65 degrees of the direction of travel. Otherwise the app uses **Nearby**. It ranks up to four groups within 2 km using straight-line distance, direction, capacity, current reports and a small preference for the current target. It does not calculate one-way routes or predict street vacancies.
- Choose a numbered alternative or use **Full · Next** to skip the entire current group. On a planned location, **Full here · find another** starts a search excluding that group. These actions only affect your session. Stop clears the skipped list and releases the GPS watch.
- Select English or Cantonese for optional spoken suggestions and approach prompts. Speech depends on device voice support. The app does not access the microphone. Use all manual controls while safely stopped.
- Coordinates and skipped groups are processed in memory. Map tile requests reveal the viewed area to OpenStreetMap. Google Maps receives the destination when you open directions. Device speech services may process the announcement text.

## Data and operation

The local Python server serves the Vite build and two GeoJSON collections. It stores compressed snapshots under `backend/cache/` and keeps the prior snapshot if a refresh fails.

| Endpoint | Feed | Refresh |
| --- | --- | --- |
| `/v1/parking.geojson` | [Road Network](https://data.gov.hk/en-data/dataset/hk-td-tis_15-road-network-v2) KMZ and CSV joined by FEATUREID | Daily |
| `/v1/availability.json` | [One-Stop parking](https://data.gov.hk/en-data/dataset/hk-dpo-datagovhk1-carpark-info-vacancy) information and vacancy joined by park_Id | Every two minutes |

Parking data © HKSAR Government and contributing organisations including the Transport Department, Digital Policy Office and EKEO via [DATA.GOV.HK](https://data.gov.hk/en/terms-and-conditions). Map © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

The service worker caches visited app resources and parking responses. Map tiles and directions require internet access. For public deployment, use HTTPS for location access and service workers, choose hosting suitable for the expected traffic, and review the [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
