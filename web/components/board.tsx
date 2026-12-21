"use client";

import {
  ArrowDownToLine, ArrowLeft, ArrowRight, ChevronDown, ChevronRight,
  FastForward, GitBranch, Pause, Play, RotateCcw, SkipBack, SkipForward,
} from "lucide-react";
import { useMemo, useState, type CSSProperties } from "react";
import { POLICY_LABELS, QUEUE_LABELS, type Event, type Offering, type Simulation } from "./contracts";
import { describeEvent, downloadJson, readFrame, studentId } from "./replay";
import { DecisionScene, Walkthrough, getWalkthrough } from "./flow-scenes";

type Frame = ReturnType<typeof readFrame>;

interface ReplayProps {
  run: Simulation;
  cursor: number;
  playing: boolean;
  speed: number;
  setCursor: (value: number) => void;
  onPlay: () => void;
  onSpeed: (value: number) => void;
  onCompare: () => void;
  comparing: boolean;
  disabled: boolean;
}

function CourseLane({ course, students, waiting, maxWaiting, motion, selected, onSelect }: {
  course: Offering; students: number[]; waiting: number; maxWaiting: number; motion: Event | null; selected: boolean; onSelect: () => void;
}) {
  const highlighted = motion?.offering === course.id || motion?.previous === course.id;
  return <button type="button" onClick={onSelect}
    className={`course ${highlighted ? "course-active" : ""}`}
    aria-expanded={selected}
    aria-label={`${course.title} ${course.group}, ${students.length} of ${course.capacity} seats, ${waiting} waiting. ${selected ? "Hide details." : "View details."}`}>
    <span className="course-info">
      <span className="course-code">{course.id}</span>
      <strong>{course.title}{course.group !== "Elective" && <small> · {course.group}</small>}</strong>
    </span>
    <span className="seat-grid" aria-hidden="true">
      {Array.from({ length: course.capacity }, (_, index) => {
        const id = students[index];
        return <i key={index} className={`seat ${id ? "occupied" : ""} ${id && motion?.student === id ? "seat-active" : ""}`} />;
      })}
    </span>
    <span className="seat-total">{students.length}<small>/{course.capacity}</small></span>
    <span className="course-wait">{waiting}<i aria-hidden="true" style={{ "--wait": `${100 * waiting / maxWaiting}%` } as CSSProperties} /></span>
    <ChevronRight className="row-arrow" size={16} aria-hidden="true" />
  </button>;
}

function ChainFlow({ current, run, cursor, jump }: {
  current: Event; run: Simulation; cursor: number; jump: (index: number) => void;
}) {
  const links = run.events.slice(0, cursor).map((event, index) => ({ event, index })).filter(({ event }) =>
    event.chain === current.chain && (event.kind === "drop" || event.kind === "upgrade" || event.kind === "assign")
  );
  return <section className="chain-flow" aria-label={`Drop chain ${current.chain}`}>
    <div className="chain-heading"><GitBranch size={17} /><strong>Drop chain {current.chain}</strong>
      <span>{links.length - 1} {links.length === 2 ? "move" : "moves"}</span></div>
    <div className="chain-links">
      {links.map(({ event, index }, position) => <div className="chain-link" key={index}>
        {position > 0 && <span className="chain-line" aria-hidden="true"><ArrowRight size={14} /></span>}
        <button type="button" className={index === cursor - 1 ? "chain-node current-node" : "chain-node"}
          onClick={() => jump(index + 1)}>
          <span><i />{event.kind === "drop" ? "WITHDRAWAL" : event.kind === "upgrade" ? "UPGRADE" : "WAITLIST"}</span>
          <strong>{event.kind === "upgrade" ? `${event.previous} → ${event.offering}` : event.offering}</strong>
          <small>{studentId(event.student)}</small>
        </button>
      </div>)}
    </div>
  </section>;
}

function Statistic({ label, value, suffix }: {
  label: string; value: number; suffix?: string;
}) {
  return <div className="stat"><dt>{label}</dt><dd>{value}{suffix && <small>{suffix}</small>}</dd></div>;
}

