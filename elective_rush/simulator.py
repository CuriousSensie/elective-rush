"""One allocation engine shared by the CLI and web application."""

from dataclasses import dataclass
from random import Random
from typing import Literal, NotRequired, TypedDict

from .model import (
    Drop, Policy, Settings, Student, Timetable, domino_fixture, load_demo_timetable,
    make_students, validate_semester_timetable,
)
from .queues import Item, Key, QUEUES, Queue

Kind = Literal["assign", "upgrade", "drop", "skip", "ignored"]
Reason = Literal["prerequisite", "clash", "already-seated", "withdrawn", "cutoff", "no-seat"]


@dataclass(frozen=True, slots=True)
class Request:
    student: int
    offering: str
    rank: int


class EligibleRequest(TypedDict):
    student: int
    rank: int
    seated_in: str | None


class Event(TypedDict):
    kind: Kind
    student: int
    offering: str | None
    previous: str | None
    rank: int | None
    week: int
    chain: int | None
    reason: Reason | None
    eligible_queue: NotRequired[list[EligibleRequest]]


class Metrics(TypedDict):
    total: int
    seated: int
    unseated: int
    withdrawn: int
    first_choice: int
    chains: list[int]


class AllocationResult(TypedDict):
    events: list[Event]
    allocations: dict[str, list[int]]
    waitlists: dict[str, list[int]]
    withdrawn: list[int]
    metrics: Metrics


class SimulationResult(AllocationResult):
    schema_version: Literal[1]
    settings: dict[str, object]
    timetable: dict[str, object]
    students: list[dict[str, object]]
    drops: list[dict[str, object]]


class PolicyMetrics(TypedDict):
    policy: Policy
    metrics: Metrics


class ComparisonResult(TypedDict):
    schema_version: Literal[1]
    policies: list[PolicyMetrics]


POLICIES: tuple[Policy, ...] = ("fcfs", "cgpa", "band")


def priority(student: Student, policy: Policy) -> Key:
    if policy == "cgpa":
        return (-student.cgpa, student.arrival, student.id)
    if policy == "band":
        band = sum(student.cgpa >= boundary for boundary in (250, 300, 350))
        return (-band, student.arrival, student.id)
    return (student.arrival, student.id)


