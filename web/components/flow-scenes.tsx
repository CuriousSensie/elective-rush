"use client";

import { ArrowLeft, ArrowRight, Check, RotateCcw, UserRound } from "lucide-react";
import type { CSSProperties } from "react";
import type { Event, Offering, Policy, Simulation, Student } from "./contracts";
import { POLICY_LABELS, REASON_LABELS } from "./contracts";
import { readFrame, studentId } from "./replay";

type Frame = ReturnType<typeof readFrame>;

function Seat({ occupant }: { occupant?: number }) {
  return <span className={`seat-symbol ${occupant === undefined ? "seat-symbol-open" : ""}`} aria-hidden="true">
    {occupant !== undefined && <UserRound size={21} strokeWidth={1.8} />}
  </span>;
}

function courseName(offering: Offering | undefined) {
  if (!offering) return "";
  return offering.group === "Elective" ? offering.title : `${offering.title}, ${offering.group}`;
}

function movement(event: Event) {
  if (event.kind === "drop") return { from: event.offering, to: "Withdrawn" };
  return { from: event.previous ?? "Waiting", to: event.offering };
}

function actionLabel(event: Event) {
  if (event.kind === "drop") return "Drop the seat";
  if (event.kind === "upgrade") return `Move ${studentId(event.student)} to ${event.offering}`;
  return `Seat ${studentId(event.student)} in ${event.offering}`;
}

type WalkStep = { event: Event; cursor: number };

export function getWalkthrough(run: Simulation): WalkStep[] {
  return run.events.flatMap((event, index) => event.week && ["drop", "upgrade", "assign"].includes(event.kind)
    ? [{ event, cursor: index + 1 }] : []);
}

function requestPriority(student: Student | undefined, policy: Policy) {
  if (!student) return "";
  if (policy === "fcfs") return `Arrival ${student.arrival}`;
  if (policy === "cgpa") return `CGPA ${(student.cgpa / 100).toFixed(2)}`;
  const band = student.cgpa >= 350 ? "3.50+" : student.cgpa >= 300 ? "3.00–3.49" : student.cgpa >= 250 ? "2.50–2.99" : "Below 2.50";
  return `${band} · arrival ${student.arrival}`;
}

function QueueEvidence({ event, run }: { event: Event; run: Simulation }) {
  if (!event.eligible_queue?.length) return null;
  const policy = run.settings.policy;
  return <div className="queue-evidence">
    <div><strong>{event.offering} priority queue</strong><small>Eligible before the move · {POLICY_LABELS[policy]}</small></div>
    <ol aria-label={`Eligible ${event.offering} requests in priority order`}>
      {event.eligible_queue.map((entry, index) => <li key={entry.student} className={entry.student === event.student ? "queue-selected" : ""}>
        <span className="queue-rank">{index + 1}</span>
        <span><strong>{studentId(entry.student)}</strong><small>{requestPriority(run.students.find(student => student.id === entry.student), policy)}</small></span>
        <small>{entry.student === event.student ? "Selected" : entry.seated_in ? `In ${entry.seated_in}` : "Unseated"}</small>
      </li>)}
    </ol>
  </div>;
}

function RoomConnectors({ courses, from, to }: { courses: readonly Offering[]; from: string; to: string }) {
  const source = courses.findIndex(course => course.id === from);
  const target = courses.findIndex(course => course.id === to);
  if (source < 0 || target < 0 || source === target) return null;
  return <div aria-hidden="true" className={`room-connectors ${source > target ? "student-left" : ""}`}
    style={{ "--route-start": Math.min(source, target), "--route-end": Math.max(source, target) } as CSSProperties}>
    <i className="transfer-line" /><i className="vacancy-line" />
  </div>;
}

