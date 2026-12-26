"""Tests for P25 dispatch transcript -> incident extraction.

Fixtures are real (lightly trimmed) Portland-area dispatch transcripts in both
ASR styles: clean digits/punctuation and lower-case spelled-out numbers.

Run from poller/:
    pytest tests/test_radio_incidents.py
"""
from __future__ import annotations

import os
import sys
from datetime import datetime, timedelta, timezone

_POLLER_ROOT = os.path.join(os.path.dirname(__file__), "..")
if _POLLER_ROOT not in sys.path:
    sys.path.insert(0, _POLLER_ROOT)

import pytest

from radio_incidents import classify, extract, is_hospital_tag, locate, normalise, parse_call

T0 = datetime(2026, 9, 25, 12, 0)


def call(text, minutes=0, tag="MC Fire Disp"):
    return parse_call(T0 + timedelta(minutes=minutes), 1809, tag, text)


@pytest.mark.parametrize("raw, expected", [
    ("four zero two northeast second avenue", "402 northeast 2nd avenue"),
    ("two seven one eight east burnside street", "2718 east burnside street"),
    ("forty four", "44"),
    ("3355 Southeast, 70th Avenue", "3355 southeast 70th avenue"),
    ("Engine 5-3, copy.", "engine 53 copy"),
    ("1-2-1, stage cancel.", "121 stage cancel"),
])
def test_normalise_numbers(raw, expected):
    assert normalise(raw) == expected


@pytest.mark.parametrize("text, category, location", [
    ("19, on a fire alarm, 3355 Southeast, 70th Avenue, switching to Opus 1",
     "fire_alarm", "3355 SE 70th Ave"),
    ("request to respond code three north oregon street and northeast lloyd boulevard it was for a small outside fire",
     "outside_fire", "N Oregon St & NE Lloyd Blvd"),
    ("Truck 1, Anematic 1350, a priority 2, Charlie Breathing Problem, Southwest 2 Avenue, Southwest Oak Street, talk group is Ops 1",
     "medical", "SW 2nd Ave & SW Oak St"),
    ("Again, engine 13 going with truck 13 on the Bravo level, odor of gas outside North Lairby Avenue, North Broadway, respond",
     "gas_leak", "N Lairby Ave & N Broadway"),
    ("incident westbound steel standing on the railing on on the bridge staring down into the water fireboat twenty one truck thirteen",
     "water_rescue", "bridge (landmark)"),
])
def test_parse_call_category_and_location(text, category, location):
    c = call(text)
    assert c.category == category
    assert c.location == location


def test_code_number_is_not_a_house_number():
    c = call("request to respond code three north oregon street and northeast lloyd boulevard")
    assert not c.location.startswith("3 ")


def test_two_dispatches_in_one_transmission_use_nature_nearest_the_address():
    c = call("two on a priority three carbon mon one four seven two five northeast click attack court "
             "time out sixteen o two dispatch from c one is going to take the jumper call")
    assert c.category == "carbon_monoxide"
    assert c.location == "14725 NE Click Attack Ct"


def test_specific_fire_type_beats_generic_fire():
    assert call("structure fire 4321 north wygant street engine 14").category == "structure_fire"


def test_units_status_and_acuity():
    c = call("Medics, Delta assaults. Police will be responding as well. 5601 Southeast 145 Avenue. "
             "Engine 31 and Medic 338 on scene")
    assert c.units == ["Medic 338", "Engine 31"] or set(c.units) == {"Engine 31", "Medic 338"}
    assert c.status == "on_scene"
    assert c.acuity == "delta"


def test_asr_spelling_variants_cluster_into_one_incident():
    rows = [
        (T0, 1809, "MC Fire Disp", "fire at 4321 North Wygant Street, Engine 14, Truck 8 respond"),
        (T0 + timedelta(minutes=7), 1809, "MC Fire Disp", "structure fire 4321 North Wigan Street recall truck 8"),
    ]
    incidents = extract(rows)
    assert len(incidents) == 1
    inc = incidents[0]
    assert inc.category == "structure_fire"
    assert len(inc.calls) == 2
    assert set(inc.units) == {"Engine 14", "Truck 8"}
    assert inc.status == "cleared"


def test_same_address_after_gap_is_a_new_incident():
    rows = [
        (T0, 1809, "", "gas leak 700 north clarendon avenue engine 26"),
        (T0 + timedelta(hours=3), 1809, "", "gas leak 700 north clarendon avenue engine 26"),
    ]
    assert len(extract(rows)) == 2


def test_routine_unlocated_chatter_is_dropped_but_serious_unlocated_dispatch_is_kept():
    rows = [
        (T0, 1809, "", "copy that, clear on the air, thank you"),
        (T0, 1809, "", "a priority 2 charlie sick person, respond ops 1"),
        (T0, 1809, "", "person struck by a freight train, engine 1 engine 3 squad 1 truck 1 respond"),
    ]
    incidents = extract(rows)
    assert [i.category for i in incidents] == ["train_or_ped_struck"]


