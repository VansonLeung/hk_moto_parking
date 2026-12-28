"""Build a static street inventory and a location-only car park fallback."""
import json
from datetime import datetime, timezone

from parking import CREDIT, read_streets, read_parks
from server import WEB


def export():
    dest = WEB / "v1"
    dest.mkdir(parents=True, exist_ok=True)
    for filename, load in [("parking.geojson", read_streets), ("availability.json", read_parks)]:
        feed = load()
        feed["attribution"] = CREDIT
        if filename == "parking.geojson":
            feed["fetchedAt"] = datetime.now(timezone.utc).isoformat()
        else:
            for feature in feed["features"]:
                feature["properties"].pop("report")
                feature["properties"].pop("opening")
        (dest / filename).write_text(json.dumps(feed, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(filename, len(feed["features"]))
    (WEB / ".nojekyll").touch()


if __name__ == "__main__":
    export()