export function Walkthrough({ run, frame, cursor, steps, jump }: {
  run: Simulation; frame: Frame; cursor: number; steps: WalkStep[]; jump: (value: number) => void;
}) {
  const index = steps.findLastIndex(step => step.cursor <= cursor);
  const current = steps[index]?.event;
  const next = steps[index + 1];
  const start = (steps[0]?.cursor ?? 1) - 1;
  const active = current ? movement(current) : undefined;
  const student = run.students.find(entry => entry.id === current?.student);
  const formerRank = current?.previous && student ? student.choices.findIndex(choice => choice === current.previous) + 1 : null;
  const vacancyPath = steps.slice(0, index + 1).flatMap(({ event }) =>
    event.kind === "drop" ? [event.offering] : event.kind === "upgrade" ? [event.previous] : []);
  const seatMoves = steps.slice(0, index + 1).filter(step => step.event.kind !== "drop").length;
  const waiting = run.students.filter(student => !frame.assigned.has(student.id) && !frame.withdrawnStudents.has(student.id));
  const departingCourse = run.timetable.offerings.find(course => course.id === steps[0]?.event.offering);
  const nextVacancy = current?.kind === "upgrade" ? current.previous : current?.kind === "drop" ? current.offering : null;
  const finished = steps.length > 0 && index === steps.length - 1;
  const back = index > 0 ? steps[index - 1].cursor : start;
  const heading = current?.kind === "drop" ? `${studentId(current.student)} gives up a seat` :
    current?.kind === "upgrade" ? `${studentId(current.student)} takes a higher choice` :
    current?.kind === "assign" ? `${studentId(current.student)} comes off the waitlist` :
    "Follow one dropped seat";
  const afterCutoff = current?.kind === "drop" && current.week >= run.settings.cutoff_week;
  const reason = current?.kind === "drop" ?
    afterCutoff ? `A seat opens in ${current.offering}. Week ${current.week} is at or past the week ${run.settings.cutoff_week} cutoff, so the seat stays open.` :
    `A seat opens in ${current.offering}. ${finished ? "It remains open in this run." : run.settings.domino ? "The next eligible student can move up their ranked choices." : "Only a student without a seat can fill it."}` :
    current?.kind === "upgrade" ?
    `${studentId(current.student)} was next in line for ${current.offering}. They move from choice ${formerRank} to choice ${current.rank}, freeing their old seat.` :
    current?.kind === "assign" ?
    `${studentId(current.student)} had no seat to give up, so the chain ends here.` :
    `Each course has one seat. ${departingCourse ? `${studentId(steps[0].event.student)} is about to leave ${departingCourse.id}.` : ""} ${run.settings.domino ? "A student with a seat can move to a higher choice." : "Only students without a seat can fill a vacancy."}`;
  const nextAction = cursor < start ? { label: "Go to the drop", cursor: start } : next ?
    { label: actionLabel(next.event), cursor: next.cursor } : { label: "Replay the drop", cursor: start };
  return <section className="flow-scene walkthrough" aria-labelledby="flow-title">
    <div className="scene-heading">
      <div aria-live="polite" aria-atomic="true"><h2 id="flow-title">{heading}</h2><p>{reason}</p></div>
      <span className="scene-step">Step {index + 1} of {steps.length}</span>
    </div>
      <div className="scene-actions">
        {index >= 0 && <button type="button" className="button secondary story-back" onClick={() => jump(back)}><ArrowLeft size={15} /> Back</button>}
        <button type="button" className="button primary" onClick={() => jump(nextAction.cursor)}>
          {nextAction.label} {finished ? <RotateCcw size={15} /> : <ArrowRight size={15} />}
        </button>
      </div>
    <div className="room-grid">
      {run.timetable.offerings.map(course => {
        const occupant = frame.seats.get(course.id)?.[0];
        const justFilled = current?.kind !== "drop" && current?.offering === course.id;
        const justOpened = nextVacancy === course.id;
        return <div key={course.id} className={`classroom ${justOpened ? "room-open" : ""} ${justFilled ? "room-filled" : ""}`}>
          <div className="room-title"><strong>{course.id}</strong><small>{courseName(course)}</small></div>
          <div className="room-seat" key={occupant ?? "open"}><Seat occupant={occupant} /><span>{occupant === undefined ? "Seat open" : studentId(occupant)}</span></div>
          <span className="room-state">{justOpened ? "Just opened" : justFilled ? "Just filled" : occupant === undefined ? "Available" : "Seat taken"}</span>
        </div>;
      })}
      <div className="classroom waiting-room">
        <div className="room-title"><strong>Waiting</strong><small>Students without a seat</small></div>
        <div className="waiting-roster">{waiting.length ? waiting.map(student => <span key={student.id}><UserRound size={17} />{studentId(student.id)}</span>) : <span><Check size={17} /> No one waiting</span>}</div>
        <span className="room-state">{waiting.length ? `${waiting.length} still waiting` : "Waitlist cleared"}</span>
      </div>
    </div>
    {current?.kind === "upgrade" && current.previous && current.offering && <RoomConnectors courses={run.timetable.offerings}
      from={current.previous} to={current.offering} />}
    <div className="story-ledger">
      {current && active ? <>
        <div className="story-line">
          <span><strong>Student</strong> {studentId(current.student)}</span>
          <p><b>{active.from}</b> <ArrowRight size={17} aria-label="moves to" /> <b>{active.to}</b></p>
        </div>
        <div className="story-line vacancy-line">
          <span><strong>Vacancy</strong> {nextVacancy ? "open" : "filled"}</span>
          <p>{current.kind === "upgrade" ? <><b>{current.offering}</b><ArrowRight size={17} aria-label="moves to" /><b>{nextVacancy}</b></> :
            current.kind === "drop" ? <b>Opens in {nextVacancy}</b> : <b>Closes in {current.offering}</b>}</p>
        </div>
      </> : <div className="story-line"><span><strong>Before the drop</strong></span><p>{cursor < start ? "Registration is still in progress." : `${frame.seated} seated · ${waiting.length} waiting`}</p></div>}
    </div>
    {current && <QueueEvidence event={current} run={run} />}
    <div className="scene-footer">
      <div className="scene-summary">
        {vacancyPath.length > 0 && <p><strong>Vacancy path</strong> {vacancyPath.join(" → ")}{finished && !nextVacancy ? " → filled" : ""}</p>}
        {finished && <p>{frame.seated} seated · {frame.withdrawn} withdrew · {seatMoves} seat {seatMoves === 1 ? "move" : "moves"}</p>}
        {!current && <p>Watch where the open seat goes.</p>}
      </div>
    </div>
  </section>;
}