def test_ranking_puts_life_safety_first():
    rows = [
        (T0, 1809, "MC Fire Disp", "priority 4 charlie sick person 12345 northeast holiday street medic 1343"),
        (T0 + timedelta(minutes=1), 1809, "MC Fire Disp", "standing on the railing of the bridge fireboat 21 truck 13"),
        (T0 + timedelta(minutes=2), 1809, "MC Fire Disp", "traffic accident north columbia boulevard and north bank street engine 17"),
    ]
    assert [i.category for i in extract(rows)][:2] == ["water_rescue", "crash"]


def test_to_dict_is_json_friendly():
    inc = extract([(T0, 1809, "MC Fire Disp", "gas leak 700 north clarendon avenue engine 26 truck 22")])[0]
    d = inc.to_dict()
    assert d["category"] == "gas_leak"
    assert d["location"] == "700 N Clarendon Ave"
    assert d["call_count"] == 1
    assert d["first_seen"] == T0.isoformat()
    assert d["lat"] is None and d["geofences"] == []


# ── Deterministic enrichment (real CCOM dispatch, 2026-09-28) ────────────────

_MAIN_ST = ("322, Engine 309, Engine 317, Heavy Rescue 305, Rescue 301, and FD1 Rehab Group. Respond to "
            "commercial fire at 1909 Main Street. Cross streets are on 205 FWY McLaughlin Boulevard ramp "
            "southbound and Agnes Avenue. Working Channel Ops 26.")


def test_units_are_named_and_summarised_by_type():
    from radio_incidents import normalise, units_in, unit_summary
    units = units_in(normalise(_MAIN_ST))
    assert units == ["Engine 309", "Engine 317", "Heavy Rescue 305", "Rescue 301"]
    assert unit_summary(units) == "2 engines, a heavy rescue, a rescue"
    assert unit_summary(["AMR 123", "Medic 61", "Battalion 2"]) == "2 ambulances, a chief officer"
    # The P25 speech model writes unit numbers digit by digit: "Engine 5-3" is Engine 53, not Engine 5.
    assert units_in(normalise("AMR 112, Engine 6-4, you can clear. Medic 5-3 copies.")) == ["AMR 112", "Engine 64", "Medic 53"]


def test_cross_streets_nature_and_markers():
    from radio_incidents import normalise, cross_streets_in, markers_in, parse_call
    t = normalise("Engine 51 respond to a residential fire, cross streets are southwest bruce drive and "
                  "southwest princess avenue, occupants trapped, additional resources requested")
    assert cross_streets_in(t) == "SW Bruce Dr & SW Princess Ave"
    assert markers_in(t) == ["Entrapment", "More resources requested"]
    call = parse_call(datetime(2026, 9, 28, tzinfo=timezone.utc), 3250, "CCOM FD Disp", _MAIN_ST)
    assert call.nature == "Commercial fire" and call.category == "structure_fire"


def test_incident_dict_carries_the_enrichment():
    from radio_incidents import extract
    ts = datetime(2026, 9, 28, 2, 16, tzinfo=timezone.utc)
    [inc] = [i for i in extract([(ts, 3250, "CCOM FD Disp", _MAIN_ST)]) if i.location == "1909 Main St"]
    d = inc.to_dict()
    assert d["nature"] == "Commercial fire" and d["unit_summary"] == "2 engines, a heavy rescue, a rescue"
    assert "city" in d and "markers" in d and "cross_streets" in d


# ── Keyword false positives seen in the transcript corpus ────────────────────
# The nature patterns describe the incident, not a bare word: patients "shot for psychosis", people "giving it a
# shot", "shooting pain", "not an entrapment", "our MVC" and "canceled by fire" all outnumber the real thing.

@pytest.mark.parametrize("text, wrong", [
    ("let s give it a shot copy robert 49 thank you", "violence"),
    ("today has a history of similar a patient received a shot for psychosis", "violence"),
    ("he started having shooting pain that went from his lower back to his hip", "violence"),
    ("she has a sharp stabbing pain to the left side of her chest no radiation", "violence"),
    ("a male was shooting up drugs a caller said he s now unconscious with a coat over his head", "violence"),
    ("command from 214 the gas has been shot", "violence"),
    ("this is not an entrapment the patient is walking up the embankment currently", "rescue"),
    ("can you inform if we have any entrapments", "rescue"),
    ("it doesn t sound like she s entrapped just her door will not open on its own", "rescue"),
    ("adult female conscious now had collapsed while walking seemed disoriented and confused", "rescue"),
    ("it looks like our mvc doesn t have connection to the server so i m going to try power cycling", "crash"),
    ("this is just a disabled vehicle not a crash you can clear", "crash"),
    ("they don t crash into the helicopter", "crash"),
    ("sit tight you re canceled by fire on scene no patient contact", "fire"),
    ("fire com copies we are on scene", "fire"),
    ("engine 210 on fire attack engine 39 on fire supply", "fire"),
    ("engine 53 respond to miscellaneous non-fire at 9080 southwest 91st avenue", "fire"),
    ("no smoke no fire so far on the 1st floor", "outside_fire"),
    ("i m shooting at 12 05", "violence"),
    ("we ll give it a shot at 9 pm and see", "violence"),
])
def test_keyword_false_positives_are_not_incidents(text, wrong):
    assert call(text).category != wrong


