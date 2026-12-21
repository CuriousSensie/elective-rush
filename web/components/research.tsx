"use client";

import { ArrowDownToLine, ArrowRight, BarChart3, Binary, Clock3, FlaskConical, GitCompareArrows, ListOrdered } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import QueueLab from "./queue-lab";
import { POLICY_LABELS, QUEUE_COLORS, QUEUE_LABELS, type Comparison, type Queue } from "./contracts";

interface Row {
  queue: Queue; size: number; pattern: string; workload: string;
  status: "complete" | "timeout"; repetitions: number; median_ns: number | null;
}

interface Benchmarks {
  metadata: { python: string; cpu: string; repetitions: number; timeout_seconds: number; seed: number; preset: string };
  rows: Row[];
}

const QUEUES = ["unsorted", "sorted", "heap"] as const;
const WORKLOADS: Record<string, string> = {
  build: "Build", insert: "Insert", extract: "Extract", "80/20": "80% insert / 20% extract",
  "50/50": "50% insert / 50% extract", "20/80": "20% insert / 80% extract", stress: "100,000 operations",
};

function readableTime(ns: number) {
  return ns >= 1e9 ? `${(ns / 1e9).toFixed(2)} s` :
    ns >= 1e6 ? `${(ns / 1e6).toFixed(2)} ms` : `${(ns / 1000).toFixed(2)} µs`;
}

function TimingChart({ rows, stress }: { rows: Row[]; stress: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const sizes = [...new Set(rows.map(row => row.size))].sort((a, b) => a - b);
    const present = rows.filter((row): row is Row & { median_ns: number } => row.median_ns !== null);
    const paint = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const scale = Math.min(window.devicePixelRatio, 2);
      canvas.width = Math.max(1, Math.floor(width * scale));
      canvas.height = Math.max(1, Math.floor(height * scale));
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      if (!present.length || width < 160) return;
      const left = 58, right = width - 24, top = 24, bottom = height - 37;
      const min = Math.floor(Math.log10(Math.min(...present.map(row => row.median_ns))));
      const max = Math.max(min + 1, Math.ceil(Math.log10(Math.max(...present.map(row => row.median_ns)))));
      const x = (index: number, count: number) => left + (right - left) * (index + .5) / count;
      const y = (ns: number) => bottom - (Math.log10(ns) - min) / (max - min) * (bottom - top);
      ctx.font = "10px 'IBM Plex Mono', monospace";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      for (let tick = min; tick <= max; tick++) {
        const line = y(10 ** tick);
        ctx.strokeStyle = "#cdd9cb";
        ctx.setLineDash([3, 6]);
        ctx.beginPath(); ctx.moveTo(left, line); ctx.lineTo(right, line); ctx.stroke();
        ctx.fillStyle = "#506257";
        ctx.fillText(readableTime(10 ** tick).replace(".00", ""), left - 9, line);
      }
      ctx.setLineDash([]);
      ctx.textAlign = "center";
      if (stress) {
        present.forEach((row, index) => {
          const center = x(index, present.length);
          const bar = Math.min(46, (right - left) / present.length / 2);
          ctx.fillStyle = QUEUE_COLORS[row.queue];
          ctx.fillRect(center - bar / 2, y(row.median_ns), bar, bottom - y(row.median_ns));
          ctx.fillStyle = "#506257";
          ctx.fillText(QUEUE_LABELS[row.queue], center, bottom + 17);
        });
        return;
      }
      sizes.forEach((size, index) => {
        ctx.fillStyle = "#506257";
        ctx.fillText(size.toLocaleString(), x(index, sizes.length), bottom + 17);
      });
      for (const queue of QUEUES) {
        ctx.strokeStyle = QUEUE_COLORS[queue];
        ctx.fillStyle = QUEUE_COLORS[queue];
        ctx.lineWidth = 2;
        ctx.beginPath();
        let connected = false;
        for (const [index, size] of sizes.entries()) {
          const item = present.find(row => row.queue === queue && row.size === size);
          if (!item) { connected = false; continue; }
          if (connected) ctx.lineTo(x(index, sizes.length), y(item.median_ns));
          else ctx.moveTo(x(index, sizes.length), y(item.median_ns));
          connected = true;
        }
        ctx.stroke();
        for (const item of present.filter(row => row.queue === queue)) {
          ctx.beginPath(); ctx.arc(x(sizes.indexOf(item.size), sizes.length), y(item.median_ns), 4, 0, 2 * Math.PI); ctx.fill();
        }
      }
    };
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    paint();
    return () => observer.disconnect();
  }, [rows, stress]);
  return <canvas ref={ref} className="timing-chart" role="img" aria-label="Median measured duration by input size, logarithmic time scale. Exact values are in the table below." />;
}