class Simulator:
    def __init__(self, timetable: Timetable, students: list[Student], settings: Settings) -> None:
        self.students = {student.id: student for student in students}
        if len(self.students) != len(students):
            raise ValueError("Student IDs must be unique")
        self.courses = {course.id: course for course in timetable.offerings}
        self.settings = settings
        self.seats: dict[str, set[int]] = {course: set() for course in self.courses}
        self.assigned: dict[int, Request] = {}
        self.withdrawn: set[int] = set()
        self.events: list[Event] = []
        self.chains: list[int] = []
        self.week = 0
        self.chain: int | None = None
        pending: dict[str, list[Item[Request]]] = {course: [] for course in self.courses}
        for student in students:
            if not set(student.choices) <= self.courses.keys():
                raise ValueError(f"Student {student.id} ranks an unknown offering")
            key = priority(student, settings.policy)
            for rank, course in enumerate(student.choices, start=1):
                pending[course].append(Item((*key, rank), Request(student.id, course, rank)))
        factory = QUEUES[settings.queue]
        self.queues: dict[str, Queue[Request]] = {
            course: factory(items) for course, items in pending.items()
        }
        self.pending = pending

    def _log(self, kind: Kind, student: int, offering: str | None = None,
             previous: str | None = None, rank: int | None = None,
             reason: Reason | None = None) -> None:
        self.events.append(Event(
            kind=kind, student=student, offering=offering, previous=previous, rank=rank,
            week=self.week, chain=self.chain, reason=reason,
        ))

    def _rejection(self, request: Request) -> Reason | None:
        student = self.students[request.student]
        if student.id in self.withdrawn:
            return "withdrawn"
        assigned = self.assigned.get(student.id)
        if assigned and (not self.settings.domino or request.rank >= assigned.rank):
            return "already-seated"
        if request.offering not in student.eligible:
            return "prerequisite"
        if any(slot.overlaps(busy) for slot in self.courses[request.offering].slots for busy in student.busy):
            return "clash"
        return None

    def _front(self, course: str) -> Item[Request] | None:
        queue = self.queues[course]
        while queue:
            item = queue.peek()
            reason = self._rejection(item.value)
            if reason is None:
                return item
            queue.extract()
            self._log("skip", item.value.student, course, rank=item.value.rank, reason=reason)
        return None

    def _seat(self, request: Request) -> str | None:
        previous = self.assigned.get(request.student)
        if previous:
            self.seats[previous.offering].remove(request.student)
        self.seats[request.offering].add(request.student)
        self.assigned[request.student] = request
        prior_course = previous.offering if previous else None
        self._log("upgrade" if previous else "assign", request.student,
                  request.offering, prior_course, request.rank)
        return prior_course

    def register(self) -> None:
        # This merges the current fronts of queues with open seats. A student
        # precedes anyone with a worse policy key, and their best open choice wins.
        while True:
            best: Item[Request] | None = None
            for course, enrolled in self.seats.items():
                if len(enrolled) >= self.courses[course].capacity:
                    continue
                front = self._front(course)
                if front is not None and (best is None or front.key < best.key):
                    best = front
            if best is None:
                return
            self._seat(self.queues[best.value.offering].extract().value)

    def apply_drops(self, drops: list[Drop]) -> None:
        for drop in sorted(drops, key=lambda entry: (entry.week, entry.tick, entry.student)):
            self.week = drop.week
            current = self.assigned.pop(drop.student, None)
            if current is None:
                self._log("ignored", drop.student, reason="no-seat")
                continue
            vacancy = current.offering
            self.withdrawn.add(drop.student)
            self.seats[vacancy].remove(drop.student)
            self.chain = len(self.chains) + 1
            self._log("drop", drop.student, vacancy, rank=current.rank)
            length = 0
            if drop.week < self.settings.cutoff_week:
                while vacancy is not None and self._front(vacancy) is not None:
                    incoming = self.queues[vacancy].extract().value
                    evidence: list[EligibleRequest] | None = None
                    if self.settings.preset == "domino":
                        evidence = self._eligible_queue(vacancy)
                    vacancy = self._seat(incoming)
                    if evidence is not None:
                        self.events[-1]["eligible_queue"] = evidence
                    length += 1
            else:
                self._log("ignored", drop.student, vacancy, reason="cutoff")
            self.chains.append(length)
            self.chain = None

    def _eligible_queue(self, course: str) -> list[EligibleRequest]:
        eligible: list[EligibleRequest] = []
        for item in sorted(self.pending[course], key=lambda entry: entry.key):
            request = item.value
            if self._rejection(request) is not None:
                continue
            assignment = self.assigned.get(request.student)
            eligible.append({
                "student": request.student,
                "rank": request.rank,
                "seated_in": assignment.offering if assignment else None,
            })
        return eligible

    def result(self) -> AllocationResult:
        waitlists = {
            course: [item.value.student for item in sorted(items, key=lambda item: item.key)
                     if self._rejection(item.value) is None]
            for course, items in self.pending.items()
        }
        return {
            "events": self.events,
            "allocations": {course: sorted(students) for course, students in self.seats.items()},
            "waitlists": waitlists,
            "withdrawn": sorted(self.withdrawn),
            "metrics": {
                "total": len(self.students),
                "seated": len(self.assigned),
                "unseated": len(self.students) - len(self.assigned) - len(self.withdrawn),
                "withdrawn": len(self.withdrawn),
                "first_choice": sum(request.rank == 1 for request in self.assigned.values()),
                "chains": self.chains,
            },
        }


def scenario(settings: Settings) -> SimulationResult:
    if settings.preset == "domino":
        if settings.timetable is not None or settings.drop_events is not None:
            raise ValueError("The domino preset uses its own timetable and drop event")
        timetable, students, drops = domino_fixture()
    else:
        timetable = settings.timetable or load_demo_timetable()
        validate_semester_timetable(timetable)
        students = make_students(settings, timetable)
        drops = []
    engine = Simulator(timetable, students, settings)
    engine.register()
    if settings.drop_events is not None:
        if any(drop.student not in engine.students for drop in settings.drop_events):
            raise ValueError("A drop event references an unknown student")
        drops = list(settings.drop_events)
    elif settings.preset == "semester":
        # Keep the scheduled students fixed across policies by sampling the
        # FCFS registration cohort. A scheduled student may have no seat under
        # another policy. The trace records that outcome explicitly.
        if settings.policy == "fcfs":
            reference = engine.assigned
        else:
            baseline = Simulator(timetable, students, settings.model_copy(update={"policy": "fcfs"}))
            baseline.register()
            reference = baseline.assigned
        rng = Random(settings.seed ^ 0xD09)
        count = len(reference) * settings.drop_rate // 100
        sample = rng.sample(sorted(reference), count)
        drops = [Drop(student=student, week=rng.randrange(2, settings.cutoff_week)
                      if settings.cutoff_week > 2 else 1, tick=index)
                 for index, student in enumerate(sample)]
    engine.apply_drops(drops)
    return {
        "schema_version": 1,
        "settings": settings.model_dump(mode="json", exclude={"timetable", "drop_events"}),
        "timetable": timetable.model_dump(mode="json"),
        "students": [student.model_dump(mode="json", exclude={"eligible"}) |
                     {"eligible": sorted(student.eligible)} for student in students],
        "drops": [drop.model_dump(mode="json") for drop in drops],
        **engine.result(),
    }


def compare(settings: Settings) -> ComparisonResult:
    return {
        "schema_version": 1,
        "policies": [
            {"policy": policy, "metrics": scenario(settings.model_copy(update={"policy": policy}))["metrics"]}
            for policy in POLICIES
        ],
    }
