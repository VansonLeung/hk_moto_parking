# Hong Kong motorcycle parking feasibility study

28 December 2026 · [Requirements](REQUIREMENTS.md) · [Research notes](motoparking.md)

**Recommendation** — Build a Hong Kong-wide map with two views. **All motorcycle parking** shows designated street spaces and participating car parks. **Reported available** shows only open car parks with a recent positive motorcycle report. The first view answers “Where can I park?” The second answers “Who recently reported space?” Neither guarantees a space on arrival.

The six requirements are feasible with that distinction. The reviewed street data supports location and capacity. It cannot tell a rider how many street spaces are empty. For example, near Village Road (山村道), the map could show **26 motorcycle spaces within 100 m · occupancy unknown**.

## What the data shows

The following results come from a single download on 28 December 2026. They are useful for testing an importer and sizing the map. Coverage and vacancy change over time.

| Check | Observed result | Consequence for v1 |
| --- | --- | --- |
| Street geometry and attributes | Both files were last modified on 11 December. All 37,425 unique IDs matched one-to-one. | Join the two files before filtering. |
| Motorcycle designation | 13,068 rows named motorcycles once and 74 named them in both vehicle fields. All 13,142 had capacity 1. | Count each feature once. Adjacent pins can represent individual bays. |
| Car park coverage | Both API calls returned the same 87 IDs. Only 8 information records contained `motorCycle`, while 83 vacancy records contained it. The other 4 parks had zero motorcycle capacity and no motorcycle report. | Use evidence from both responses. Requiring capacity would discard useful reports. |
| Freshness and opening status | At 11:36:26 HKT, 28 motorcycle reports had a positive count at most 10 minutes old. Of those, 11 parks were marked closed. The remaining 17 open parks reported 134 spaces in total. | Check status and report time together. These figures describe the sample only. |

## Street parking

