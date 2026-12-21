"""Reproducible queue workloads with per-case isolation and deadlines."""

import csv
import json
import platform
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from random import Random
from statistics import median
from time import perf_counter_ns
from typing import Literal, Sequence, TypedDict

from .queues import Item, QUEUES

SIZES = (100, 500, 1000, 5000, 10000, 50000)
PATTERNS = ("random", "ascending", "descending", "tie-heavy")
WORKLOADS = ("build", "insert", "extract", "80/20", "50/50", "20/80")
REPETITIONS = 7
SEED = 251


class BenchmarkMetadata(TypedDict):
    schema_version: int
    seed: int
    repetitions: int
    timeout_seconds: float
    python: str
    platform: str
    cpu: str
    preset: str


class BenchmarkRow(TypedDict):
    queue: str
    size: int
    pattern: str
    workload: str
    status: Literal["complete", "timeout"]
    repetitions: int
    median_ns: int | None
    samples_ns: list[int]


class BenchmarkExport(TypedDict):
    metadata: BenchmarkMetadata
    rows: list[BenchmarkRow]


@dataclass(frozen=True)
class Case:
    queue: str
    size: int
    pattern: str
    workload: str


@dataclass(frozen=True)
class Trace:
    initial: list[Item[int]]
    items: list[Item[int]]
    insert: list[bool]


def make_trace(case: Case) -> Trace:
    random = Random(SEED)
    operations = 100_000 if case.workload == "stress" else case.size
    values = [random.randrange(operations * 3) for _ in range(case.size + operations)]
    if case.pattern == "ascending":
        values.sort()
    elif case.pattern == "descending":
        values.sort(reverse=True)
    elif case.pattern == "tie-heavy":
        values = [value % 5 for value in values]
    items = [Item((value, index), index) for index, value in enumerate(values)]
    if case.workload in ("build", "insert", "extract"):
        return Trace(items[:case.size], [], [])
    ratio = 50 if case.workload == "stress" else int(case.workload.split("/")[0])
    inserts = operations * ratio // 100
    decisions = [True] * inserts + [False] * (operations - inserts)
    random.shuffle(decisions)
    depth = case.size
    for index, insert in enumerate(decisions):
        if not insert and depth == 0:
            replacement = decisions.index(True, index + 1)
            decisions[index], decisions[replacement] = True, False
            insert = True
        depth += 1 if insert else -1
    return Trace(items[:case.size], items[case.size:case.size + inserts], decisions)


def measure(case: Case, trace: Trace) -> int:
    queue_type = QUEUES[case.queue]
    if case.workload == "build":
        start = perf_counter_ns()
        built = queue_type(trace.initial)
        elapsed = perf_counter_ns() - start
        if len(built) != case.size:
            raise AssertionError("Queue build lost items")
        return elapsed
    queue = queue_type(() if case.workload == "insert" else trace.initial)
    if case.workload == "insert":
        start = perf_counter_ns()
        for item in trace.initial:
            queue.insert(item)
        return perf_counter_ns() - start
    if case.workload == "extract":
        start = perf_counter_ns()
        for _ in trace.initial:
            queue.extract()
        return perf_counter_ns() - start
    incoming = iter(trace.items)
    start = perf_counter_ns()
    for insert in trace.insert:
        if insert:
            queue.insert(next(incoming))
        else:
            queue.extract()
    return perf_counter_ns() - start


def cases(full: bool, sizes: Sequence[int] | None = None) -> list[Case]:
    selected = sizes or (SIZES if full else (100, 500, 1000, 5000))
    patterns = PATTERNS if full else ("random", "tie-heavy")
    results = [
        Case(queue, size, pattern, workload)
        for size in selected for pattern in patterns for workload in WORKLOADS for queue in QUEUES
    ]
    results.extend(Case(queue, 500 if full else 100, pattern, "stress")
                   for pattern in (patterns if full else ("random",)) for queue in QUEUES)
    return results


def run_case(case: Case, timeout: float) -> BenchmarkRow:
    command = [sys.executable, "-m", "elective_rush.benchmark", case.queue, str(case.size),
               case.pattern, case.workload]
    status: Literal["complete", "timeout"] = "complete"
    try:
        result = subprocess.run(command, capture_output=True, timeout=timeout, check=True)
        output = result.stdout
    except subprocess.TimeoutExpired as error:
        status = "timeout"
        output = error.stdout or b""
    samples = [int(line) for line in output.splitlines()]
    return {
        "queue": case.queue, "size": case.size, "pattern": case.pattern, "workload": case.workload,
        "status": status, "repetitions": len(samples),
        "median_ns": int(median(samples)) if len(samples) == REPETITIONS else None,
        "samples_ns": samples,
    }


def benchmark(directory: Path, full: bool, timeout: float,
              sizes: Sequence[int] | None = None, resume: bool = False) -> list[BenchmarkRow]:
    directory.mkdir(parents=True, exist_ok=True)
    cpu = platform.processor()
    if not cpu and Path("/proc/cpuinfo").exists():
        cpu = next((line.split(":", 1)[1].strip() for line in
                    Path("/proc/cpuinfo").read_text().splitlines() if line.startswith("model name")), "")
    metadata: BenchmarkMetadata = {
        "schema_version": 1, "seed": SEED, "repetitions": REPETITIONS,
        "timeout_seconds": timeout, "python": platform.python_version(),
        "platform": platform.platform(), "cpu": cpu, "preset": "full" if full else "quick",
    }
    paths = directory / "benchmarks.json", directory / "benchmarks.csv"
    selected = cases(full, sizes)
    rows: list[BenchmarkRow] = []
    if resume and paths[0].exists():
        prior: BenchmarkExport = json.loads(paths[0].read_text(encoding="utf-8"))
        if prior["metadata"] != metadata:
            raise ValueError("Resume requires the same machine, runtime and benchmark settings")
        selected_keys = {(case.queue, case.size, case.pattern, case.workload) for case in selected}
        rows = [row for row in prior["rows"]
                if (row["queue"], row["size"], row["pattern"], row["workload"]) in selected_keys]
    done = {(row["queue"], row["size"], row["pattern"], row["workload"]) for row in rows}
    for case in selected:
        if (case.queue, case.size, case.pattern, case.workload) in done:
            continue
        rows.append(run_case(case, timeout))
        temporary = paths[0].with_suffix(".tmp")
        temporary.write_text(json.dumps({"metadata": metadata, "rows": rows}, separators=(",", ":")),
                             encoding="utf-8")
        temporary.replace(paths[0])
        if len(rows) % 25 == 0:
            print(f"{len(rows)}/{len(selected)} benchmark cases recorded", file=sys.stderr, flush=True)
    with paths[1].open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=[
            "queue", "size", "pattern", "workload", "status", "repetitions", "median_ns", "samples_ns",
        ])
        writer.writeheader()
        writer.writerows(rows)
    return rows


def worker() -> None:
    queue, size, pattern, workload = sys.argv[1:]
    case = Case(queue, int(size), pattern, workload)
    trace = make_trace(case)
    for _ in range(REPETITIONS):
        print(measure(case, trace), flush=True)


if __name__ == "__main__":
    worker()