@pytest.mark.parametrize("text, category", [
    ("life flight 1 all we have is adult male with a gunshot wound to the belly", "violence"),
    ("he shot himself in the stomach that s what we have", "violence"),
    ("respond with the police on a party 2 bravo penetrating stabbing wound", "violence"),
    ("crash with 1 individual out and the other still trapped do you want to upgrade", "rescue"),
    ("it s a small structure collapse with trees on the garage of the house", "rescue"),
    ("engine 66 respond to commercial fire at 6320 southwest main avenue", "structure_fire"),
    ("engine 53 respond to car fire at 8620 southwest hall boulevard", "vehicle_fire"),
    ("engine 56 respond to miscellaneous fire at 1275 kent street", "fire"),
    ("engine 17 respond to barn fire at 18375 northwest derry creek road", "fire"),
    ("the power line is on fire at 4840 south west dodge road", "fire"),
    ("engine 60 respond to smoke in the area at 6626 northwest thompson road", "outside_fire"),
    ("engine 61 spong traffic accident at southwest seahills boulevard and southwest parkway", "crash"),
])
def test_real_incident_phrasings_keep_their_category(text, category):
    assert call(text).category == category


def test_asr_fire_alarm_garbles_are_not_structure_fires():
    # "residential fire alarm" is heard as "residential firearm(s)" / "firelight"
    for text in ("engine 318 respond to residential firearm 24590 southeast silver road cross streets are southeast nola avenue",
                 "return to commercial firearms at 035 southwest 163rd avenue",
                 "residential firelight division 225257 this is for a kitchen smoke detector"):
        assert call(text).category == "fire_alarm", text


def test_a_stray_word_does_not_create_an_unlocated_serious_incident():
    rows = [(T0, 1809, "PCC DPS Disp", "i ll try it ll be just a minute but i ll give it a shot copy robert 49 thank you"),
            (T0, 1809, "WC AMR Disp", "sit tight you re canceled by fire on scene no patient contact"),
            (T0, 1809, "KSR WST HSP", "she has been having a sharp stabbing pain to the left side of the chest for hours")]
    assert extract(rows) == []


# ── Hospital patient reports ─────────────────────────────────────────────────

@pytest.mark.parametrize("tag", ["PROV SV HOSP", "KSR WST HSP", "MERDNPK HOS", "Tuality Hospital", "Some Medical Center"])
def test_hospital_tags_are_recognised(tag):
    assert is_hospital_tag(tag)


@pytest.mark.parametrize("tag", ["WC Fire Disp", "CCOM FD 24", "WC OPS 34", "CC AMR Disp", "", None])
def test_dispatch_and_ops_tags_are_not_hospital(tag):
    assert not is_hospital_tag(tag)


def test_site_specific_hospital_tags_can_be_configured():
    assert not is_hospital_tag("PROV NEWBRG")
    assert is_hospital_tag("PROV NEWBRG", ["newbrg"])
    assert not is_hospital_tag("WC Fire Disp", [""])   # an empty entry matches nothing


def test_hospital_patient_reports_do_not_become_incidents():
    report = ("engine 5 respond code one with a 43 year old male coming in for an evaluation after a motor vehicle accident, "
              "pain in his neck, the patient was also assaulted earlier and has a gunshot history")
    rows = [(T0, 1, "PROV SV HOSP", report), (T0, 1, "PROV NEWBRG", report), (T0, 1, "WC Fire Disp", report)]
    assert len(extract(rows)) == 2                                  # "PROV NEWBRG" has no hospital marker...
    assert len(extract(rows, ["PROV NEWBRG"])) == 1                 # ...until configured: only the dispatch copy is left
    assert extract(rows[:2], ["PROV NEWBRG"]) == []


# ── Locations dispatch reads without a clean "number street suffix" ──────────

@pytest.mark.parametrize("text, expected", [
    ("engine 52 respond to natural gas leak at 11879 southwest austin cross streets are southwest 4th and main", "11879 SW Austin"),
    ("medic 5 respond at 360 east powell please respond on ops 1", "360 E Powell"),
    ("a party 2 baker traffic accident southeast 202 in burnside ops 1", "SE 202nd Ave & Burnside"),
    ("injury southwest 13 in jefferson for a scooter crash", "SW 13th Ave & Jefferson"),
    ("assault 3080 northeast martin luther king jr blvd your patient is in the lobby", "3080 NE Martin Luther King Jr Blvd"),
    ("traffic accident 984-1 north vancouver way respond on op 6", "9841 N Vancouver Way"),
    ("respond to a traffic accident westbound 84 at mile 3", "I-84"),
])
def test_additional_location_forms(text, expected):
    assert locate(normalise(text))[0] == expected