function Detail({ course, run, frame, cursor, close }: {
  course: Offering; run: Simulation; frame: Frame; cursor: number; close: () => void;
}) {
  const occupants = frame.seats.get(course.id) ?? [];
  const waiting = run.waitlists[course.id] ?? [];
  return <section className="course-detail">
    <div className="section-title"><div><div className="technical">{course.id} / {course.group}</div><h3>{course.title}</h3></div>
      <button type="button" className="text-button" onClick={close}><ArrowLeft size={15} /> Close details</button>
    </div>
    <div className="detail-grid">
      <div><h4>Meeting times</h4>{course.slots.map((slot) => <p key={`${slot.day}${slot.start}`}>{slot.day} · {slot.start}–{slot.end}</p>)}</div>
      <div><h4>Seats at this step</h4><p>{occupants.length ? occupants.map(studentId).join(" · ") : "All seats open"}</p></div>
      <div><h4>Final waitlist · {waiting.length}</h4><p>{waiting.length ? waiting.map(studentId).join(" · ") : "No eligible requests remain"}</p>
      {cursor !== run.events.length && <span className="subtle">Ordered at the end of this run.</span>}</div>
    </div>
  </section>;
}

function EventLog({ run, cursor, setCursor }: Pick<ReplayProps, "run" | "cursor" | "setCursor">) {
  const [filter, setFilter] = useState<"moves" | "all" | "domino">("moves");
  const [expanded, setExpanded] = useState(false);
  const filtered = useMemo(() => run.events.map((event, index) => ({ event, index })).filter(({ event }) =>
    filter === "all" || (filter === "domino" ? event.chain !== null : ["assign", "upgrade", "drop"].includes(event.kind))
  ), [filter, run.events]);
  const before = filtered.filter(({ index }) => index < cursor);
  // Keep a useful preview at step zero and show the latest events at later steps.
  const slice = cursor === 0 ? filtered.slice(0, expanded ? 50 : 6) : before.slice(expanded ? -100 : -6).reverse();
  return <details className="activity-panel">
    <summary><strong>Event log</strong><span>{run.events.length.toLocaleString()} events <ChevronDown size={16} /></span></summary>
    <div className="activity-content">
      <label className="compact-select"><span className="sr-only">Filter event log</span><select value={filter} onChange={event => setFilter(event.target.value as typeof filter)}>
        <option value="moves">Seat changes</option><option value="all">All events</option><option value="domino">Drop chains</option>
      </select><ChevronDown size={14} /></label>
      <div className={`event-list ${expanded ? "expanded" : ""}`}>
        {slice.length ? slice.map(({ index, event }) => <button key={index} type="button" className={index === cursor - 1 ? "selected-event" : ""}
          onClick={() => setCursor(index + 1)} aria-label={`Step ${index + 1}, ${studentId(event.student)}, ${describeEvent(event)}`}>
          <span className="event-index">{String(index + 1).padStart(3, "0")}</span><span className={`event-kind kind-${event.kind}`}>{event.kind}</span>
          <strong>{studentId(event.student)}</strong><span className="event-description">{describeEvent(event)}</span><ChevronRight size={13} />
        </button>) : <p className="empty-events">No matching events at this step.</p>}
      </div>
      {(cursor === 0 ? filtered.length : before.length) > 6 && <button type="button" className="text-button log-more"
        onClick={() => setExpanded(value => !value)}>{expanded ? "Show fewer" : "Show more events"}<ChevronDown size={14} /></button>}
    </div>
  </details>;
}

