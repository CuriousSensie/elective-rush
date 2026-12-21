"use client";

import { ChevronDown, CircleAlert, Upload, X } from "lucide-react";
import { useRef, type ReactNode } from "react";
import {
  POLICY_LABELS, QUEUE_LABELS, type Demand, type Policy, type Queue, type Rate, type Settings, type Timetable,
} from "./contracts";

function Select({ title, value, onChange, children }: {
  title: string; value: string; onChange: (value: string) => void; children: ReactNode;
}) {
  return <label className="control"><span>{title}</span><span className="select-wrap">
    <select value={value} onChange={event => onChange(event.target.value)}>{children}</select><ChevronDown aria-hidden="true" size={15} />
  </span></label>;
}

function NumberControl({ title, min, max, value, onChange }: {
  title: string; min: number; max: number; value: number; onChange: (value: number) => void;
}) {
  return <label className="control"><span>{title}</span><input type="number" min={min} max={max} step={1}
    value={Number.isNaN(value) ? "" : value}
    onChange={event => onChange(event.target.valueAsNumber)} /></label>;
}

interface Props {
  values: Settings;
  setValues: (value: Settings) => void;
  busy: boolean;
  onRun: () => void;
  onClose: () => void;
  error: string;
  onError: (message: string) => void;
}

export default function ScenarioSettings({ values, setValues, busy, onRun, onClose, error, onError }: Props) {
  const file = useRef<HTMLInputElement>(null);
  function update<Key extends keyof Settings>(key: Key, value: Settings[Key]) {
    setValues({ ...values, [key]: value });
  }
  return <form className="settings-panel" onSubmit={event => { event.preventDefault(); onRun(); }}>
      <div className="section-title settings-title"><h2 id="scenario-title">Scenario settings</h2>
        <button type="button" aria-label="Close scenario settings" className="icon-button" onClick={onClose}><X size={20} /></button>
      </div>
      <div className="settings-body">
        <Select title="Scenario preset" value={values.preset} onChange={value => {
          const preset = value as Settings["preset"];
          if (preset === "domino") setValues({ ...values, preset, domino: true, timetable: undefined });
          else setValues({ ...values, preset });
        }}><option value="semester">Semester rush</option><option value="domino">Hand-traced domino</option></Select>
        <Select title="Allocation policy" value={values.policy} onChange={value => update("policy", value as Policy)}>
          {Object.entries(POLICY_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </Select>
        <Select title="Queue implementation" value={values.queue} onChange={value => update("queue", value as Queue)}>
          {Object.entries(QUEUE_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </Select>
        {values.preset === "semester" && <>
          <Select title="Demand" value={values.demand} onChange={value => update("demand", value as Demand)}>
            <option value="even">Even demand</option><option value="skewed">Skewed demand</option><option value="adverse">LLM Group 1 rush</option>
          </Select>
          <div className="number-fields">
            <NumberControl title="Students" min={3} max={2000} value={values.students} onChange={value => update("students", value)} />
            <NumberControl title="Seed" min={0} max={4294967295} value={values.seed} onChange={value => update("seed", value)} />
          </div>
          <fieldset className="rate-field"><legend>Scheduled drop rate</legend>
            <div className="rates">{([0, 10, 25, 40] as const).map(value => <label key={value}>
              <input type="radio" name="drop-rate" value={value} checked={values.drop_rate === value} onChange={() => update("drop_rate", value as Rate)} />
              <span>{value}%</span>
            </label>)}</div>
          </fieldset>
        </>}
        <label className="toggle-row"><span className="toggle-label">Domino upgrades</span><input type="checkbox" className="switch" checked={values.domino}
          onChange={event => update("domino", event.target.checked)} /></label>
        <details className="advanced"><summary>Timetable &amp; cutoff <ChevronDown size={14} /></summary>
          <NumberControl title="Cutoff week" min={2} max={30} value={values.cutoff_week} onChange={value => update("cutoff_week", value)} />
          {values.preset === "semester" && <div className="import-box">
            <input className="sr-only" ref={file} type="file" tabIndex={-1} accept=".json,application/json" aria-label="Timetable JSON file"
              onChange={async event => {
                const selected = event.target.files?.[0];
                event.target.value = "";
                if (!selected) return;
                try {
                  if (selected.size > 100_000) throw new Error("Timetable files must be smaller than 100 KB.");
                  const parsed: unknown = JSON.parse(await selected.text());
                  if (!parsed || typeof parsed !== "object" || !("offerings" in parsed) || !Array.isArray(parsed.offerings)) {
                    throw new Error("The timetable JSON must contain an offerings array.");
                  }
                  update("timetable", parsed as Timetable);
                  onError("");
                } catch (error) {
                  onError(error instanceof Error ? error.message : "Could not read timetable.");
                }
              }} />
            <button type="button" className="button secondary" onClick={() => file.current?.click()}><Upload size={14} /> Import timetable</button>
            {values.timetable && <button type="button" className="text-button" onClick={() => update("timetable", undefined)}>Use demo timetable</button>}
          </div>}
        </details>
        {error && <p className="error-banner" role="alert"><CircleAlert size={16} />{error}</p>}
        <button type="submit" className="button primary run-button" disabled={busy}>{busy ? "Running…" : "Run simulation"}</button>
      </div>
    </form>;
}
