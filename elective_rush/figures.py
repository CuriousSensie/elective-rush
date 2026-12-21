"""Publication-ready figures built directly from exported measurements."""

from pathlib import Path

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt
from matplotlib.axes import Axes
from matplotlib.figure import Figure

from .benchmark import BenchmarkExport
from .outcomes import OutcomeRow

COLORS = {"unsorted": "#a54d18", "sorted": "#6b4cb1", "heap": "#067566"}
LABELS = {"unsorted": "Unsorted array", "sorted": "Sorted array", "heap": "Binary heap"}
POLICIES = {"fcfs": "#207669", "cgpa": "#6753a8", "band": "#b65b28"}
POLICY_NAMES = {"fcfs": "FCFS", "cgpa": "CGPA first", "band": "CGPA bands"}


def _save(figure: Figure, output: Path, name: str) -> None:
    for extension in ("pdf", "png"):
        figure.savefig(output / f"{name}.{extension}", dpi=200, bbox_inches="tight", facecolor="white")
    plt.close(figure)


def _style(axis: Axes) -> None:
    axis.spines[["top", "right"]].set_visible(False)
    axis.spines[["left", "bottom"]].set_color("#afb7c7")
    axis.grid(True, alpha=.25, linewidth=.6)
    axis.set_axisbelow(True)


def queue_figures(data: BenchmarkExport, output: Path) -> None:
    output.mkdir(parents=True, exist_ok=True)
    rows = data["rows"]
    metadata = data["metadata"]
    with plt.rc_context({"font.family": "DejaVu Sans", "font.size": 9, "text.color": "#1b2a44"}):
        figure, axes = plt.subplots(2, 3, figsize=(12, 6.4), layout="constrained")
        figure.suptitle("Elective Rush  |  Priority queue runtime", fontsize=19, fontweight="bold", x=.02, ha="left")
        for axis, (workload, label) in zip(axes.flat, (
            ("build", "Build"), ("insert", "Insert into an empty queue"), ("extract", "Drain a prebuilt queue"),
            ("80/20", "80% insert / 20% extract"), ("50/50", "50% insert / 50% extract"),
            ("20/80", "20% insert / 80% extract"),
        ), strict=True):
            _style(axis)
            axis.set_title(label, loc="left", fontweight="bold")
            axis.set_xscale("log")
            axis.set_yscale("log")
            axis.set_xlabel("Initial size / operation count")
            axis.set_ylabel("Median elapsed (ms)")
            for queue, color in COLORS.items():
                selection = sorted(
                    (row for row in rows if row["queue"] == queue and row["pattern"] == "random"
                     and row["workload"] == workload and row["median_ns"] is not None),
                    key=lambda row: row["size"],
                )
                if selection:
                    axis.plot([row["size"] for row in selection], [row["median_ns"] / 1e6 for row in selection],
                              label=LABELS[queue], color=color, marker="o", markersize=3.4)
            if workload == "build":
                axis.legend(frameon=False, fontsize=8)
        figure.supxlabel(
            f"Random priorities  /  seed {metadata['seed']}  /  {metadata['repetitions']} repetitions  /  "
            f"Python {metadata['python']}  /  cases exceeding {metadata['timeout_seconds']:g}s are omitted",
            fontsize=9,
        )
        _save(figure, output, "queue-runtime")

        figure, axes = plt.subplots(1, 2, figsize=(11.5, 4.7), layout="constrained")
        figure.suptitle("Input order and stress-test behavior", fontsize=17, fontweight="bold")
        cases = [row for row in rows if row["workload"] == "insert"]
        largest = max((row["size"] for row in cases), default=0)
        axis = axes[0]
        _style(axis)
        axis.set_title(f"Insert {largest:,} items", loc="left", fontweight="bold")
        axis.set_yscale("log")
        axis.set_ylabel("Median elapsed (ms)")
        patterns = ("random", "ascending", "descending", "tie-heavy")
        x = list(range(len(patterns)))
        axis.set_xticks(x, patterns, rotation=18)
        for index, (queue, color) in enumerate(COLORS.items()):
            values = {row["pattern"]: row["median_ns"] / 1e6 for row in cases
                      if row["queue"] == queue and row["median_ns"] is not None and row["size"] == largest}
            positions = [position for position, pattern in enumerate(patterns) if pattern in values]
            axis.bar([position + (index - 1) * .22 for position in positions],
                     [values[patterns[position]] for position in positions], width=.21,
                     color=color, label=LABELS[queue])
        axis.legend(frameon=False, fontsize=8)
        axis = axes[1]
        _style(axis)
        axis.set_title("100,000 operations · random priorities", loc="left", fontweight="bold")
        axis.set_yscale("log")
        axis.set_ylabel("Median elapsed (ms)")
        for index, (queue, color) in enumerate(COLORS.items()):
            row = next((row for row in rows if row["queue"] == queue and row["workload"] == "stress"
                        and row["pattern"] == "random"), None)
            if row and row["median_ns"] is not None:
                axis.bar(index, row["median_ns"] / 1e6, width=.48, color=color)
            elif row:
                axis.text(index, .05, "Timeout", ha="center", transform=axis.get_xaxis_transform())
        axis.set_xticks(range(len(COLORS)), LABELS.values())
        _save(figure, output, "input-order-and-stress")