function choiceStatus(student: Student, course: Offering, event: Event, index: number, frameBefore: Frame) {
  if (event.offering === course.id) {
    return event.kind === "assign" || event.kind === "upgrade" ? "Seat awarded" : REASON_LABELS[event.reason ?? "no-seat"];
  }
  if (event.week > 0 || event.kind === "skip" || event.kind === "ignored") return "Ranked choice";
  if (event.rank && index + 1 > event.rank) return "Lower preference";
  if (!student.eligible.includes(course.id)) return "Prerequisite missing";
  if (course.slots.some(slot => student.busy.some(busy => busy.day === slot.day && slot.start < busy.end && busy.start < slot.end))) return "Timetable clash";
  return (frameBefore.seats.get(course.id)?.length ?? 0) >= course.capacity ? "Course full" : "Ranked choice";
}

function decisionText(event: Event, policy: string, cutoff: number) {
  if (event.kind === "assign") return event.week > 0 ?
    "A seat opened and this student was the next eligible request for it." :
    `This was the student’s highest-ranked open choice after prerequisites and timetable checks. Order: ${policy}.`;
  if (event.kind === "upgrade") return `The student moved up their list and opened a seat in ${event.previous}.`;
  if (event.kind === "drop") return event.week >= cutoff ? `The student withdrew after the week ${cutoff} cutoff. The seat stays open.` : "The student withdrew. The next eligible request can fill the freed seat.";
  return event.reason ? REASON_LABELS[event.reason] : "The simulator skipped this request.";
}

export function DecisionScene({ run, cursor, frame, jump }: { run: Simulation; cursor: number; frame: Frame; jump: (value: number) => void }) {
  const event = run.events[cursor - 1];
  const student = run.students.find(entry => entry.id === event?.student);
  const course = run.timetable.offerings.find(entry => entry.id === event?.offering);
  const firstDrop = run.events.findIndex((entry, index) => index >= cursor && entry.kind === "drop");
  const seatedEvent = event?.kind === "assign" || event?.kind === "upgrade";
  const frameBefore = event && student && event.week === 0 && seatedEvent ? readFrame(run, cursor - 1) : frame;
  const explainChoices = event && student && event.kind !== "drop" && event.kind !== "ignored";
  const title = !event ? "From choices to a seat" : seatedEvent ? `${studentId(event.student)} gets ${event.offering}` :
    event.kind === "drop" ? `${event.offering} has an open seat` : "The request was skipped";
  return <section className="flow-scene decision-scene" aria-labelledby="flow-title">
    <div className="scene-heading">
      <div><h2 id="flow-title">{title}</h2>
        <p>{event ? decisionText(event, POLICY_LABELS[run.settings.policy], run.settings.cutoff_week) : "Each student ranks three courses. The allocation policy decides whose request goes first."}</p></div>
      {firstDrop >= 0 && <button type="button" className="text-button" onClick={() => jump(firstDrop + 1)}>Jump to next drop <ArrowRight size={15} /></button>}
    </div>
    {elaborateContent()}
  </section>;

  function elaborateContent() {
    if (explainChoices) return <div className="decision-path">
      <ol aria-label="Ranked course requests">
        {student.choices.map((choice, index) => {
          const offering = run.timetable.offerings.find(entry => entry.id === choice);
          if (!offering) return null;
          const selected = event.offering === choice;
          return <li key={choice} className={selected ? seatedEvent ? "choice-success" : "choice-skipped" : ""}>
            <b>{index + 1}</b><span><strong>{choice}</strong><small>{choiceStatus(student, offering, event, index, frameBefore)}</small></span>
          </li>;
        })}
      </ol>
      <ArrowRight className="decision-arrow" size={21} aria-hidden="true" />
      <div className={`decision-result ${seatedEvent ? "decision-success" : ""}`}>
        <Seat occupant={seatedEvent ? event.student : undefined} />
        <span><strong>{seatedEvent ? "Assigned seat" : "Request skipped"}</strong><small>{courseName(course)}</small></span>
      </div>
    </div>;
    if (event?.kind === "drop") return <div className="decision-path drop-path">
      <div className="decision-result"><Seat occupant={event.student} /><span><strong>{studentId(event.student)}</strong><small>Leaves {event.offering}</small></span></div>
      <ArrowRight className="decision-arrow" size={21} aria-hidden="true" />
      <div className="decision-result"><Seat /><span><strong>Seat open</strong><small>{courseName(course)}</small></span></div>
    </div>;
    if (!event) return <div className="decision-path intro-path"><strong>Rank 3 courses</strong><ArrowRight size={18} /><strong>Check priority and eligibility</strong><ArrowRight size={18} /><strong>Assign a seat or wait</strong></div>;
    return null;
  }
}
