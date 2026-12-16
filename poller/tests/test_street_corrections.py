"""Misheard street names are rewritten only when one real street fits (street_corrections.py)."""
import asyncio
import unittest

import street_corrections as sc


class FakePool:
    def __init__(self, streets):
        self.streets = streets  # [(dir, core, suffix)]

    async def fetchval(self, _sql, tails, suffix):
        return any(s == suffix and c.replace(" ", "") in tails for _, c, s in self.streets)

    async def fetch(self, _sql, direction, _core, suffix, _limit):
        return [{"dir": d, "core": c} for d, c, s in self.streets
                if s == suffix and (not direction or d in (direction, ""))]


class FakeGeocoder:
    def __init__(self, crossings=(), addresses=()):
        self.crossings = {frozenset(x) for x in crossings}
        self.addresses = set(addresses)

    async def _intersection(self, a, b):
        return (1.0, 1.0) if frozenset((a, b)) in self.crossings else None

    async def _address(self, location):
        return (1.0, 1.0) if location in self.addresses else None


def run(text, streets, **geo):
    return asyncio.run(sc.correct(text, FakePool(streets), FakeGeocoder(**geo)))


CALL = "Medic 1 respond to chest pain at 1200 Maple Drive. Cross streets are {} and Oak Road."


class Plausible(unittest.TestCase):
    def test_accepts(self):
        for heard, real in [("barbary", "barberry"), ("arnfield", "field"), ("hazal", "hazel"),
                            ("mapel wood", "maplewood"), ("juniber", "juniper")]:
            with self.subTest(heard=heard):
                self.assertTrue(sc.plausible(heard, real))

    def test_rejects(self):
        for heard, real in [("tassel", "laurel"), ("castle", "custer"), ("beardle", "pearl")]:
            with self.subTest(heard=heard):
                self.assertFalse(sc.plausible(heard, real))


class Correct(unittest.TestCase):
    maple = ("", "maple", "Dr")
    oak = ("", "oak", "Rd")
    barberry = ("", "barberry", "Blvd")

    def test_cross_street_that_meets_the_address_street(self):
        out = run(CALL.format("Barbary Boulevard"), [self.maple, self.oak, self.barberry],
                  crossings=[("Maple Dr", "Barberry Blvd")])
        self.assertEqual(out, CALL.format("Barberry Boulevard"))

    def test_similar_street_that_does_not_cross_is_left_alone(self):
        self.assertIsNone(run(CALL.format("Barbary Boulevard"), [self.maple, self.oak, self.barberry]))

    def test_two_candidates_that_both_cross_are_left_alone(self):
        streets = [self.maple, self.oak, self.barberry, ("", "barbery", "Blvd")]
        self.assertIsNone(run(CALL.format("Barbary Boulevard"), streets,
                              crossings=[("Maple Dr", "Barberry Blvd"), ("Maple Dr", "Barbery Blvd")]))

    def test_street_that_exists_is_never_touched(self):
        streets = [self.maple, self.oak, self.barberry, ("NW", "barbary", "Blvd")]
        self.assertIsNone(run(CALL.format("Barbary Boulevard"), streets,
                              crossings=[("Maple Dr", "Barberry Blvd")]))

    def test_type_must_match(self):
        self.assertIsNone(run(CALL.format("Barbary Court"), [self.maple, self.oak, self.barberry],
                              crossings=[("Maple Dr", "Barberry Blvd")]))

    def test_address_street_needs_the_house_number(self):
        text = "Engine 2 respond to sick person at 1200 Barbary Boulevard."
        self.assertIsNone(run(text, [self.barberry]))
        self.assertEqual(run(text, [self.barberry], addresses=["1200 Barberry Blvd"]),
                         "Engine 2 respond to sick person at 1200 Barberry Boulevard.")

    def test_lowercase_transcripts_stay_lowercase(self):
        out = run(CALL.format("Barbary Boulevard").lower(), [self.maple, self.oak, self.barberry],
                  crossings=[("Maple Dr", "Barberry Blvd")])
        self.assertIn("barberry boulevard", out)

    def test_no_address_no_correction(self):
        self.assertIsNone(run("copy that, heading down Barbary Boulevard", [self.barberry]))


if __name__ == "__main__":
    unittest.main()