@pytest.mark.parametrize("text", [
    "938 east street unit 4 respond",              # "street" is a suffix, not a street name
    "a bravo level fall northeast 183 and bravo 401",   # MPDS level, not a cross street
    "engine 5 at 1234 on ops 1",                   # a number alone is not an address
])
def test_dispatch_filler_is_not_read_as_a_location(text):
    assert locate(normalise(text))[0] is None


# ── Linking calls into incidents ─────────────────────────────────────────────

def rows_of(*items):
    """items: (minutes, tag, text)"""
    return [(T0 + timedelta(minutes=m), 1, tag, text) for m, tag, text in items]


def test_street_name_spelled_two_ways_at_one_house_number_is_one_incident():
    inc = extract(rows_of((0, "WC Fire Disp", "engine 56 engine 39 respond to commercial fire at 31240 southwest blooms ferry road cross streets are x and y"),
                          (6, "WC Fire Disp", "chief 6 respond to commercial fire at 31240 southwest boonesbury road cross streets are x and y")))
    assert len(inc) == 1 and len(inc[0].calls) == 2 and inc[0].category == "structure_fire"


def test_different_house_numbers_stay_separate():
    inc = extract(rows_of((0, "WC Fire Disp", "engine 56 respond to commercial fire at 31240 southwest blooms ferry road"),
                          (6, "WC Fire Disp", "engine 57 respond to commercial fire at 31250 southwest blooms ferry road")))
    assert len(inc) == 2


def test_incompatible_natures_at_one_house_number_stay_separate():
    inc = extract(rows_of((0, "WC Fire Disp", "engine 61 respond to traffic accident at 500 southwest main street"),
                          (5, "WC Fire Disp", "engine 62 respond to structure fire at 500 southwest oak street")))
    assert {i.category for i in inc} == {"crash", "structure_fire"} and len(inc) == 2


def test_same_house_number_after_the_gap_is_a_new_incident():
    inc = extract(rows_of((0, "WC Fire Disp", "engine 56 respond to commercial fire at 31240 southwest blooms ferry road"),
                          (200, "WC Fire Disp", "engine 56 respond to commercial fire at 31240 southwest boonesbury road")))
    assert len(inc) == 2


DISPATCH = "engine 62 engine 67 respond to commercial fire at 100 southwest main street cross streets are oak street and elm street"


def test_an_addressless_cancel_closes_the_incident_its_unit_was_sent_to():
    inc = extract(rows_of((0, "WC Fire Disp", DISPATCH), (40, "WC OPS 35", "engine 62 is on scene now"), (90, "WC OPS 35", "engine 62 you can cancel")))
    assert len(inc) == 1 and inc[0].status == "cleared" and len(inc[0].calls) == 3


def test_a_status_call_whose_unit_matches_two_incidents_is_ignored():
    inc = extract(rows_of((0, "WC Fire Disp", "engine 5 engine 62 respond to commercial fire at 100 southwest main street"),
                          (3, "WC Fire Disp", "engine 5 engine 70 respond to structure fire at 900 northeast elm street"),
                          (30, "WC OPS 35", "engine 5 you can cancel")))
    assert len(inc) == 2 and all(i.status == "active" for i in inc)


def test_status_traffic_hours_later_does_not_link():
    inc = extract(rows_of((0, "WC Fire Disp", DISPATCH), (400, "WC OPS 35", "engine 62 you can cancel")))
    assert len(inc) == 1 and inc[0].status == "active"


def test_a_serious_call_without_an_address_joins_the_incident_with_the_same_unit():
    inc = extract(rows_of((0, "CCOM FD Disp", "engine 322 engine 315 respond to natural gas leak at 6901 glen echo avenue cross streets are x and y"),
                          (4, "CCOM FD 24", "engine 322 bc 302 natural gas leak coming in, the informant is possibly smelling propane")))
    assert len(inc) == 1 and len(inc[0].calls) == 2 and inc[0].category == "gas_leak"


def test_a_serious_call_of_another_nature_does_not_join():
    inc = extract(rows_of((0, "CCOM FD Disp", "engine 322 respond to natural gas leak at 6901 glen echo avenue cross streets are x and y"),
                          (4, "CCOM FD 24", "engine 322 we have a person struck by a car here")))
    assert len(inc) == 1 and len(inc[0].calls) == 1 and inc[0].category == "gas_leak"     # not joined, and crew talk is not an incident of its own


def test_an_address_less_fire_read_heard_with_the_addressed_dispatch_is_the_same_incident():
    inc = extract(rows_of((0, "WC Fire Disp", "engine 5 respond to residential fire at 2345 southeast brookwood avenue cross streets are x and y"),
                          (1, "WC OPS 35", "copy we are about to tap a residential fire we will show you clear")))
    assert len(inc) == 1 and len(inc[0].calls) == 2


