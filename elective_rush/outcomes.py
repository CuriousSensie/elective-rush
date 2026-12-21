"""Allocation experiment matrix kept distinct from queue timing."""

import csv
import json
from pathlib import Path
from typing import TypedDict

from .model import Demand, DropRate, Policy, Settings, Timetable
from .simulator import POLICIES, scenario

DEMAND_PROFILES: tuple[Demand, ...] = ("even", "skewed", "adverse")
DROP_RATES: tuple[DropRate, ...] = (10, 25, 40)


class OutcomeRow(TypedDict):
    demand: Demand
    drop_rate: int
    domino: bool
    policy: Policy
    seed: int
    students: int
    seated: int
    unseated: int
    withdrawn: int
    scheduled_drops: int
    first_choice: int
    first_choice_share: float
    longest_chain: int
    mean_chain: float
    timetable_version: str
    verified_timetable: bool


def allocation_experiments(directory: Path, timetable: Timetable | None = None) -> list[OutcomeRow]:
    rows: list[OutcomeRow] = []
    for demand in DEMAND_PROFILES:
        for rate in DROP_RATES:
            for domino in (False, True):
                for policy in POLICIES:
                    settings = Settings(demand=demand, drop_rate=rate, domino=domino,
                                        policy=policy, timetable=timetable)
                    result = scenario(settings)
                    metrics = result["metrics"]
                    chains = metrics["chains"]
                    rows.append({
                        "demand": demand, "drop_rate": rate, "domino": domino, "policy": policy,
                        "seed": settings.seed, "students": metrics["total"], "seated": metrics["seated"],
                        "unseated": metrics["unseated"], "withdrawn": metrics["withdrawn"],
                        "scheduled_drops": len(result["drops"]),
                        "first_choice": metrics["first_choice"],
                        "first_choice_share": round(metrics["first_choice"] * 100 / metrics["total"], 2),
                        "longest_chain": max(chains, default=0),
                        "mean_chain": round(sum(chains) / len(chains), 2) if chains else 0,
                        "timetable_version": str(result["timetable"]["version"]),
                        "verified_timetable": result["timetable"]["verified"] is True,
                    })
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "allocation-outcomes.json").write_text(
        json.dumps({"schema_version": 1, "rows": rows}, indent=2) + "\n", encoding="utf-8",
    )
    with (directory / "allocation-outcomes.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    return rows