export function BenchmarkPage() {
  const [data, setData] = useState<Benchmarks>();
  const [error, setError] = useState("");
  const [workload, setWorkload] = useState("extract");
  const [pattern, setPattern] = useState("random");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/benchmarks/benchmarks.json", { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("The benchmark export could not be loaded.");
        setData(await response.json() as Benchmarks);
      }).catch((problem: unknown) => { if (!controller.signal.aborted) setError(problem instanceof Error ? problem.message : "Benchmark data unavailable."); });
    return () => controller.abort();
  }, []);
  if (error) return <div className="panel placeholder" role="alert">{error}</div>;
  if (!data) return <div className="panel placeholder" role="status">Loading measured results…</div>;
  const patterns = [...new Set(data.rows.filter(row => row.workload === workload).map(row => row.pattern))];
  const activePattern = patterns.includes(pattern) ? pattern : patterns[0];
  const rows = data.rows.filter(row => row.workload === workload && row.pattern === activePattern);
  const sizes = [...new Set(rows.map(row => row.size))].sort((a, b) => a - b);
  return <section className="panel research-panel">
    <div className="section-title"><div className="section-heading"><BarChart3 size={21} /><div><h2>Queue runtime</h2>
      <p>One workload, three implementations. Time shown on a logarithmic scale.</p></div></div>
      <a className="button secondary" download href="/benchmarks/benchmarks.csv"><ArrowDownToLine size={15} /> Download CSV</a>
    </div>
    <div className="chart-controls">
      <label className="control"><span>Workload</span><select value={workload} onChange={event => setWorkload(event.target.value)}>
        {Object.entries(WORKLOADS).filter(([key]) => data.rows.some(row => row.workload === key)).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select></label>
      <label className="control"><span>Input order</span><select value={activePattern} onChange={event => setPattern(event.target.value)}>
        {patterns.map(value => <option value={value} key={value}>{value.replace("-", " ")}</option>)}
      </select></label>
    </div>
    <div className="chart-key">{QUEUES.map(queue => <span key={queue}><i style={{ background: QUEUE_COLORS[queue] }} />{QUEUE_LABELS[queue]}</span>)}</div>
    <TimingChart rows={rows} stress={workload === "stress"} />
    <div className="benchmark-facts"><Clock3 size={15} /> Python {data.metadata.python} · seed {data.metadata.seed} · {data.metadata.repetitions} repetitions · {data.metadata.timeout_seconds}s case cap <span>{data.metadata.cpu}</span></div>
    <div className="table-scroll"><table><thead><tr><th scope="col">{["build", "insert", "extract"].includes(workload) ? "Requests" : "Initial size"}</th>{QUEUES.map(queue => <th scope="col" key={queue}>{QUEUE_LABELS[queue]}</th>)}</tr></thead>
      <tbody>{sizes.map(size => <tr key={size}><th scope="row">{size.toLocaleString()}</th>{QUEUES.map(queue => {
        const row = rows.find(item => item.queue === queue && item.size === size);
        return <td key={queue}>{!row ? "—" : row.median_ns === null ? `Timeout (${row.repetitions}/${data.metadata.repetitions})` : readableTime(row.median_ns)}</td>;
      })}</tr>)}</tbody></table></div>
    <div className="research-downloads"><a className="text-button" href="/benchmarks/queue-runtime.pdf" download>Download runtime figure <ArrowDownToLine size={14} /></a>
      <a className="text-button" href="/benchmarks/input-order-and-stress.pdf" download>Download stress figure <ArrowDownToLine size={14} /></a>
      <a className="text-button" href="/benchmarks/allocation-outcomes.pdf" download>Download allocation figure <ArrowDownToLine size={14} /></a>
      <a className="text-button" href="/benchmarks/allocation-outcomes.csv" download>Download allocation CSV <ArrowDownToLine size={14} /></a></div>
  </section>;
}

