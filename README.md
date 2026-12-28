# MotoPark HK

[Open the parking map](https://vansonleung.github.io/hk_moto_parking/) · [Setup and usage](codes/v1/README.md) · [Data study](docs/v1/STUDY.md)

Find Hong Kong motorcycle parking by street, map point or current location. Select a bay to bookmark it or open Google Maps directions. Street dots represent designated spaces. Current occupancy is only available from participating car parks.

**Parking Assist** follows your position while the app is visible. It suggests a location and up to three alternatives, with optional Cantonese or English speech. Start and operate it while safely stopped. The app uses straight-line distances and GPS heading, so check the actual road approach and restrictions.

## Local development

```sh
cd codes/v1
npm ci
npm test
npm start
```

## GitHub Pages

The site is published from the root of the `gh-pages` branch. To update the site after a source or monthly street data change, run `npm run build:pages` in `codes/v1` and publish the contents of `frontend/pwa_web/dist` including `.nojekyll` to that branch. This build fetches fresh government data. The static car park fallback only contains locations and capacity. The browser checks live reports separately every two minutes.

Parking data © HKSAR Government and contributing organisations including the Transport Department, Digital Policy Office and EKEO via [DATA.GOV.HK](https://data.gov.hk/en/terms-and-conditions). Map © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