def test_a_nearby_address_less_fire_does_not_join_when_it_is_too_late_or_ambiguous():
    late = extract(rows_of((0, "WC Fire Disp", "engine 5 respond to residential fire at 2345 southeast brookwood avenue cross streets are x"),
                           (10, "WC OPS 35", "copy we are about to tap a residential fire we will show you clear")))
    assert len(late) == 1 and len(late[0].calls) == 1
    two = extract(rows_of((0, "WC Fire Disp", "engine 5 respond to residential fire at 2345 southeast brookwood avenue"),
                          (1, "CCOM FD Disp", "engine 9 respond to residential fire at 700 northeast oak street"),
                          (2, "WC OPS 35", "copy we are about to tap a residential fire we will show you clear")))
    assert len(two) == 2 and all(len(i.calls) == 1 for i in two)


def test_address_less_assault_chatter_never_joins_an_assault_elsewhere():
    inc = extract(rows_of((0, "WC Fire Disp", "engine 62 and amr 109 respond to assault at 7067 southeast blanton street cross streets are x and y"),
                          (1, "WC Fire Disp", "firepower 364 has the assault engine closed we are clear")))
    assert len(inc) == 1 and len(inc[0].calls) == 1


# ── Location extraction: forms found by auditing two weeks of unlocated serious calls ────────────────────────────────


def _loc(text):
    return locate(normalise(text))[0]


@pytest.mark.parametrize("text, expected", [
    # digits read one at a time with hyphens, street direction after the street (Clackamas style)
    ("Respond to traffic accident with injuries. At 2-0-3-0-5, Maple Cutoff Northeast. Cross streets are Alder Road Northeast.", "20305 NE Maple Cutoff"),
    ("at 2-1-4-7-9 Southeast Birch Court unit 3 cross streets are no street and Southeast 82nd Drive", "21479 SE Birch Ct"),
    # filler between the number and the street
    ("possible apartment fire at 5125 of the Example Ferry Road, unit 110", "5125 Example Ferry Rd"),
    ("going to 22400, this is Sample Road for a patient", "22400 Sample Rd"),
    ("going to 20046, that was Joan Court. 75-year-old male", "20046 Joan Ct"),
])
def test_address_forms_that_used_to_be_missed(text, expected):
    assert _loc(text) == expected


@pytest.mark.parametrize("text, expected", [
    ("respond to traffic accidents with injuries at Alder Road Northeast and Birch Lane Northeast, working channel", "NE Alder Rd & NE Birch Ln"),
    ("respond to traffic accident at Southeast Highway 212 and Southeast 135th Avenue. Working channel ops 24", "SE 135th Ave & SE Hwy 212"),
    ("respond to traffic accidents with injuries at Foobar and Quux Road, working channel", "Foobar & Quux Rd"),
])
def test_intersections_with_trailing_directions_numbered_highways_and_a_suffixless_first_street(text, expected):
    got = _loc(text)
    assert got is not None
    assert {s.strip() for s in got.split(" & ")} == {s.strip() for s in expected.split(" & ")}


def test_cross_streets_do_not_carry_the_sentence_words_in_front_of_them():
    got = _loc("cross streets are Alder Street and Birch Avenue working channel ops 24")
    assert got == "Alder St & Birch Ave"


def test_an_address_beats_the_cross_streets_even_when_its_digits_are_hyphenated():
    assert _loc("respond at 8-8-6-5 Southeast Tiffany Court. Cross streets are Alder Street and Birch Avenue.") == "8865 SE Tiffany Ct"


def test_a_numbered_highway_is_a_highway_not_a_street_name_with_garbage_around_it():
    assert _loc("cardiac arrest 13640, Southings Highway 212.") == "13640 Hwy 212"


def test_northbound_is_not_part_of_a_street_name():
    assert _loc("we are coming from 217 northbound and highway 99") != "217 Northbound And Hwy"


def test_a_serious_call_with_only_a_street_is_located_by_the_street():
    c = call("potential barn fire off of Northwest Sample Creek Road. we will plant you and tap you to the residential fire")
    assert c.location == "NW Sample Creek Rd" and c.key.startswith("street|")


def test_a_routine_call_with_only_a_street_is_not_made_into_an_incident():
    c = call("medic 21 responding to the fall on Sample Drive")
    assert c.location is None and c.key is None
    assert extract(rows_of((0, "WC OPS 35", "medic 21 responding to the fall on Sample Drive"))) == []


def test_on_their_way_is_not_a_street():
    assert _loc("someone is on their way out there to the structure fire") is None


def test_street_only_calls_of_one_street_cluster_together():
    inc = extract(rows_of((0, "WC OPS 34", "second alarm MVA on Sample Road, units are responding"),
                          (5, "WC OPS 34", "recall the second alarm MVA on Sample Road, second alarm units can clear")))
    assert len(inc) == 1 and len(inc[0].calls) == 2


def test_traffic_accident_with_injuries_is_a_crash_not_a_medical_call():
    c = call("respond to traffic accident with injuries. At 1234 Southwest Maple Avenue. Cross streets are Alder Street and Birch Avenue.")
    assert (c.category, c.severity) == ("crash", 3)
    c = call("chest pain, injuries to the left arm, at 1234 Southwest Maple Avenue")
    assert c.category == "medical"


