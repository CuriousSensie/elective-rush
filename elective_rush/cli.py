"""Command-line interface for submission and reproducible exports."""

import argparse
import json
import sys
from math import isfinite
from pathlib import Path

from .benchmark import benchmark
from .model import Settings, Timetable
from .outcomes import allocation_experiments
from .simulator import compare, scenario


def options(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--preset", choices=("semester", "domino"), default="semester")
    parser.add_argument("--students", type=int, default=372)
    parser.add_argument("--seed", type=int, default=251)
    parser.add_argument("--demand", choices=("even", "skewed", "adverse"), default="skewed")
    parser.add_argument("--policy", choices=("fcfs", "cgpa", "band"), default="fcfs")
    parser.add_argument("--queue", choices=("heap", "sorted", "unsorted"), default="heap")
    parser.add_argument("--drop-rate", type=int, choices=(0, 10, 25, 40), default=10)
    parser.add_argument("--domino", action=argparse.BooleanOptionalAction, default=None)
    parser.add_argument("--cutoff-week", type=int, default=9)
    parser.add_argument("--timetable", type=Path)
    parser.add_argument("--drops", type=Path, help="Override generated drops with a JSON list of student, week, tick records")
    parser.add_argument("--out", type=Path, help="Write the JSON to this file")


def get_settings(args: argparse.Namespace) -> Settings:
    return Settings.model_validate({
        "preset": args.preset, "students": args.students, "seed": args.seed, "demand": args.demand,
        "policy": args.policy, "queue": args.queue, "drop_rate": args.drop_rate,
        "domino": args.domino if args.domino is not None else args.preset == "domino",
        "cutoff_week": args.cutoff_week,
        "timetable": Timetable.model_validate_json(args.timetable.read_text(encoding="utf-8")) if args.timetable else None,
        "drop_events": json.loads(args.drops.read_text(encoding="utf-8")) if args.drops else None,
    })


def write_json(document: object, path: Path | None) -> None:
    serialized = json.dumps(document, indent=2) + "\n"
    if path:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(serialized, encoding="utf-8")
    else:
        sys.stdout.write(serialized)


def main() -> None:
    parser = argparse.ArgumentParser(prog="elective-rush")
    commands = parser.add_subparsers(dest="command", required=True)
    options(commands.add_parser("simulate", help="Run a scenario and export its event log"))
    options(commands.add_parser("compare", help="Compare all three policies on the same cohort"))
    timing = commands.add_parser("benchmark", help="Measure queue runtime in isolated subprocesses")
    timing.add_argument("--preset", choices=("quick", "full"), default="quick")
    timing.add_argument("--out", type=Path, default=Path("reports/full"))
    timing.add_argument("--timeout", type=float, default=30, help="Deadline for all repetitions in one case")
    timing.add_argument("--size", action="append", type=int, help="Repeat to select multiple sizes")
    timing.add_argument("--resume", action="store_true")
    allocation = commands.add_parser("outcomes", help="Run the synthetic allocation experiment matrix")
    allocation.add_argument("--out", type=Path, default=Path("reports"))
    allocation.add_argument("--timetable", type=Path)
    charts = commands.add_parser("plot", help="Generate figures from recorded benchmark data")
    charts.add_argument("--benchmarks", type=Path, default=Path("reports/full/benchmarks.json"))
    charts.add_argument("--outcomes", type=Path, default=Path("reports/allocation-outcomes.json"))
    charts.add_argument("--out", type=Path, default=Path("reports/figures"))
    args = parser.parse_args()
    try:
        if args.command == "simulate":
            write_json(scenario(get_settings(args)), args.out)
        elif args.command == "compare":
            write_json(compare(get_settings(args)), args.out)
        elif args.command == "benchmark":
            if not isfinite(args.timeout) or args.timeout <= 0 or (args.size and min(args.size) < 1):
                parser.error("timeout and sizes must be positive")
            benchmark(args.out, args.preset == "full", args.timeout, args.size, args.resume)
        elif args.command == "outcomes":
            timetable = Timetable.model_validate_json(args.timetable.read_text(encoding="utf-8")) if args.timetable else None
            allocation_experiments(args.out, timetable)
        else:
            from .figures import allocation_figure, queue_figures

            measured = json.loads(args.benchmarks.read_text(encoding="utf-8"))
            outcomes = json.loads(args.outcomes.read_text(encoding="utf-8"))
            queue_figures(measured, args.out)
            allocation_figure(outcomes["rows"], args.out)
    except (ValueError, OSError) as error:
        parser.exit(2, f"elective-rush: {error}\n")


if __name__ == "__main__":
    main()
