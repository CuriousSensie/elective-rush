# Elective Rush

Elective Rush is a CS-251 priority queue lab for SEECS elective registration. The web app replays real allocation events, lets you compare FCFS and CGPA-based policies, and plots measured queue performance. The Python CLI uses the same engine and produces reproducible submission artifacts.

## Run the app

Use Linux, Node.js 22+, and [uv](https://docs.astral.sh/uv/). The recorded experiments use Python 3.15.2. The simulator also supports Python 3.12 and newer.

```bash
uv sync --python 3.15
npm --prefix web ci
./run-dev.sh
```

Open **http://127.0.0.1:3000**. The **Worked example** opens just before a student drops their seat. Select **Drop the seat** and follow each student move and the separate vacancy path. Open **Run details** for the raw replay, course roster, and event log.

Switch to **Full semester** to inspect a larger run, see which ranked choices were available, and compare policies. The board starts at the end of registration, with replay controls and **Jump to next drop** for exploring later events. Click an offering to see its timetable, current occupants, and final waitlist. In **Methodology**, step through the priority queue’s actual array or heap storage and try insertions and extractions.

The local API schema is at **http://127.0.0.1:8000/docs**. Set `RUSH_WEB_PORT` or `RUSH_API_PORT` on the launcher to change either port. For a production-mode local run, start the API, run `npm --prefix web run build`, and then `npm --prefix web run start`. Set `RUSH_API_URL` at build time if the API uses a different port. Set `RUSH_REPORT_DIR` on the API when serving results from another directory.

## Reproduce the experiments

```bash
uv run elective-rush simulate --preset domino --out reports/domino-trace.json
uv run elective-rush compare --demand skewed --drop-rate 25 --domino
uv run elective-rush benchmark --preset quick --out reports/quick
uv run elective-rush benchmark --preset full --out reports/full --timeout 30 --resume
uv run elective-rush outcomes --out reports
uv run elective-rush plot
```

The full sweep runs queue comparisons sequentially and may take several minutes. A 30-second deadline applies to all seven repetitions of a case together. Timed-out cases retain any completed samples and have no median. Use a fresh output directory for an independent rerun. Use `--resume` to continue an interrupted run with the same settings and output directory.

- [Project report](reports/REPORT.md)
- [Queue timings](reports/full/benchmarks.csv) and [allocation outcomes](reports/allocation-outcomes.csv)
- [Runtime figure](reports/figures/queue-runtime.pdf), [input order and stress](reports/figures/input-order-and-stress.pdf), [first-choice outcomes](reports/figures/allocation-outcomes.pdf), and [waitlists and chains](reports/figures/waitlists-and-chains.pdf)
- [Hand-traced replay data](reports/domino-trace.json)

## Timetable and withdrawals

The supplied [demo timetable](elective_rush/demo-timetable.json) uses the proposal's six offerings with illustrative meeting times. Synthetic students are generated from a seed. The university's official schedule is listed on the [SEECS schedule page](https://seecs.nust.edu.pk/downloads/class-schedule/).

Copy the demo JSON structure to import a verified timetable. Keep the offering IDs and 50-seat caps, replace the slot arrays with the verified day and 24-hour start/end times, and record the source and version. Set `verified` only after checking the source. Import from **Scenario settings → Timetable & cutoff** or pass `--timetable path/to/timetable.json` to the CLI.

The default drop rates sample students seated under FCFS at the end of registration, using the same scheduled IDs for all policies. Use `--drops path/to/drops.json` on `simulate` or `compare` to override the generated schedule. The file is a list of records such as `[{"student": 21, "week": 5, "tick": 0}]`. Students without seats produce a logged no-seat outcome. The first week at or after the cutoff allows withdrawals and leaves the resulting vacancies open.

## Verify

```bash
uv run python -m unittest discover -v
npm --prefix web run typecheck
npm --prefix web run build
```
