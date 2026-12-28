import unittest
from parking import parks, report, streets


class FeedTests(unittest.TestCase):
    def test_motorcycle_filter_and_join(self):
        data = (b"FEATUREID,STREET_NAME_ENG,STREET_NAME_CHI,VEHICLE_TYPE_DESCRIPTION_1,"
                b"VEHICLE_TYPE_DESCRIPTION_2,CAPACITY,METER_NONMETER,LAST_UPDATE_DATE\n"
                b"2,A,,Motor Cycles,Motor Cycles,1,N,\n"
                b"1,B,,Any Vehicles,,1,N,\n"
                b"3,C,,,Motor Cycles,2,N,\n"
                b"4,D,,Motor Cycles,Goods Vehicles,2,N,\n")
        points = {str(i): [114, 22 + i/10] for i in range(1, 5)}
        bays = streets(points, data)
        self.assertEqual([p["id"] for p in bays], ["street:2", "street:3"])
        self.assertEqual(bays[0]["geometry"]["coordinates"], points["2"])
        with self.assertRaises(ValueError):
            streets({}, data)
        with self.assertRaises(ValueError):
            streets(points, data + b"1,B,,Any Vehicles,,1,N,\n")

    def test_ignore_private_car_and_keep_missing_motorcycle_capacity(self):
        sites = [dict(park_Id=k, longitude=114.18, latitude=22.27, name="Example") for k in ("1","2")]
        vacancies = [dict(park_Id="1",privateCar=[dict(vacancy=7)]),
                     dict(park_Id="2",motorCycle=[dict(vacancy_type="B", vacancy=1, lastupdate="2026-12-28 11:00:00")])]
        result = parks(sites,vacancies)
        self.assertEqual([p["id"] for p in result], ["carpark:2"])
        self.assertIsNone(result[0]["properties"]["capacity"])
        self.assertEqual(result[0]["properties"]["report"]["at"], "2026-12-28T11:00:00+08:00")

    def test_ambiguous_categories_and_empty_snapshot(self):
        hourly = dict(category="HOURLY", vacancy=2, lastupdate="2026-12-28 11:00:00")
        daily = dict(hourly, category="DAILY", vacancy=4)
        self.assertIsNone(report([daily]))
        self.assertIsNone(report([hourly,hourly]))
        self.assertEqual(report([daily,hourly])["count"], 2)
        with self.assertRaises(ValueError):
            parks([], [])
