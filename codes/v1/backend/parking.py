"""Read Hong Kong Transport Department parking data into WGS84 GeoJSON."""
import csv
import io
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timedelta, timezone

ROAD = "https://static.data.gov.hk/td/road-network-v2/"
PARK = "https://api.data.gov.hk/v1/carpark-info-vacancy?data={}&vehicleTypes=motorCycle&lang=en_US"
HKT = timezone(timedelta(hours=8))
CREDIT = "HKSAR Government, Transport Department, Digital Policy Office and EKEO via DATA.GOV.HK"


def fetch(url):
    with urllib.request.urlopen(url, timeout=40) as response:
        return response.read(), response.headers.get("Last-Modified")


def point(coords):
    lon, lat = map(float, coords[:2])
    if not (113.75 <= lon <= 114.55 and 22.1 <= lat <= 22.6):
        raise ValueError("Coordinates outside Hong Kong region")
    return [round(lon, 8), round(lat, 8)]


def feature(key, xy, **props):
    return dict(type="Feature", id=key, geometry=dict(type="Point", coordinates=xy), properties=props)


def geometry(kmz):
    points = {}
    with zipfile.ZipFile(io.BytesIO(kmz)) as archive, archive.open("doc.kml") as stream:
        for _, mark in ET.iterparse(stream):
            if not mark.tag.endswith("}Placemark"):
                continue
            match = re.search(r"<td>FEATUREID</td>\s*<td>(\d+)</td>", mark.findtext("{*}description", ""))
            if not match or match[1] in points:
                raise ValueError("Missing or duplicate geometry ID")
            points[match[1]] = point(mark.findtext(".//{*}coordinates").split(","))
            mark.clear()
    return points


def streets(points, data):
    results = []
    seen = set()
    for row in csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline="")):
        key = row["FEATUREID"].strip()
        if key not in points or key in seen:
            raise ValueError("Inconsistent street IDs")
        seen.add(key)
        types = {row["VEHICLE_TYPE_DESCRIPTION_" + n].strip() for n in "12"} - {""}
        if types != {"Motor Cycles"}:
            continue
        capacity = int(row["CAPACITY"]) if row["CAPACITY"].strip() else None
        if capacity is not None and capacity < 0:
            raise ValueError("Invalid street capacity")
        rules = [row[k].strip() for k in row if k.startswith(("OPERATIVE_", "IRNP_", "OT_")) and row[k].strip()]
        results.append(feature("street:" + key, points[key], name=row["STREET_NAME_ENG"].title(),
                               zh=row["STREET_NAME_CHI"], capacity=capacity, rules=rules,
                               meter=row["METER_NONMETER"], updated=row["LAST_UPDATE_DATE"]))
    if len(seen) != len(points) or not results:
        raise ValueError("Incomplete or empty street snapshot")
    return results


def read_streets():
    kmz, modified = fetch(ROAD + "ON_STREET_PARK_PT.kmz")
    data, csv_date = fetch(ROAD + "ON_STREET_PARK.csv")
    return dict(type="FeatureCollection", modified=csv_date or modified,
                features=streets(geometry(kmz), data))


def report(entries):
    if len(entries) != 1 or entries[0].get("category") in ("DAILY", "MONTHLY"):
        hourly = [r for r in entries if r.get("category") == "HOURLY"]
        if len(hourly) != 1:
            return None
        entries = hourly
    r = entries[0]
    if r.get("category") not in ("HOURLY", None):
        return None
    try:
        stamp = datetime.strptime(r["lastupdate"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=HKT)
    except (ValueError, TypeError, KeyError):
        return None
    return dict(type=r.get("vacancy_type"), count=r.get("vacancy"), at=stamp.isoformat())


def parks(info, vacancy):
    reports = {str(r["park_Id"]): r.get("motorCycle") or [] for r in vacancy}
    if not info or not any(reports.values()):
        raise ValueError("Missing car park data")
    results = []
    for park in info:
        key = str(park["park_Id"])
        entries = reports.get(key, [])
        capacity = (park.get("motorCycle") or {}).get("space")
        if type(capacity) is not int or capacity <= 0:
            capacity = None
        if not capacity and not entries:
            continue
        try:
            xy = point([park.get("longitude"), park.get("latitude")])
        except (TypeError, ValueError):
            continue
        results.append(feature("carpark:" + key, xy, name=park["name"], address=park.get("displayAddress"),
                               capacity=capacity, opening=park.get("opening_status"), report=report(entries)))
    if not results or len({r["id"] for r in results}) != len(results):
        raise ValueError("Invalid car park snapshot")
    return results


def read_parks():
    import json
    info, vacancy = [json.loads(fetch(PARK.format(kind))[0])["results"] for kind in ("info", "vacancy")]
    return dict(type="FeatureCollection", features=parks(info, vacancy))