def test_water_rescue_apparatus_names_are_not_water_rescues():
    for text in ("Agent 331 from Water Rescue 2019.", "engine 20 out of service, water rescue, 20 responding",
                 "can you add Water Rescue 5-9 to the Water Rescue Call"):
        assert call(text).category != "water_rescue", text
    assert call("respond to a water rescue at 1234 southwest maple avenue").category == "water_rescue"


@pytest.mark.parametrize("text", [
    "engine 1 rescue 1 and amr 141 respond to cardiac arrest at 215 southwest adams avenue",
    "kmr2-35-1 for choking 29940 southwest brown road",
    "amr 133 for a drowning at 4822 south weston avenue at the front entrance",
    "so a 16-year-old male feels suicidal at 1234 southeast main street",
])
def test_time_critical_medical_calls_are_their_own_tier(text):
    c = parse_call(T0, 1, "WC OPS 34", text)
    assert (c.category, c.severity) == ("critical_medical", 3)


@pytest.mark.parametrize("text", [
    "amr 245 code 3 psychiatric 17865 bluff road",
    "she is not breathing normally at 2163 northeast 106th avenue",
    "engine 34 chest pain 2163 northeast 106th avenue conscious breathing normal",
    "there is no cardiac arrest at this time at 215 southwest adams avenue",
])
def test_routine_or_negated_medical_calls_are_not_critical(text):
    assert parse_call(T0, 1, "WC OPS 34", text).category != "critical_medical"


def test_critical_medical_without_an_address_is_routine_chatter():
    c = parse_call(T0, 1, "WC Fire Disp", "fire can i please place the truck 6n on the choking call engine 6-7 in quarters")
    assert (c.category, c.severity) == ("medical", 1)


def test_timeline_is_ordered_trimmed_and_capped():
    calls = [parse_call(T0 + timedelta(minutes=m), 1, "WC Fire Disp",
                        ("Engine 1 respond to a structure fire at 200 southwest main street. " + "x" * 400) if m == 0 else "engine 1 is on scene at 200 southwest main street")
             for m in range(20)]
    [inc] = [i for i in extract([(c.ts, c.tgid, c.tag, c.text) for c in calls]) if i.category == "structure_fire"]
    tl = inc.to_dict()["timeline"]
    assert len(tl) == 12 and [t["ts"] for t in tl] == sorted(t["ts"] for t in tl)
    assert tl[0]["text"].endswith("…") and len(tl[0]["text"]) <= 281
    assert tl[-1]["ts"] == (T0 + timedelta(minutes=19)).isoformat()    # the latest word is kept


# ── Context clues: crew talk and look-alikes are not incidents ───────────────

def _categories(rows):
    return [i.category for i in extract(rows)]


def test_crew_talk_naming_an_incident_word_without_dispatch_wording_is_dropped():
    rows = [
        (T0, 1, "WC OPS 34", "We're clearing the abdominal pain off Leviton. We got an alert on our device. The structure fire off lesser if we're needed for that."),
        (T0, 1, "WC AMR Disp", "Can you still hold in the water?"),
        (T0, 1, "CCOM FD 24", "CSO is going to remain. They're going to call us back when they need assistance for extrication."),
        (T0, 1, "WC OPS 35", "Truck 5-6, I'll have you join the extrication group, which is Truck 5-5."),
    ]
    assert extract(rows) == []


def test_dispatch_read_without_an_address_still_makes_an_incident():
    rows = [
        (T0, 1, "WC Fire Disp", "Engine 61 and AMR 129. Respond to code 1 Assault. Cross streets are Southwest 172nd Terrace and Southwest 174th Avenue."),
        (T0, 1, "WC Fire Disp", "AMR 140. Respond to entrapment. Working Channel Ops 25."),
    ]
    assert sorted(_categories(rows)) == ["assault", "rescue"]


def test_garbled_fire_dispatcher_read_is_kept_but_acknowledgements_are_not():
    rows = [
        (T0, 1, "WC Fire Disp", "Jitters. Sponsor traffic accident. No misery. At the 1805th Avenue in the East Evergreen Parkway."),
        (T0 + timedelta(minutes=5), 1, "WC Fire Disp", "Please show me en route to the commercial fire in Cornelius."),
        (T0 + timedelta(minutes=6), 1, "WC Fire Disp", "I'm sorry I come with a recall on brush fire."),
    ]
    assert _categories(rows) == ["crash"]


def test_chatter_joins_the_incident_its_unit_belongs_to():
    rows = [
        (T0, 1, "WC Fire Disp", "Engine 8 and AMR 110 respond to commercial fire at 2220 southwest lafayette road. Cross streets are Crescent drive and Golf road."),
        (T0 + timedelta(minutes=5), 1, "WC OPS 35", "Engine 8, you are on the commercial fire, show us en route."),
    ]
    incidents = extract(rows)
    assert len(incidents) == 1 and len(incidents[0].calls) == 2