export function ComparisonPanel({ data }: { data: Comparison }) {
  return <section className="panel comparison-panel"><div className="section-title"><div className="section-heading"><GitCompareArrows size={19} /><div><h2>Compare policies</h2>
    <p>Same students, ranked choices, and scheduled drop requests.</p></div></div></div>
    <div className="comparison-grid">
      {data.policies.map(({ policy, metrics }) => {
        const share = Math.round(metrics.first_choice / metrics.total * 100);
        return <article key={policy}><h3>{POLICY_LABELS[policy]}</h3><strong>{share}%</strong><span>first-choice allocation</span>
          <div className="compare-bar"><i style={{ width: `${share}%` }} /></div>
          <dl><div><dt>Seated</dt><dd>{metrics.seated}</dd></div><div><dt>Unseated</dt><dd>{metrics.unseated}</dd></div>
            <div><dt>Withdrawn</dt><dd>{metrics.withdrawn}</dd></div><div><dt>Longest chain</dt><dd>{Math.max(0, ...metrics.chains)}</dd></div></dl>
        </article>;
      })}
    </div>
  </section>;
}

export function MethodologyPage() {
  const contents = [
    { icon: ListOrdered, title: "Registration", summary: "Each student ranks three offerings. The highest-priority eligible request with an open seat is considered first, with preference rank resolving that student’s simultaneous requests.", detail: "Requests are checked against prerequisites and occupied timetable slots. Each semester offering has 50 seats." },
    { icon: GitCompareArrows, title: "Priority policies", summary: "FCFS uses request time. CGPA first uses descending CGPA, then request time. The band policy groups CGPAs at 2.50, 3.00 and 3.50, then uses arrival time within each band.", detail: "Student ID provides the final tie-breaker." },
    { icon: FlaskConical, title: "Drop and domino", summary: "A drop permanently withdraws the student. Before the cutoff, the next eligible student can claim the vacancy. Domino mode allows an already-seated student to move up their list.", detail: "Each move may open another seat. The chain ends when a seat remains open or an unseated student fills it." },
    { icon: Binary, title: "What the benchmark measures", summary: "Each comparison replays an identical operation trace. The median uses seven timed repetitions, with workload generation kept outside the timed region.", detail: "The course scenario uses randomized students and prerequisites. Schedule provenance appears in the simulator." },
  ];
  return <div className="methodology"><div className="method-grid">
    {contents.map(({ icon: Icon, title, summary, detail }) => <article className="panel method-card" key={title}><Icon size={22} /><h2>{title}</h2><p>{summary}</p><p>{detail}</p></article>)}
  </div><QueueLab /><section className="panel research-panel">
    <div className="section-heading"><Binary size={20} /><h2>Complexity by operation</h2></div>
    <div className="table-scroll"><table><thead><tr><th>Implementation</th><th>Build</th><th>Insert</th><th>Extract</th><th>Space</th></tr></thead>
    <tbody><tr><th>Unsorted array</th><td>O(n)</td><td>O(1) amortized</td><td>O(n)</td><td>O(n)</td></tr>
    <tr><th>Sorted array</th><td>O(n log n)</td><td>O(n)</td><td>O(1) amortized</td><td>O(n)</td></tr>
    <tr><th>Binary heap</th><td>O(n)</td><td>O(log n)*</td><td>O(log n)*</td><td>O(n)</td></tr></tbody></table></div>
    <p className="subtle">* Heap bounds count comparisons and moves, with amortized list storage management. Array build times show worst-case bounds.</p>
    <a className="text-button" href="/benchmarks/report.md" download>Download project report <ArrowRight size={15} /></a>
  </section></div>;
}
