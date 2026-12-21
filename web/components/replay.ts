import type { Event, Simulation } from "./contracts";
import { REASON_LABELS } from "./contracts";

export function readFrame(run: Simulation, cursor: number) {
  const seated = new Map<number, { course: string; rank: number }>();
  const withdrawn = new Set<number>();
  const discarded = new Set<string>();
  let chain = 0;
  let peakChain = 0;
  for (let index = 0; index < cursor; index++) {
    const event = run.events[index];
    if ((event.kind === "assign" || event.kind === "upgrade") && event.offering && event.rank) {
      seated.set(event.student, { course: event.offering, rank: event.rank });
      if (event.chain) peakChain = Math.max(peakChain, ++chain);
    } else if (event.kind === "drop") {
      seated.delete(event.student);
      withdrawn.add(event.student);
      chain = 0;
    } else if (event.kind === "skip") {
      discarded.add(`${event.student}/${event.offering}`);
    }
  }
  const seats = new Map(run.timetable.offerings.map(course => [course.id, [] as number[]]));
  const waiting = new Map(run.timetable.offerings.map(course => [course.id, 0]));
  let firstChoice = 0;
  for (const [id, assignment] of seated) {
    seats.get(assignment.course)?.push(id);
    if (assignment.rank === 1) firstChoice++;
  }
  if (cursor === run.events.length) {
    for (const [course, list] of Object.entries(run.waitlists)) waiting.set(course, list.length);
  } else {
    for (const student of run.students) {
      if (withdrawn.has(student.id)) continue;
      const assigned = seated.get(student.id);
      if (assigned && !run.settings.domino) continue;
      for (const [index, course] of student.choices.entries()) {
        if (assigned && index + 1 >= assigned.rank) continue;
        if (discarded.has(`${student.id}/${course}`)) continue;
        waiting.set(course, (waiting.get(course) ?? 0) + 1);
      }
    }
  }
  return {
    seats, waiting, firstChoice, assigned: seated, withdrawnStudents: withdrawn, seated: seated.size, withdrawn: withdrawn.size, peakChain,
    unseated: run.students.length - seated.size - withdrawn.size,
  };
}

export function studentId(id: number) {
  return `S${String(id).padStart(3, "0")}`;
}

export function describeEvent(event: Event) {
  switch (event.kind) {
    case "assign": return `Assigned to ${event.offering} · choice ${event.rank}`;
    case "upgrade": return `${event.previous} → ${event.offering} · choice ${event.rank}`;
    case "drop": return `Withdrew from ${event.offering}`;
    case "skip":
    case "ignored": return event.reason ? REASON_LABELS[event.reason] : "Request skipped";
  }
}

export function downloadJson(value: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
