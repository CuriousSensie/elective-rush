"use client";

import { CircleAlert, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import Board from "./board";
import { DEFAULT_SETTINGS, type Comparison, type Settings, type Simulation } from "./contracts";
import { BenchmarkPage, ComparisonPanel, MethodologyPage } from "./research";
import ScenarioSettings from "./settings";

const TABS = [
  { id: "simulator", label: "Simulator", title: "Seat allocation" },
  { id: "benchmarks", label: "Benchmarks", title: "Queue benchmarks" },
  { id: "methodology", label: "Methodology", title: "Methodology" },
] as const;
type Tab = typeof TABS[number]["id"];
type SavedView = { run: Simulation; values: Settings; cursor: number; speed: number; compare: Comparison | undefined };
const WALKTHROUGH_SETTINGS: Settings = { ...DEFAULT_SETTINGS, preset: "domino", domino: true };

async function post<Result>(path: string, settings: Settings, signal?: AbortSignal): Promise<Result> {
  const response = await fetch(`/engine/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings), signal,
  });
  if (!response.ok) {
    if (response.status === 422) {
      const error = await response.json() as { detail: string | { loc: string[]; msg: string }[] };
      const detail = typeof error.detail === "string" ? error.detail :
        error.detail.map(issue => `${issue.loc.slice(1).join(".")}: ${issue.msg}`).join(" · ");
      throw new Error(detail);
    }
    throw new Error("The simulation engine is unavailable. Start the local FastAPI server and retry.");
  }
  return await response.json() as Result;
}

function valid(settings: Settings) {
  return Number.isInteger(settings.cutoff_week) && settings.cutoff_week >= 2 && settings.cutoff_week <= 30 &&
    (settings.preset === "domino" || (Number.isInteger(settings.students) && settings.students >= 3 && settings.students <= 2000 &&
    Number.isInteger(settings.seed) && settings.seed >= 0 && settings.seed <= 4294967295));
}

export default function Workspace() {
  const [tab, setTab] = useState<Tab>("simulator");
  const [values, setValues] = useState<Settings>(WALKTHROUGH_SETTINGS);
  const [run, setRun] = useState<Simulation>();
  const [compare, setCompare] = useState<Comparison>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [comparing, setComparing] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const compareSection = useRef<HTMLDivElement>(null);
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const appliedSettings = useRef(WALKTHROUGH_SETTINGS);
  const savedViews = useRef<Partial<Record<Settings["preset"], SavedView>>>({});
  const total = run?.events.length ?? 0;
  const timetableLabel = run?.settings.preset === "domino" ? "Worked example" :
    run?.timetable.verified ? "Verified timetable" :
    run && run.timetable.version !== "demo-1" ? "Unverified timetable" : "Demo timetable";

  useEffect(() => {
    const onHash = () => {
      const hash = window.location.hash.slice(1);
      setTab(TABS.find(item => item.id === hash)?.id ?? "simulator");
      setPlaying(false);
    };
    onHash();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    post<Simulation>("simulate", WALKTHROUGH_SETTINGS, controller.signal)
      .then(result => {
        setRun(result);
        const registrationEnd = result.events.findIndex(event => event.week > 0);
        setCursor(registrationEnd < 0 ? result.events.length : registrationEnd);
      }).catch((problem: unknown) => {
        if (!controller.signal.aborted) setError(problem instanceof Error ? problem.message : "Could not load the initial scenario.");
      }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!playing || !run || cursor >= total) return;
    const timer = window.setTimeout(() => {
      setCursor(cursor + 1);
      if (cursor + 1 >= total) setPlaying(false);
    }, (run.settings.preset === "domino" ? 1450 : 520) / speed);
    return () => window.clearTimeout(timer);
  }, [playing, run, cursor, speed, total]);

  const jump = useCallback((value: number) => { setPlaying(false); setCursor(value); }, []);
  const play = useCallback(() => {
    if (!total) return;
    if (cursor === total) setCursor(0);
    setPlaying(value => !value);
  }, [cursor, total]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (tab !== "simulator" || !run || settingsDialog.current?.open || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey ||
          !(event.target instanceof HTMLElement) || event.target.closest("input, select, textarea, button, a, summary, [contenteditable]")) return;
      if (event.code === "Space") { event.preventDefault(); play(); }
      if (event.code === "ArrowLeft") { event.preventDefault(); jump(Math.max(0, cursor - 1)); }
      if (event.code === "ArrowRight") { event.preventDefault(); jump(Math.min(total, cursor + 1)); }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [tab, run, cursor, total, jump, play]);

  function saveView() {
    if (run) savedViews.current[run.settings.preset] = { run, values: appliedSettings.current, cursor, speed, compare };
  }

  async function simulate(settings: Settings) {
    if (!valid(settings)) { setError("Enter a valid student count, seed, and cutoff week."); return; }
    setBusy(true);
    setPlaying(false);
    setError("");
    setCompare(undefined);
    try {
      const result = await post<Simulation>("simulate", settings);
      if (run?.settings.preset !== result.settings.preset) saveView();
      appliedSettings.current = settings;
      setRun(result);
      setSpeed(result.settings.preset === "domino" ? 1 : 4);
      settingsDialog.current?.close();
      const firstDrop = result.events.findIndex(event => event.kind === "drop");
      setCursor(firstDrop >= 0 ? firstDrop : result.events.length);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Simulation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function comparePolicies() {
    if (!run) return;
    const settings: Settings = { ...run.settings, timetable: run.settings.preset === "semester" ? run.timetable : undefined };
    setComparing(true);
    setError("");
    try {
      const result = await post<Comparison>("compare", settings);
      setCompare(result);
      window.requestAnimationFrame(() => compareSection.current?.scrollIntoView({ block: "nearest" }));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not compare policies.");
    } finally {
      setComparing(false);
    }
  }

  function changeView(settings: Settings) {
    if (run?.settings.preset === settings.preset) return;
    const saved = savedViews.current[settings.preset];
    if (!saved) {
      setValues(settings);
      void simulate(settings);
      return;
    }
    saveView();
    appliedSettings.current = saved.values;
    setRun(saved.run);
    setValues(saved.values);
    setCursor(saved.cursor);
    setSpeed(saved.speed);
    setCompare(saved.compare);
    setPlaying(false);
    setError("");
  }

  const activeTab = TABS.find(item => item.id === tab);
  const timetableVersion = run?.settings.preset === "semester" && run.timetable.version !== "demo-1" ? run.timetable.version : undefined;
  const domino = run?.settings.preset === "domino";

  return <>
    <a className="skip-link" href="#workspace-content">Skip to content</a>
    <header className="topbar">
      <div className="topbar-inner">
        <a href="#simulator" className="brand" aria-label="Elective Rush simulator">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>
          Elective Rush
        </a>
        <nav aria-label="Main navigation">{TABS.map(({ id, label }) =>
          <a href={`#${id}`} key={id} aria-current={tab === id ? "page" : undefined}>{label}</a>
        )}</nav>
        <span className="course-mark">CS-251</span>
      </div>
    </header>
    <main className="shell" id="workspace-content">
      <header className="page-heading">
        <div>
          {tab === "simulator" && <p className="eyebrow">SEECS <span>/</span> FALL 2026</p>}
          <h1>{activeTab?.title}</h1>
          {tab === "simulator" && <p className="page-meta" title={run?.timetable.source}>
            {timetableLabel}{timetableVersion && ` (${timetableVersion})`}{run && ` · ${run.students.length} synthetic students`}
          </p>}
        </div>
        {tab === "simulator" && <div className="page-actions">
          <div className="view-toggle" role="group" aria-label="Simulation view">
            <button type="button" aria-pressed={domino ?? true} disabled={busy || comparing} onClick={() => changeView(WALKTHROUGH_SETTINGS)}>Worked example</button>
            <button type="button" aria-pressed={domino === false} disabled={busy || comparing} onClick={() => changeView(DEFAULT_SETTINGS)}>Full semester</button>
          </div>
          <button className="button secondary" type="button" aria-label="Scenario settings" aria-haspopup="dialog" onClick={() => {
            setError("");
            setPlaying(false);
            settingsDialog.current?.showModal();
          }}><SlidersHorizontal size={15} /> <span className="settings-long">Scenario settings</span><span className="settings-short" aria-hidden="true">Settings</span></button>
        </div>}
      </header>
      {tab === "simulator" && <>
        {error && <div className="error-banner" role="alert"><CircleAlert size={18} /><span>{error}</span></div>}
        {run ? <Board key={run.settings.preset} run={run} cursor={cursor} playing={playing} speed={speed}
          setCursor={jump} onPlay={play} onSpeed={setSpeed} comparing={comparing}
          disabled={busy || comparing} onCompare={() => void comparePolicies()} /> :
          <div className="panel placeholder" role="status">{busy ? "Loading seat allocation…" : "Open scenario settings and run a simulation."}</div>}
        {compare && <div ref={compareSection}><ComparisonPanel data={compare} /></div>}
        <dialog ref={settingsDialog} className="settings-dialog" aria-labelledby="scenario-title" onCancel={() => setError("")}>
          <ScenarioSettings values={values} setValues={setValues} busy={busy || comparing} error={error}
            onError={setError} onRun={() => void simulate(values)}
            onClose={() => { settingsDialog.current?.close(); setError(""); }} />
        </dialog>
      </>}
      {tab === "benchmarks" && <BenchmarkPage />}
      {tab === "methodology" && <MethodologyPage />}
      <footer><span>Elective Rush <span aria-hidden="true">/</span> Group 6</span>
        {tab === "simulator" && <span className="keyboard-hint"><kbd>Space</kbd> play <kbd>←</kbd> <kbd>→</kbd> step</span>}</footer>
    </main>
  </>;
}