def allocation_figure(rows: list[OutcomeRow], output: Path) -> None:
    output.mkdir(parents=True, exist_ok=True)
    with plt.rc_context({"font.family": "DejaVu Sans", "font.size": 9, "text.color": "#1b2a44"}):
        figure, axes = plt.subplots(2, 3, figsize=(12, 6.0), sharey="col", layout="constrained")
        figure.suptitle("Allocation outcomes under synthetic demand", fontsize=18, fontweight="bold")
        for column, demand in enumerate(("even", "skewed", "adverse")):
            for row_index, mode in enumerate((False, True)):
                axis = axes[row_index, column]
                _style(axis)
                axis.set_title(f"{demand.title()} · {'domino' if mode else 'baseline'}", loc="left", fontweight="bold")
                axis.set_xticks((10, 25, 40), ("10%", "25%", "40%"))
                axis.set_ylabel("First choice (% of cohort)")
                axis.set_xlabel("Scheduled drop rate")
                for policy, color in POLICIES.items():
                    selected = [row for row in rows if row["demand"] == demand and row["domino"] == mode and row["policy"] == policy]
                    selected.sort(key=lambda row: row["drop_rate"])
                    axis.plot([row["drop_rate"] for row in selected], [row["first_choice_share"] for row in selected],
                              color=color, marker="o", markersize=3.5, label=POLICY_NAMES[policy])
                if column == 0 and row_index == 0:
                    axis.legend(frameon=False, fontsize=8)
        _save(figure, output, "allocation-outcomes")

        figure, axes = plt.subplots(1, 2, figsize=(10.5, 4.0), layout="constrained")
        figure.suptitle("Final unseated students and drop chains", fontsize=17, fontweight="bold")
        _style(axes[0])
        _style(axes[1])
        for axis, field, title in zip(axes, ("unseated", "longest_chain"),
                                      ("Unseated students", "Longest chain (moves)"), strict=True):
            axis.set_title(title, loc="left", fontweight="bold")
            axis.set_xticks((10, 25, 40), ("10%", "25%", "40%"))
            axis.set_xlabel("Scheduled drop rate")
            for demand, color in zip(("even", "skewed", "adverse"), POLICIES.values(), strict=True):
                selected = [row for row in rows if row["demand"] == demand and row["domino"] and row["policy"] == "fcfs"]
                selected.sort(key=lambda row: row["drop_rate"])
                axis.plot([row["drop_rate"] for row in selected], [row[field] for row in selected],
                          color=color, marker="o", label=demand.title())
        axes[0].legend(frameon=False)
        figure.supxlabel("FCFS with domino upgrades  /  seed 251  /  372 synthetic students", fontsize=9)
        _save(figure, output, "waitlists-and-chains")
