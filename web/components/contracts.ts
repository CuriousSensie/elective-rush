export type Preset = "semester" | "domino";
export type Policy = "fcfs" | "cgpa" | "band";
export type Queue = "heap" | "sorted" | "unsorted";
export type Demand = "even" | "skewed" | "adverse";
export type Rate = 0 | 10 | 25 | 40;
export type Slot = { day: string; start: string; end: string };

export interface Offering {
  id: string;
  title: string;
  group: string;
  capacity: number;
  color: string;
  slots: Slot[];
}

export interface Timetable {
  version: string;
  source: string;
  verified: boolean;
  offerings: Offering[];
}

export interface Settings {
  preset: Preset;
  students: number;
  seed: number;
  demand: Demand;
  policy: Policy;
  queue: Queue;
  drop_rate: Rate;
  domino: boolean;
  cutoff_week: number;
  timetable?: Timetable;
}

export interface Student {
  id: number;
  choices: [string, string, string];
  arrival: number;
  cgpa: number;
  eligible: string[];
  busy: Slot[];
}

export type Kind = "assign" | "upgrade" | "drop" | "skip" | "ignored";
export type Reason = "prerequisite" | "clash" | "already-seated" | "withdrawn" | "cutoff" | "no-seat";

export interface Event {
  kind: Kind;
  student: number;
  offering: string | null;
  previous: string | null;
  rank: number | null;
  week: number;
  chain: number | null;
  reason: Reason | null;
  eligible_queue?: { student: number; rank: number; seated_in: string | null }[];
}

export interface Metrics {
  total: number;
  seated: number;
  unseated: number;
  withdrawn: number;
  first_choice: number;
  chains: number[];
}

export interface Simulation {
  schema_version: 1;
  settings: Omit<Settings, "timetable">;
  timetable: Timetable;
  students: Student[];
  drops: { student: number; week: number; tick: number }[];
  events: Event[];
  allocations: Record<string, number[]>;
  waitlists: Record<string, number[]>;
  withdrawn: number[];
  metrics: Metrics;
}

export interface Comparison {
  schema_version: 1;
  policies: { policy: Policy; metrics: Metrics }[];
}

export const DEFAULT_SETTINGS: Settings = {
  preset: "semester", students: 372, seed: 251, demand: "skewed",
  policy: "fcfs", queue: "heap", drop_rate: 10, domino: false, cutoff_week: 9,
};

export const POLICY_LABELS: Record<Policy, string> = {
  fcfs: "First come, first served", cgpa: "CGPA first", band: "CGPA band + arrival",
};

export const QUEUE_LABELS: Record<Queue, string> = {
  heap: "Binary heap", sorted: "Sorted array", unsorted: "Unsorted array",
};

export const QUEUE_COLORS: Record<Queue, string> = {
  heap: "#28775c", sorted: "#6753a8", unsorted: "#9b5328",
};

export const REASON_LABELS: Record<Reason, string> = {
  prerequisite: "Prerequisite missing", clash: "Timetable clash",
  "already-seated": "Already holds a qualifying seat", withdrawn: "Student withdrew",
  cutoff: "Reallocation cutoff passed", "no-seat": "Student had no seat to drop",
};
