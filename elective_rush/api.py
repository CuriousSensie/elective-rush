"""Local FastAPI service used by the presentation app."""

import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, RedirectResponse

from .model import Settings, Timetable, load_demo_timetable
from .queue_lab import Frame, QueueLabInput, trace
from .simulator import ComparisonResult, SimulationResult, compare, scenario

app = FastAPI(title="Elective Rush", version="1.0.0")
REPORTS = Path(os.environ.get("RUSH_REPORT_DIR", Path(__file__).resolve().parent.parent / "reports"))
ARTIFACTS = {
    "benchmarks.csv": "full/benchmarks.csv",
    "benchmarks.json": "full/benchmarks.json",
    "allocation-outcomes.csv": "allocation-outcomes.csv",
    "queue-runtime.pdf": "figures/queue-runtime.pdf",
    "allocation-outcomes.pdf": "figures/allocation-outcomes.pdf",
    "input-order-and-stress.pdf": "figures/input-order-and-stress.pdf",
    "waitlists-and-chains.pdf": "figures/waitlists-and-chains.pdf",
    "report.md": "REPORT.md",
}


@app.get("/", include_in_schema=False)
def root() -> RedirectResponse:
    return RedirectResponse("/docs")


@app.get("/health", include_in_schema=False)
@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ready"}


@app.get("/api/timetable")
def timetable() -> Timetable:
    return load_demo_timetable()


@app.get("/api/artifacts/{name}")
def artifact(name: str) -> FileResponse:
    relative_path = ARTIFACTS.get(name)
    if relative_path is None or not (path := REPORTS / relative_path).is_file():
        raise HTTPException(status_code=404, detail="The requested report artifact is unavailable")
    return FileResponse(path, filename=name)


@app.post("/api/simulate")
def simulate(settings: Settings) -> SimulationResult:
    try:
        return scenario(settings)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/api/compare")
def compare_policies(settings: Settings) -> ComparisonResult:
    try:
        return compare(settings)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/api/queue-trace")
def queue_trace(data: QueueLabInput) -> list[Frame]:
    try:
        return trace(data)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