export default function Board({ run, cursor, playing, speed, setCursor, onPlay, onSpeed, onCompare, comparing, disabled }: ReplayProps) {
  const [detail, setDetail] = useState<string>();
  const frame = useMemo(() => readFrame(run, cursor), [run, cursor]);
  const walkthrough = useMemo(() => run.settings.preset === "domino" ? getWalkthrough(run) : null, [run]);
  const total = run.events.length;
  const current = cursor ? run.events[cursor - 1] : null;
  const activeCourse = run.timetable.offerings.find(course => course.id === detail);
  const capacity = run.timetable.offerings.reduce((sum, course) => sum + course.capacity, 0);
  const maxWaiting = Math.max(1, ...frame.waiting.values());
  const first = Math.round(frame.firstChoice / run.students.length * 100);
  const registrationEnd = run.events.findIndex(event => event.week > 0);
  const progress = total ? cursor / total * 100 : 0;
  const runDetails = <>
    <dl className="stats" aria-label="Allocation metrics">
      <Statistic label="Seats filled" value={frame.seated} suffix={` / ${capacity}`} />
      <Statistic label="Unseated" value={frame.unseated} />
      <Statistic label="First choice" value={first} suffix="%" />
      <Statistic label="Longest chain" value={frame.peakChain} suffix={frame.peakChain === 1 ? " move" : " moves"} />
    </dl>
    <div className="allocation-layout">
      <section className="ledger" aria-labelledby="board-title">
        <div className="ledger-title">
          <h2 id="board-title">Offerings <small>{run.timetable.offerings.length}</small></h2>
          <div className="board-legend"><span><i className="legend-filled" /> Filled</span><span><i /> Open</span></div>
        </div>
        <div className="ledger-columns" aria-hidden="true"><span>Course</span><span>Seat map</span><span>Seats</span><span>{cursor === total ? "Eligible" : "Pending"}</span><span /></div>
        {run.timetable.offerings.map(course => <div className="course-row" key={course.id}>
          <CourseLane course={course} motion={current} selected={detail === course.id}
            students={frame.seats.get(course.id) ?? []} waiting={frame.waiting.get(course.id) ?? 0} maxWaiting={maxWaiting}
            onSelect={() => setDetail(detail === course.id ? undefined : course.id)} />
          {activeCourse?.id === course.id && <Detail course={activeCourse} run={run} frame={frame} cursor={cursor} close={() => setDetail(undefined)} />}
        </div>)}
        {!walkthrough && current?.chain && <ChainFlow current={current} run={run} cursor={cursor} jump={setCursor} />}
        <p className="ledger-note">{cursor === total ? "Eligible requests remaining for each course." : "Pending requests may include ineligible choices. A student can have requests in several courses."}</p>
      </section>
      <aside className="replay" aria-labelledby="replay-title">
        <div className="replay-heading"><h2 id="replay-title">Replay</h2><span>{current?.week ? `Week ${current.week}` : "Registration"}</span></div>
        <div className="replay-track">
          <div className="replay-label"><span>Step <strong>{cursor.toLocaleString()}</strong> of {total.toLocaleString()}</span>
            <label className="compact-select speed"><span className="sr-only">Playback speed</span><select value={speed} onChange={event => onSpeed(Number(event.target.value))}>
              <option value={1}>1×</option><option value={4}>4×</option><option value={12}>12×</option>
            </select><ChevronDown size={13} /></label>
          </div>
          <div className="slider-wrap">
            {registrationEnd > 0 && <span className="drop-marker" style={{ left: `${registrationEnd / total * 100}%` }} title="First scheduled drop" />}
            <input aria-label="Replay step" type="range" min={0} max={total} value={cursor}
              style={{ "--progress": `${progress}%` } as CSSProperties} onChange={event => setCursor(Number(event.target.value))} />
          </div>
        </div>
        <div className="transport">
          <button className="icon-button" type="button" title="Reset replay" aria-label="Reset replay" onClick={() => setCursor(0)}><RotateCcw size={16} /></button>
          <button className="icon-button" type="button" title="Previous step" aria-label="Previous step" disabled={cursor === 0} onClick={() => setCursor(cursor - 1)}><SkipBack size={16} /></button>
          <button className="play-button" type="button" aria-label={playing ? "Pause replay" : "Play replay"} onClick={onPlay}>
            {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          </button>
          <button className="icon-button" type="button" title="Next step" aria-label="Next step" disabled={cursor === total} onClick={() => setCursor(cursor + 1)}><SkipForward size={16} /></button>
          <button className="icon-button" type="button" title="Last step" aria-label="Last step" disabled={cursor === total} onClick={() => setCursor(total)}><FastForward size={16} /></button>
        </div>
        <div className="replay-meta">
          <span>{POLICY_LABELS[run.settings.policy]}</span><span>{QUEUE_LABELS[run.settings.queue]} · {run.settings.domino ? "Domino on" : "Baseline"}</span>
          {frame.withdrawn > 0 && <span>{frame.withdrawn} withdrawn</span>}
        </div>
        <div className="replay-actions">
          <button className="text-button" type="button" disabled={disabled} onClick={onCompare}>{comparing ? "Comparing…" : "Compare policies"} <ArrowRight size={15} /></button>
          <button className="text-button" type="button" onClick={() => downloadJson(run, "elective-rush-run.json")}>Export run <ArrowDownToLine size={15} /></button>
        </div>
      </aside>
    </div>
    <EventLog run={run} cursor={cursor} setCursor={setCursor} />
  </>;
  return <>
    {walkthrough ? <>
      <Walkthrough run={run} frame={frame} cursor={cursor} steps={walkthrough} jump={setCursor} />
      <details className="worked-details"><summary><strong>Run details</strong><span>Offerings, replay and event log <ChevronDown size={16} /></span></summary>{runDetails}</details>
    </> : <><DecisionScene run={run} frame={frame} cursor={cursor} jump={setCursor} />{runDetails}</>}
  </>;
}
