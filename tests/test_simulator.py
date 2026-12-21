from unittest import TestCase

from pydantic import ValidationError

from elective_rush.model import Drop, Settings, Slot, Student, domino_fixture, load_demo_timetable
from elective_rush.simulator import SimulationResult, Simulator, compare, priority, scenario


class SimulationTests(TestCase):
    def test_hand_traced_domino_and_baseline(self) -> None:
        baseline = scenario(Settings(preset="domino"))
        domino = scenario(Settings(preset="domino", domino=True))
        self.assertEqual(baseline["allocations"], {"VAR": [4], "RL": [2], "QC": [3]})
        self.assertEqual(domino["allocations"], {"VAR": [2], "RL": [3], "QC": [4]})
        self.assertEqual(baseline["metrics"]["chains"], [1])
        self.assertEqual(domino["metrics"]["chains"], [3])
        moves = [(entry["kind"], entry["student"], entry["previous"], entry["offering"])
                 for entry in domino["events"] if entry["chain"] == 1 and entry["kind"] != "skip"]
        self.assertEqual(moves, [
            ("drop", 1, None, "VAR"), ("upgrade", 2, "RL", "VAR"),
            ("upgrade", 3, "QC", "RL"), ("assign", 4, None, "QC"),
        ])
        self.assertEqual(domino["withdrawn"], [1])
        self.assertTrue(all(1 not in waiting for waiting in domino["waitlists"].values()))

    def test_domino_reports_eligible_requests_in_engine_order(self) -> None:
        settings = Settings(preset="domino", domino=True)
        for queue in ("heap", "sorted", "unsorted"):
            result = scenario(settings.model_copy(update={"queue": queue}))
            upgrade = next(event for event in result["events"] if event["kind"] == "upgrade")
            self.assertEqual(upgrade["offering"], "VAR")
            self.assertEqual(upgrade["eligible_queue"], [
                {"student": 2, "rank": 1, "seated_in": "RL"},
                {"student": 4, "rank": 3, "seated_in": None},
            ])

    def test_drop_after_cutoff_keeps_seat_open_and_duplicate_is_ignored(self) -> None:
        timetable, students, _ = domino_fixture()
        engine = Simulator(timetable, students, Settings(preset="domino", domino=True, cutoff_week=3))
        engine.register()
        engine.apply_drops([Drop(student=1, week=3), Drop(student=1, week=4)])
        result = engine.result()
        self.assertEqual(result["allocations"]["VAR"], [])
        self.assertEqual(result["metrics"]["chains"], [0])
        self.assertEqual(result["withdrawn"], [1])
        self.assertEqual([event["reason"] for event in result["events"] if event["kind"] == "ignored"],
                         ["cutoff", "no-seat"])

    def test_overlaps_endpoints_and_proposal_constraints(self) -> None:
        first = Slot(day="Mon", start="09:00", end="10:30")
        self.assertFalse(first.overlaps(Slot(day="Mon", start="10:30", end="12:00")))
        self.assertFalse(first.overlaps(Slot(day="Tue", start="09:30", end="10:00")))
        self.assertTrue(first.overlaps(Slot(day="Mon", start="10:29", end="11:00")))
        with self.assertRaises(ValidationError):
            Slot(day="Tue", start="10:00", end="09:00")
        timetable, students, _ = domino_fixture()
        students[0] = students[0].model_copy(update={"busy": (first,), "eligible": frozenset(("VAR", "QC"))})
        engine = Simulator(timetable, students, Settings(preset="domino"))
        engine.register()
        self.assertEqual(engine.result()["allocations"]["QC"], [1])
        reasons = [event["reason"] for event in engine.events if event["student"] == 1 and event["kind"] == "skip"]
        self.assertIn("clash", reasons)
        self.assertIn("prerequisite", reasons)

    def test_tie_breaker_and_bands(self) -> None:
        base = Student(id=4, choices=("VAR", "RL", "QC"), arrival=5, cgpa=349, eligible=frozenset())
        tied = base.model_copy(update={"id": 5})
        higher_band = base.model_copy(update={"id": 6, "arrival": 12, "cgpa": 350})
        same_band = base.model_copy(update={"id": 6, "arrival": 12, "cgpa": 348})
        for policy in ("fcfs", "cgpa", "band"):
            self.assertLess(priority(base, policy), priority(tied, policy))
        self.assertLess(priority(higher_band, "band"), priority(base, "band"))
        self.assertLess(priority(base, "band"), priority(same_band, "band"))
        self.assertLess(priority(base, "fcfs"), priority(higher_band, "fcfs"))

    def test_engines_agree_and_each_event_preserves_invariants(self) -> None:
        for demand, count, rate in (("even", 320, 10), ("skewed", 372, 25), ("adverse", 560, 40)):
            for policy in ("fcfs", "cgpa", "band"):
                for domino in (False, True):
                    config = Settings.model_validate({
                        "students": count, "demand": demand, "drop_rate": rate, "policy": policy,
                        "domino": domino,
                    })
                    reference = scenario(config)
                    with self.subTest(demand=demand, policy=policy, domino=domino):
                        for queue in ("sorted", "unsorted"):
                            actual = scenario(config.model_copy(update={"queue": queue}))
                            for field in ("events", "allocations", "waitlists", "withdrawn", "metrics", "drops"):
                                self.assertEqual(actual[field], reference[field], field)
                        self.assert_trace(reference)

    def assert_trace(self, result: SimulationResult) -> None:
        seats = {}
        withdrawn = set()
        capacities = {course["id"]: course["capacity"] for course in result["timetable"]["offerings"]}
        courses = {course["id"]: course["slots"] for course in result["timetable"]["offerings"]}
        counts = dict.fromkeys(courses, 0)
        students = {student["id"]: student for student in result["students"]}
        for event in result["events"]:
            student = event["student"]
            course = event["offering"]
            if event["kind"] in ("assign", "upgrade"):
                rank = event["rank"]
                self.assertNotIn(student, withdrawn)
                if event["kind"] == "upgrade":
                    previous, old_rank = seats[student]
                    self.assertEqual(previous, event["previous"])
                    self.assertLess(rank, old_rank)
                    counts[previous] -= 1
                else:
                    self.assertNotIn(student, seats)
                self.assertEqual(students[student]["choices"][rank - 1], course)
                self.assertIn(course, students[student]["eligible"])
                for slot in courses[course]:
                    for busy in students[student]["busy"]:
                        self.assertFalse(Slot.model_validate(slot).overlaps(Slot.model_validate(busy)))
                counts[course] += 1
                self.assertLessEqual(counts[course], capacities[course])
                seats[student] = (course, rank)
            elif event["kind"] == "drop":
                self.assertEqual(seats.pop(student)[0], course)
                counts[course] -= 1
                withdrawn.add(student)
        for course, roster in result["allocations"].items():
            self.assertEqual(roster, sorted(student for student, assigned in seats.items() if assigned[0] == course))
        self.assertEqual(result["withdrawn"], sorted(withdrawn))

    def test_policy_comparison_and_invalid_import(self) -> None:
        settings = Settings()
        result = compare(settings)
        self.assertEqual([row["policy"] for row in result["policies"]], ["fcfs", "cgpa", "band"])
        self.assertEqual(result["policies"][0]["metrics"], scenario(settings)["metrics"])
        timetable = load_demo_timetable()
        modified = timetable.offerings[0].model_copy(update={"capacity": 8})
        wrong = timetable.model_copy(update={"offerings": (modified, *timetable.offerings[1:])})
        with self.assertRaisesRegex(ValueError, "50 seats"):
            scenario(Settings(timetable=wrong))

    def test_explicit_drop_schedule_overrides_generated_rate(self) -> None:
        result = scenario(Settings(students=12, drop_rate=40, drop_events=(Drop(student=1, week=22),)))
        self.assertEqual(result["drops"], [{"student": 1, "week": 22, "tick": 0}])
        self.assertEqual(result["events"][-1]["reason"], "cutoff")
        self.assertEqual(result["withdrawn"], [1])
        with self.assertRaisesRegex(ValueError, "unknown student"):
            scenario(Settings(students=12, drop_events=(Drop(student=13, week=3),)))