def test_training_talkgroups_never_make_incidents():
    rows = [
        (T0, 1, "WC Fire Train", "Fire comm calling task force on a residential fire at 1200 southwest main street, engine 6 respond."),
        (T0, 1, "CCOM FD Train 1", "Okay, let's go ahead and upgrade this to an entrapment. Engine 4 respond to 4000 south oak street."),
    ]
    assert extract(rows) == []


def test_computer_crashes_are_not_traffic_crashes():
    for text in ("our CAD crashed", "we hold off on site as opposed to log back in after a CAD crash", "our MDT crashed again", "the app crashed"):
        assert classify(normalise(text))[0] == "other", text
    assert classify(normalise("two vehicle crash on 217"))[0] == "crash"


def test_cancelled_and_cleared_on_fire_is_a_disposition_not_a_fire():
    for text in ("107, it is canceled on fire", "cancel on fire", "cleared on fire"):
        assert classify(normalise(text))[0] == "other", text
    assert classify(normalise("a tree on fire along the road"))[0] != "other"


def test_in_the_water_needs_a_person_not_a_question_about_holding():
    assert classify(normalise("Can you still hold in the water?"))[0] == "other"
    assert classify(normalise("one male in the water near the boat ramp"))[0] == "water_rescue"


def test_extrication_as_a_role_and_figurative_trapped_are_not_rescues():
    for text in ("you're going to be my extrication group", "a command from extrication, patient is extricated",
                 "the fire in the wood stove feels like it's trapped", "I don't know why you guys are trapped"):
        assert classify(normalise(text))[0] != "rescue", text
    for text in ("one driver trapped in the vehicle", "we need extrication", "neighbors say somebody trapped inside the home", "traffic accident with entrapment"):
        assert classify(normalise(text))[0] == "rescue", text


def test_cancelled_entrapment_is_negated():
    assert classify(normalise("we can go ahead and cancel the entrapment box"))[0] != "rescue"


def test_co_alarm_the_crew_calls_a_malfunction_is_filed_as_an_alarm():
    assert classify(normalise("made contact with the homeowner for the CO alarm. There's no problem at this address. It was a malfunction."))[1] == 1
    assert classify(normalise("carbon monoxide alarm is going off, nobody's feeling any symptoms"))[1] == 1
    assert classify(normalise("carbon monoxide alarm going off, two patients sick and dizzy"))[0] == "carbon_monoxide"


# ── Location extraction: forms found by auditing the dispatches that came out without a place ─────────────────────────

@pytest.mark.parametrize("text, expected", [
    ("respond to traffic accident with injuries at North Adair Street and U Street.", "N Adair St & U St"),
    ("respond to brush fire. At Southeast 82nd Drive in Southeast Jennifer Street.", "SE 82nd Dr & SE Jennifer St"),
    ("respond to a known injury. At Northeast 106th Avenue and Northeast 10th Thorn Drive.", "NE 106th Ave & NE 10th Thorn Dr"),
    ("responding to a traffic accident. It'll be 22400 block of Southwest Hillsborough Highway.", "22400 SW Hillsborough Hwy"),
    ("respond to a medical at 8445 Southwest 10 Rock Street, Unit 114.", "8445 SW 10 Rock St"),
    ("respond to a fire at 606 I Street. Cross streets are 6th Street and 7th Street.", "606 I St"),
    ("We saw the materials incident at 1950. 500 McLaughlin Boulevard.", "500 Mclaughlin Blvd"),
    ("respond to traffic accidents. At southbound I-205 exit 3. Cross streets are x", "I-205 exit 3"),
    ("respond to traffic accidents. At eastbound Sunset, exit 67, Murray.", "US 26 (Sunset Hwy) exit 67"),
    ("miscellaneous fire. It's going to be northbound 217 near exit 6.", "Hwy 217 exit 6"),
    ("southbound I-205, just north of mile post 7.", "I-205 mile post 7"),
])
def test_dispatch_location_forms(text, expected):
    assert call(text).location == expected


def test_update_address_without_a_suffix_is_read_in_a_dispatch():
    c = call("Update address will be 1942 Barbary. This is going to be a smoldering backyard fire. Engine 5")
    assert c.location == "1942 Barbary" and c.key


def test_a_street_after_at_is_a_place_for_a_dispatch_but_not_for_crew_talk():
    assert call("Engine 60, respond to traffic accident, a known injury. At East Main Street and Southeast").location == "E Main St"
    assert call("we were at East Main Street earlier, a traffic accident", tag="WC OPS 34").location is None


def test_cross_streets_are_the_place_when_no_address_was_read():
    c = call("229, code 3 traffic accident. Cross streets are Southwest 172nd Terrace and Southwest 174th Avenue.")
    assert c.location == "SW 172nd Ter & SW 174th Ave" and c.key


def test_no_street_is_not_a_street():
    assert call("Respond to sick person at 9640 Southwest Carriageway. Cross streets are Southwest Singletree Drive and no street.").location == "9640 SW Carriageway"
    assert call("Cross streets are no street and Southwest Lori Way. Engine 5 respond").location is None


