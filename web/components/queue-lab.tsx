"use client";

import { ArrowLeft, ArrowRight, Binary, Plus, RotateCcw, ScanLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { QUEUE_LABELS, type Queue } from "./contracts";

type Action = { kind: "insert"; priority: number } | { kind: "extract" };
type Node = { ticket: number; priority: number };
interface Frame {
  kind: "build" | "insert" | "extract";
  storage: Node[];
  front: Node | null;
  changed: Node | null;
  empty_extract: boolean;
}
const INITIAL = [45, 12, 31, 66, 24, 12, 53];

function position(index: number): [number, number] {
  const depth = Math.floor(Math.log2(index + 1));
  const column = index - (2 ** depth - 1);
  return [(column + .5) / (2 ** depth), (depth + .48) / 4];
}

function Storage({ frame, queue }: { frame: Frame; queue: Queue }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const paint = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, width * ratio);
      canvas.height = Math.max(1, height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.strokeStyle = "#75917a";
      ctx.lineWidth = 1.5;
      for (let index = 1; index < frame.storage.length; index++) {
        const parent = position(Math.floor((index - 1) / 2));
        const child = position(index);
        ctx.beginPath();
        ctx.moveTo(parent[0] * width, parent[1] * height);
        ctx.lineTo(child[0] * width, child[1] * height);
        ctx.stroke();
      }
    };
    const resize = new ResizeObserver(paint);
    resize.observe(canvas);
    paint();
    return () => resize.disconnect();
  }, [frame]);
  if (!frame.storage.length) return <p className="lab-empty">Queue empty. Insert a priority to continue.</p>;
  const tree = queue === "heap";
  return <div className={tree ? "lab-tree" : "lab-array"}>
    {tree && <canvas ref={ref} aria-hidden="true" />}
    <ol aria-label="Physical queue storage">
      {frame.storage.map((node, index) => {
        const [x, y] = position(index);
        return <li className={node.ticket === frame.front?.ticket ? "node-front" : ""}
          style={tree ? { left: `${x * 100}%`, top: `${y * 100}%` } : undefined}
          key={node.ticket} aria-label={`Index ${index}, priority ${node.priority}, ticket ${node.ticket}${node.ticket === frame.front?.ticket ? ", next out" : ""}`}>
          <strong>{node.priority}</strong><span>#{node.ticket}</span>
        </li>;
      })}
    </ol>
  </div>;
}

export default function QueueLab() {
  const [queue, setQueue] = useState<Queue>("heap");
  const [actions, setActions] = useState<Action[]>([{ kind: "insert", priority: 7 }, { kind: "extract" }]);
  const [frames, setFrames] = useState<Frame[]>([]);
  const [cursor, setCursor] = useState(0);
  const [priority, setPriority] = useState(15);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/engine/queue-trace", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
      body: JSON.stringify({ queue, initial: INITIAL, actions }),
    }).then(async response => {
      if (!response.ok) throw new Error("Could not load the queue trace.");
      setFrames(await response.json() as Frame[]);
      setLoading(false);
    }).catch((problem: unknown) => {
      if (!controller.signal.aborted) {
        setError(problem instanceof Error ? problem.message : "Queue trace unavailable.");
        setLoading(false);
      }
    });
    return () => controller.abort();
  }, [actions, queue]);
  function operate(action: Action) {
    setError("");
    setLoading(true);
    setActions([...actions.slice(0, cursor), action]);
    setCursor(cursor + 1);
  }
  const frame = frames[cursor];
  return <section className="panel research-panel queue-lab">
    <div className="section-title"><div className="section-heading"><ScanLine size={20} /><div><h2>Inside the queue</h2>
      <p>Inspect the real backing storage. Smaller values leave first, with ticket number breaking ties.</p></div></div></div>
    <div className="lab-tools">
      <label className="control"><span>Implementation</span><select value={queue} onChange={event => { setError(""); setLoading(true); setQueue(event.target.value as Queue); }}>
        {Object.entries(QUEUE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <form onSubmit={event => { event.preventDefault(); if (Number.isInteger(priority) && priority >= 1 && priority <= 99) operate({ kind: "insert", priority }); }}>
        <label className="control"><span>Priority</span><input aria-label="New item priority" type="number" min={1} max={99} required
          value={Number.isNaN(priority) ? "" : priority} onChange={event => setPriority(event.target.valueAsNumber)} /></label>
        <button className="button primary" type="submit" disabled={loading || !frame || frame.storage.length >= 15 || cursor >= 60}><Plus size={14} /> Insert</button>
      </form>
      <button type="button" className="button secondary" disabled={loading || !frame || cursor >= 60}
        onClick={() => operate({ kind: "extract" })}><ArrowRight size={14} /> Extract</button>
      <button type="button" className="button secondary" disabled={loading} onClick={() => {
        setCursor(0);
        if (actions.length) { setError(""); setLoading(true); setActions([]); }
      }}><RotateCcw size={14} /> Reset</button>
    </div>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {!frame && loading && <p className="lab-empty" role="status">Reading queue storage…</p>}
    {frame && <>
      <div className="lab-state"><span><Binary size={15} /> {queue === "heap" ? "BINARY TREE / ARRAY INDICES" : "ARRAY / STORAGE ORDER"}</span>
        <span>{frame.front ? `NEXT OUT: ${frame.front.priority} / #${frame.front.ticket}` : "QUEUE EMPTY"}</span></div>
      <Storage frame={frame} queue={queue} />
      <div className="lab-step">
        <button className="icon-button" aria-label="Previous queue operation" type="button" disabled={!cursor || loading} onClick={() => setCursor(cursor - 1)}><ArrowLeft size={14} /></button>
        <button className="icon-button" aria-label="Next queue operation" type="button" disabled={cursor >= frames.length - 1 || loading} onClick={() => setCursor(cursor + 1)}><ArrowRight size={14} /></button>
        <span>{cursor + 1} / {frames.length} · {frame.empty_extract ? "Queue was empty" : frame.changed ? `${frame.kind === "insert" ? "Inserted" : "Extracted"} ${frame.changed.priority} (#${frame.changed.ticket})` : "Built the queue"}</span>
      </div>
    </>}
  </section>;
}
