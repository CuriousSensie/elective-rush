"""Validated contracts and deterministic scenario generation."""

from pathlib import Path
from random import Random
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Policy = Literal["fcfs", "cgpa", "band"]
DropRate = Literal[0, 10, 25, 40]
QueueName = Literal["heap", "sorted", "unsorted"]
Demand = Literal["even", "skewed", "adverse"]
ROSTER = ("VAR", "RL", "QC", "LLM-A", "LLM-B", "LLM-C")
TIME = r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$"


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Slot(StrictModel):
    day: Literal["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    start: str = Field(pattern=TIME)
    end: str = Field(pattern=TIME)

    @model_validator(mode="after")
    def check_range(self) -> "Slot":
        if self.start >= self.end:
            raise ValueError("Slot start must precede its end")
        return self

    def overlaps(self, other: "Slot") -> bool:
        return self.day == other.day and self.start < other.end and other.start < self.end


class Offering(StrictModel):
    id: str = Field(min_length=1, max_length=20)
    title: str = Field(min_length=1, max_length=90)
    group: str = Field(min_length=1, max_length=30)
    capacity: int = Field(default=50, ge=1, le=50)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    slots: tuple[Slot, ...] = Field(min_length=1, max_length=14)


class Timetable(StrictModel):
    source: str = Field(min_length=1, max_length=300)
    version: str = Field(min_length=1, max_length=50)
    verified: bool = False
    offerings: tuple[Offering, ...] = Field(min_length=3, max_length=6)

    @model_validator(mode="after")
    def unique_ids(self) -> "Timetable":
        if len({course.id for course in self.offerings}) != len(self.offerings):
            raise ValueError("Offering IDs must be unique")
        return self


class Student(StrictModel):
    id: int = Field(ge=1)
    choices: tuple[str, str, str]
    arrival: int = Field(ge=0)
    cgpa: int = Field(ge=0, le=400)
    eligible: frozenset[str]
    busy: tuple[Slot, ...] = ()

    @model_validator(mode="after")
    def unique_choices(self) -> "Student":
        if len(set(self.choices)) != 3:
            raise ValueError("Each student must rank three distinct choices")
        return self


class Drop(StrictModel):
    student: int = Field(ge=1)
    week: int = Field(ge=1, le=30)
    tick: int = Field(default=0, ge=0)


class Settings(StrictModel):
    preset: Literal["semester", "domino"] = "semester"
    students: int = Field(default=372, ge=3, le=2000)
    seed: int = Field(default=251, ge=0, le=2**32 - 1)
    demand: Demand = "skewed"
    policy: Policy = "fcfs"
    queue: QueueName = "heap"
    drop_rate: DropRate = 10
    domino: bool = False
    cutoff_week: int = Field(default=9, ge=2, le=30)
    timetable: Timetable | None = None
    drop_events: tuple[Drop, ...] | None = Field(default=None, max_length=2000)


def load_demo_timetable() -> Timetable:
    return Timetable.model_validate_json(
        Path(__file__).with_name("demo-timetable.json").read_text(encoding="utf-8")
    )


def validate_semester_timetable(timetable: Timetable) -> None:
    if {course.id for course in timetable.offerings} != set(ROSTER):
        raise ValueError("Semester timetable must contain VAR, RL, QC, LLM-A, LLM-B and LLM-C")
    if any(course.capacity != 50 for course in timetable.offerings):
        raise ValueError("Every semester offering must have exactly 50 seats")


def make_students(settings: Settings, timetable: Timetable) -> list[Student]:
    random = Random(settings.seed)
    by_id = {course.id: course for course in timetable.offerings}
    weights = dict(zip(ROSTER, (12, 22, 10, 32, 16, 8), strict=True))
    students: list[Student] = []
    for identifier in range(1, settings.students + 1):
        pool = list(ROSTER)
        chosen: list[str] = []
        for rank in range(3):
            if settings.demand == "adverse" and rank == 0 and identifier % 10 != 0:
                selection = "LLM-A"
            elif settings.demand == "even":
                selection = random.choice(pool)
            else:
                selection = random.choices(pool, weights=[weights[item] for item in pool])[0]
            chosen.append(selection)
            pool.remove(selection)
        busy = (random.choice(by_id[random.choice(chosen)].slots),) if random.random() < .12 else ()
        students.append(Student(
            id=identifier, choices=(chosen[0], chosen[1], chosen[2]),
            arrival=random.randrange(max(2, settings.students // 2)),
            cgpa=random.randint(200, 400),
            eligible=frozenset(course for course in chosen if random.random() >= .07), busy=busy,
        ))
    return students


def domino_fixture() -> tuple[Timetable, list[Student], list[Drop]]:
    demo = load_demo_timetable()
    timetable = Timetable(
        source="Hand-traced three-offering fixture", version="trace-1",
        offerings=tuple(course.model_copy(update={"capacity": 1}) for course in demo.offerings[:3]),
    )
    rows = [
        (1, ("VAR", "RL", "QC")),
        (2, ("VAR", "RL", "QC")),
        (3, ("RL", "QC", "VAR")),
        (4, ("QC", "RL", "VAR")),
    ]
    students = [
        Student(id=identifier, choices=choices, arrival=identifier,
                cgpa=400 - 15 * identifier, eligible=frozenset(choices))
        for identifier, choices in rows
    ]
    return timetable, students, [Drop(student=1, week=3)]
