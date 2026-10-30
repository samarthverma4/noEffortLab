import { useMemo, useState } from "react";
import { ReactFlow, Background, Controls, addEdge, applyNodeChanges, applyEdgeChanges, type Node, type Edge, type NodeChange, type EdgeChange, type Connection, MarkerType } from "@xyflow/react";
import { Plus, Trash2, Save } from "lucide-react";
import type { StudioProps } from "../../pages/Studio";
import type { AgentConfig } from "../../lib/api";

type Step = AgentConfig["flow"][number];

const toNodes = (flow: Step[]): Node[] =>
  flow.map((s, i) => ({
    id: s.id,
    position: { x: s.x ?? 80 + (i % 2) * 300, y: s.y ?? 40 + i * 140 },
    data: { label: <StepCard index={i} step={s} /> },
    style: { width: 250, padding: 0, border: "none", background: "transparent" },
  }));
const toEdges = (flow: Step[]): Edge[] =>
  flow.flatMap((s) => s.next.map((n) => ({ id: `${s.id}->${n}`, source: s.id, target: n, markerEnd: { type: MarkerType.ArrowClosed, color: "#a1a1aa" }, style: { stroke: "#a1a1aa", strokeWidth: 1.5 } })));

function StepCard({ index, step }: { index: number; step: Step }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-3 text-start shadow-sm">
      <p className="mono text-muted">Step {index + 1}</p>
      <p className="font-display font-semibold text-fg">{step.title}</p>
      <p className="mt-1 line-clamp-3 text-xs text-fg-2">{step.instruction}</p>
    </div>
  );
}

// Drag steps around, draw arrows between them, edit a step's words in the side panel.
export function FlowTab({ agent, save }: StudioProps) {
  const [flow, setFlow] = useState<Step[]>(agent.config.flow);
  const [selected, setSelected] = useState<string | null>(flow[0]?.id ?? null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [nodes, setNodes] = useState<Node[]>(() => toNodes(flow));
  const [edges, setEdges] = useState<Edge[]>(() => toEdges(flow));
  const dirty = useMemo(() => JSON.stringify(flow) !== JSON.stringify(agent.config.flow), [flow, agent.config.flow]);

  const sync = (next: Step[]) => {
    setFlow(next);
    setNodes((ns) => toNodes(next).map((n) => ({ ...n, position: ns.find((o) => o.id === n.id)?.position ?? n.position, selected: n.id === selected })));
    setEdges(toEdges(next));
  };

  const onNodesChange = (changes: NodeChange[]) => {
    setNodes((ns) => applyNodeChanges(changes, ns));
    for (const c of changes) {
      if (c.type === "position" && c.position && !c.dragging) setFlow((f) => f.map((s) => (s.id === c.id ? { ...s, x: Math.round(c.position!.x), y: Math.round(c.position!.y) } : s)));
      if (c.type === "select" && c.selected) setSelected(c.id);
    }
  };
  const onEdgesChange = (changes: EdgeChange[]) => {
    setEdges((es) => applyEdgeChanges(changes, es));
    const removed = changes.filter((c) => c.type === "remove").map((c) => c.id);
    if (removed.length) setFlow((f) => f.map((s) => ({ ...s, next: s.next.filter((n) => !removed.includes(`${s.id}->${n}`)) })));
  };
  const onConnect = (c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return;
    setEdges((es) => addEdge({ ...c, markerEnd: { type: MarkerType.ArrowClosed } }, es));
    setFlow((f) => f.map((s) => (s.id === c.source && !s.next.includes(c.target!) ? { ...s, next: [...s.next, c.target!] } : s)));
  };

  const step = flow.find((s) => s.id === selected);
  const update = (patch: Partial<Step>) => sync(flow.map((s) => (s.id === selected ? { ...s, ...patch } : s)));
  const add = () => {
    const id = `step_${Math.random().toString(36).slice(2, 7)}`;
    const last = flow[flow.length - 1];
    const next = [...flow.map((s) => (s.id === last?.id && !s.next.length ? { ...s, next: [id] } : s)), { id, title: "New step", instruction: "Describe what the assistant should do here.", next: [], x: (last?.x ?? 80) + 40, y: (last?.y ?? 0) + 150 }];
    sync(next);
    setSelected(id);
  };
  const del = () => {
    if (!step || flow.length <= 1) return;
    const next = flow.filter((s) => s.id !== step.id).map((s) => ({ ...s, next: s.next.filter((n) => n !== step.id) }));
    sync(next);
    setSelected(next[0]?.id ?? null);
  };
  const persist = async () => {
    setSaving(true);
    setMsg(null);
    try {
      await save({ ...agent.config, flow }, "Edited the conversation flow");
      setMsg("Saved and live.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <div className="card h-[560px] overflow-hidden" aria-label="Conversation flow canvas">
        <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} fitView proOptions={{ hideAttribution: true }}>
          <Background gap={22} color="#e3e1f0" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <aside className="card flex flex-col gap-3 p-4">
        <div className="flex gap-2">
          <button className="btn btn-ghost !py-1.5 text-sm" onClick={add}>
            <Plus className="size-4" /> Add step
          </button>
          <button className="btn btn-ghost !py-1.5 text-sm" onClick={del} disabled={!step || flow.length <= 1}>
            <Trash2 className="size-4" /> Remove
          </button>
        </div>
        {step ? (
          <>
            <label className="label" htmlFor="st-title">
              Step name
            </label>
            <input id="st-title" className="field" value={step.title} onChange={(e) => update({ title: e.target.value })} />
            <label className="label" htmlFor="st-ins">
              What the assistant does in this step
            </label>
            <textarea id="st-ins" className="field min-h-40" value={step.instruction} onChange={(e) => update({ instruction: e.target.value })} />
            <p className="text-sm text-muted">Drag from the edge of one step to another to set what comes next. Select an arrow and press Delete to remove it.</p>
          </>
        ) : (
          <p className="text-muted">Select a step to edit it.</p>
        )}
        <button className="btn btn-primary mt-auto justify-center" onClick={persist} disabled={!dirty || saving}>
          <Save className="size-4" /> {saving ? "Saving…" : "Save flow"}
        </button>
        {msg && <p className="text-sm text-fg-2">{msg}</p>}
      </aside>
    </div>
  );
}