def test_hospital_talkgroups_are_recognised_by_what_they_say_not_what_they_are_called():
    from radio_incidents import patient_report_tags
    report = "coming code 1 with a 43 year old male, pulse of 91, ETA ten minutes"
    dispatch = "engine 5 respond to residential fire at 2345 southeast brookwood avenue cross streets are x and y"
    rows = [(T0, 1, "PROV NEWBRG", report)] * 20 + [(T0, 2, "WC Fire Disp", dispatch)] * 20 + [(T0, 3, "RARE", report)] * 5
    assert patient_report_tags(rows) == {"PROV NEWBRG"}                        # too few calls on "RARE" to judge
    assert extract(rows[:20] + [(T0, 1, "PROV NEWBRG", "engine 5 respond to gas leak at 700 north clarendon avenue cross streets are x and y")]) == []


def test_highway_crash_read_twice_is_one_incident_and_not_a_nearby_addressed_crash():
    t0 = datetime(2026, 10, 1, 12, 0)
    rows = [
        (t0, 1, "WC Fire Disp", "Engine 2 and AMR 123 respond to traffic accidents with injuries at East Main Street and Northeast Brooklyn Park Way."),
        (t0 + timedelta(minutes=4), 2, "WC OPS 34", "Rescue 51, you're responding for an unknown injury crash northbound Highway 217, just south of Denny. Three-vehicle rear-end crash."),
        (t0 + timedelta(minutes=6), 2, "WC OPS 34", "Rescue 51, injury crash northbound Highway 217 just south of Denny, airbag deployment."),
    ]
    incs = [i for i in extract(rows, []) if i.severity >= 3]
    assert sorted(len(i.calls) for i in incs) == [1, 2]
    assert any("Brooklyn" in (i.location or "") and len(i.calls) == 1 for i in incs)


def test_street_only_followup_sharing_units_merges_into_addressed_fire():
    """ASR drops the house number and mishears the street name on an on-scene follow-up,
    but names the same engines working the addressed fire minutes earlier."""
    inc = extract(rows_of(
        (0, "WC Fire Disp", "Engine 50 Engine 53 Chief 6 respond to residential fire at 11520 southwest sample place cross streets are oak and pine"),
        (9, "WC OPS 35", "calling the commercial fire residential fire task force on timothy place engine 53 truck 51 and engine 50 on scene working"),
    ))
    assert len(inc) == 1
    assert inc[0].location == "11520 SW Sample Pl"
    assert len(inc[0].calls) == 2
    assert inc[0].status == "on_scene"


def test_merge_nearby_located_combines_corner_property_followup_within_250m():
    """A Fire Marshal page citing the adjacent highway address ~100 m from the main fire merges after geocoding."""
    from radio_incidents import merge_nearby_located
    incs = extract(rows_of(
        (0, "CCOM FD Disp", "Engine 314 Engine 318 respond to commercial fire task force at 42135 southeast maple lane"),
        (10, "CCOM FD 24", "Water Tender 312 respond to commercial fire at 42135 southeast maple lane"),
        (18, "CCOM FD Disp", "Fire marshal requested for commercial fire at 42085 southeast highway 26"),
    ))
    assert len(incs) == 2
    # Place the two incidents ~100 m apart (synthetic test coordinates)
    for i in incs:
        if "Maple" in (i.location or ""):
            i.lat, i.lon = 40.0000, -100.0000
        else:
            i.lat, i.lon = 40.0001, -100.0012
    merged = merge_nearby_located(incs)
    assert len(merged) == 1
    assert merged[0].location == "42135 SE Maple Ln"
    assert len(merged[0].calls) == 3
    assert "Fire marshal" in merged[0].markers
    assert "Task force" in merged[0].markers


def test_merge_nearby_located_keeps_distant_or_medical_incidents_separate():
    from radio_incidents import merge_nearby_located
    incs = extract(rows_of(
        (0, "CCOM FD Disp", "Engine 10 respond to commercial fire at 100 northeast oak street"),
        (10, "CCOM FD Disp", "Engine 20 respond to commercial fire at 900 northeast pine street"),
    ))
    assert len(incs) == 2
    incs[0].lat, incs[0].lon = 40.0000, -100.0000
    incs[1].lat, incs[1].lon = 40.0100, -100.0000  # ~1.1 km apart
    assert len(merge_nearby_located(incs)) == 2

    meds = extract(rows_of(
        (0, "WC Fire Disp", "Engine 1 respond to unconscious person at 100 northeast oak street"),
        (10, "WC Fire Disp", "Engine 2 respond to difficulty breathing at 105 northeast oak street"),
    ))
    assert len(meds) == 2
    meds[0].lat, meds[0].lon = 40.0000, -100.0000
    meds[1].lat, meds[1].lon = 40.0002, -100.0000  # 22 m apart, medical should not auto-merge
    assert len(merge_nearby_located(meds)) == 2