The Transport Department publishes two monthly resources in [Road Network (2nd Generation)](https://data.gov.hk/en-data/dataset/hk-td-tis_15-road-network-v2). The [KML data dictionary](https://static.data.gov.hk/td/road-network-v2/dataspec/rdnet_dataspec.zip) describes the join in sections 14–15 of `rdnet_dataspec_kml.pdf`.

1. Download [ON_STREET_PARK_PT.kmz](https://static.data.gov.hk/td/road-network-v2/ON_STREET_PARK_PT.kmz) and [ON_STREET_PARK.csv](https://static.data.gov.hk/td/road-network-v2/ON_STREET_PARK.csv) together. Read `doc.kml` inside the archive. Each placemark contains a point and a `FEATUREID` in the HTML table in its description. The placemark name matched that ID throughout the sample. Validate this before using the name as a shortcut.
2. Join to the CSV by `FEATUREID`. Ignore CSV row order and `OBJECTID`. Use the KML point in GeoJSON order `[longitude, latitude]`, dropping altitude. The CSV's `X_COOR` and `Y_COOR` are projected coordinates and cannot be passed directly to a latitude/longitude map.
3. Trim both `VEHICLE_TYPE_DESCRIPTION_1` and `VEHICLE_TYPE_DESCRIPTION_2`. Keep a row once if either equals `Motor Cycles`. Exclude generic `Any Vehicles`, bicycles and unrelated categories. Flag any future mixed-use rows for review before counting their capacity as motorcycle-only.
4. Store `CAPACITY`, both street names, meter status, operating hours, overnight rules, remarks and update dates. Leave missing capacity unknown. A blank hours field makes no promise of unrestricted access. Show restrictions in the details and remind riders to check signs and temporary closures.

Street occupancy stays unknown. The [non-metered sensor trial](https://www.td.gov.hk/en/transport_in_hong_kong/parking/installation_of_sensors/index.html) lists other vehicle categories. Use [HKeMobility](https://www.td.gov.hk/en/transport_in_hong_kong/parking/on_street_motorcycle_parking_spaces/index.html) to spot-check street locations.

## Participating car parks

Use the [One-Stop API](https://data.gov.hk/en-data/dataset/hk-dpo-datagovhk1-carpark-info-vacancy/resource/01752c62-a6b6-4ddc-bf2d-25efccadc143) and its [data dictionary, sections 3.1–3.2](https://resource.data.one.gov.hk/opendata/carpark/Parking_Vacancy_Data_Specification.pdf). These GET requests reproduce the sample queries.

- [Information](https://api.data.gov.hk/v1/carpark-info-vacancy?data=info&vehicleTypes=motorCycle&lang=en_US) supplies names, addresses, coordinates, `opening_status` and optional `motorCycle.space`. Request `lang=zh_TW` for Traditional Chinese labels.
- [Vacancy](https://api.data.gov.hk/v1/carpark-info-vacancy?data=vacancy&vehicleTypes=motorCycle&lang=en_US) supplies `motorCycle[]` entries with `vacancy_type`, `vacancy`, `lastupdate` and optional `category`.

Join `results[]` on the exact string `park_Id`. Require valid map coordinates and either positive motorcycle capacity or a motorcycle report. Keep the last confirmed location through a temporary feed outage. Other vehicle arrays can appear even with the filter. Ignore them.

| Motorcycle report | Display | Numeric vacancies |
| --- | --- | --- |
| Type A, positive integer | “3 spaces reported” for a value of 3 | Reported count |
| Type B, value 1 | “Space reported · count unknown” | Unknown |
| Type A or B, value 0 | “Full” | 0 |
| Type C | “Closed” | Unknown |
| Value −1, missing or invalid data | “No current report” | Unknown |

**Proposed display rules**

- Use the operator's `lastupdate` for age. Assume Hong Kong time for timestamps without an offset and verify that assumption before launch. Show the report time. Discard future, invalid or older-than-10-minute reports from the live view. A fresh download does not reset report age.
- Require recent `opening_status=OPEN` and a fresh positive A or B report for **Reported available**. A current closure in either feed takes precedence. Treat missing or expired status as unconfirmed. Recalculate expiry even when offline.
- Prefer `HOURLY` for short stays. Accept one uncategorised report if it is the only entry. Keep daily and monthly offers separate. If multiple applicable entries conflict, withhold the count until resolved. Never sum overlapping categories.

## Proposed v1 design

Start with a mobile-friendly PWA in `codes/v1/frontend/pwa_web` and a small scheduled importer in `codes/v1/backend`. The measured volume makes a downloadable, compressed GeoJSON catalogue worth testing before adding a spatial database. The same data can serve native clients later.

| Requirement | Behaviour and acceptance check |
| --- | --- |
| Obtain open data | Check the monthly street files for changes daily. Stage each pair and validate IDs, schema, coordinates and counts before replacing the catalogue. Simulate a missing CSV and confirm the previous good version remains available. |
| GIS or backend integration | Publish `GET /v1/parking.geojson` for locations and `GET /v1/availability.json` for status by ID. Refresh both upstream car park calls together every two minutes initially, with shared caching and backoff on failure. A vacancy refresh must leave street geometry unchanged. |
| Hong Kong map | Use [Leaflet with GeoJSON](https://leafletjs.com/examples/geojson/) and a tile provider licensed for the expected traffic. Cluster nearby points, distinguish street and car park symbols, and show labels alongside colour. Zooming into a cluster must reveal selectable spaces. Switching to **Reported available** must exclude unknown, full and closed sites. |
| Nearby spaces and counts | Request location on demand or let the rider choose a map centre. Start at 500 m. Calculate straight-line distance on the device using Haversine, include points within the radius and sort nearest first. Show street capacity, participating car park count and known vacancies separately. Show “count unknown” for a positive B report. Zooming must leave radius totals unchanged. |
| Favourite places | Store source-qualified IDs such as `street:52` and `carpark:27` with a fallback label in local storage. Save the selected feature, never a cluster or live count. Verify add, reload, remove and a retired ID. Mark missing locations as unavailable and allow removal. Favourites stay on this device. |
| Driving directions | Send the selected point to [Google Maps directions](https://developers.google.com/maps/documentation/urls/get-started#directions-action) in driving mode. Prefer a verified entrance if available. Omit the origin so the rider can choose it. Test the [Village Road destination](https://www.google.com/maps/dir/?api=1&destination=22.26823619%2C114.18360910&travelmode=driving) on mobile and desktop. Offer copyable coordinates as a fallback. Driving mode does not guarantee motorcycle-specific routing. |

The refresh intervals, 10-minute threshold, platform and default radius are design choices. Measure report age, download size and map responsiveness on a mid-range phone before fixing those defaults. If the full catalogue is too slow, serve the same features by map bounds and radius.

### Example map feature

This street record also provides a coordinate-order test. GeoJSON uses longitude first. The directions link above uses latitude first.

```json
{
  "type": "Feature",
  "id": "street:52",
  "geometry": { "type": "Point", "coordinates": [114.18360910, 22.26823619] },
  "properties": {
    "kind": "street",
    "nameEn": "VILLAGE ROAD",
    "nameZh": "山村道",
    "capacity": 1,
    "availability": "unknown",
    "vacantSpaces": null,
    "reportedAt": null
  }
}
```

With the December street files, a 100 m search centred on this point returned 20 Village Road spaces and 6 Po Shin Street spaces. A 500 m search returned 94 street spaces. Use these as checks against that snapshot only. A rider who denies location access should get the same results by selecting the point manually.

### Release checks

- Compare several streets and car park entrances across Hong Kong Island, Kowloon and the New Territories against the source maps. Check the selected side of the road and access restrictions.
- Test a stale positive count, a fresh positive count at a closed site, a type B value of 1, a missing motorcycle array and an outage. The interface must distinguish zero, unknown and closed throughout.
- Keep precise search locations on the device. Identify the external directions provider before opening it. Include source credits, update times and required map attribution in the product and data exports.

Parking data via [DATA.GOV.HK](https://data.gov.hk/en/terms-and-conditions). Intellectual property rights in the source data belong to the Government of the Hong Kong SAR and the relevant contributing organisations. Sources include the Transport Department, Digital Policy Office and Energizing Kowloon East Office.
