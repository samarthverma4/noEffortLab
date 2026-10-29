import { useEffect, useState } from "react";
import { FlaskConical, Check, X, Wand2, Loader2, ChevronDown } from "lucide-react";
import { api, type AgentRecord, type StressReport } from "../../lib/api";
import type { StudioProps } from "../../pages/Studio";

type Job = { done: number; total: number; running: boolean; error?: string } | null;

// Synthetic Indian callers stress-test the agent before it takes real calls.
export function ReadinessTab({ agent, setAgent }: StudioProps) {
  const [job, setJob] = useState<Job>(null);
  const [report, setReport] = useState<StressReport | null>(agent.readiness ?? null);
  const [fixing, setFixing] = useState<string | null>(null);
  const [applied, setApplied] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!job?.running) return;
    const t = setInterval(async () => {
      const r = await api<{ job: Job; report: StressReport | null }>(`/agents/${agent.id}/stress`).catch(() => null);
      if (!r) return;
      setJob(r.job);
      if (r.job && !r.job.running) {
        if (r.job.error) setErr(r.job.error);
        if (r.report) {
          setReport(r.report);
          setApplied([]);
          setAgent({ ...agent, readiness: r.report });
        }
      }
    }, 2500);
    return () => clearInterval(t);
  }, [job?.running, agent, setAgent]);

  const run = async () => {
    setErr(null);
    try {
      setJob(await api<Job>(`/agents/${agent.id}/stress`, { method: "POST", json: { count: 6 } }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const applyFix = async (id: string, instruction: string) => {
    setFixing(id);
    try {
      const r = await api<{ agent: AgentRecord }>(`/agents/${agent.id}/edit`, { method: "POST", json: { instruction } });
      setAgent({ ...r.agent, readiness: report ?? undefined });
      setApplied((a) => [...a, id]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setFixing(null);
    }
  };

  const score = report?.score ?? null;
  const tone = score == null ? "text-muted" : score >= 80 ? "text-peacock" : score >= 60 ? "text-marigold" : "text-kumkum";

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <section className="card self-start p-5 text-center">
        <p className="text-sm font-semibold text-muted">Readiness</p>
        <p className={`font-display text-7xl font-bold ${tone}`}>{score != null ? `${score}%` : "–"}</p>
        <p className="mt-2 text-ink-2">
          {score == null
            ? "Six pretend callers (an angry patient, a confused elderly caller, a fast Hinglish speaker, someone trying to trick it…) call your assistant. You see what went wrong before real callers do."
            : score >= 80
              ? "Ready for real callers."
              : "Fix the problems below, then test again."}
        </p>
        <button className="btn btn-primary mt-4" onClick={run} disabled={job?.running || !agent.elevenAgentId}>
          {job?.running ? <Loader2 className="size-4 animate-spin" /> : <FlaskConical className="size-4" />}
          {job?.running ? `Calling… ${job.done}/${job.total}` : report ? "Test again" : "Run the test"}
        </button>
        {report && <p className="mono mt-3 text-muted">Last run {new Date(report.at).toLocaleString("en-IN")}</p>}
        {err && (
          <p role="alert" className="mt-3 text-sm text-kumkum">
            {err}
          </p>
        )}
      </section>

      <div className="space-y-6">
        {report && report.fixes.length > 0 && (
          <section className="card p-5">
            <h2 className="text-xl font-bold">One-click fixes</h2>
            <ul className="mt-3 space-y-2">
              {report.fixes.map((f) => {
                const instruction = (f.patch as { instruction?: string })?.instruction ?? f.title;
                return (
                  <li key={f.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-chalk p-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{f.title}</p>
                      <p className="text-sm text-muted">{f.why}</p>
                    </div>
                    {applied.includes(f.id) ? (
                      <span className="flex items-center gap-1 text-peacock">
                        <Check className="size-4" /> Applied
                      </span>
                    ) : (
                      <button className="btn btn-voice !py-1.5 text-sm" disabled={!!fixing} onClick={() => applyFix(f.id, instruction)}>
                        {fixing === f.id ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />} Fix it
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {applied.length > 0 && <p className="mt-3 text-sm text-ink-2">Fixes are live. Run the test again to see the new score.</p>}
          </section>
        )}
        {report && (
          <section className="space-y-3">
            {report.results.map((r) => (
              <details key={r.persona.id} className="card group p-4">
                <summary className="flex cursor-pointer list-none items-center gap-3">
                  <span className={`grid size-8 place-items-center rounded-full ${r.passed ? "bg-peacock-soft text-peacock" : "bg-kumkum-soft text-kumkum"}`}>{r.passed ? <Check className="size-4" /> : <X className="size-4" />}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{r.persona.name}</p>
                    <p className="truncate text-sm text-muted">{r.persona.description}</p>
                  </div>
                  <span className="mono">{r.score}</span>
                  <ChevronDown className="size-4 transition group-open:rotate-180" />
                </summary>
                <div className="mt-3 space-y-3 border-t border-line pt-3">
                  <p className="text-sm">
                    <span className="font-semibold">Should: </span>
                    {r.persona.expectation}
                  </p>
                  {r.failures.length > 0 && (
                    <ul className="list-disc space-y-1 pl-5 text-sm text-kumkum">
                      {r.failures.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  )}
                  <ol className="max-h-72 space-y-1.5 overflow-y-auto text-sm">
                    {r.transcript.map((t, i) => (
                      <li key={i} className={`rounded-lg px-3 py-1.5 ${t.role === "agent" ? "bg-marigold-soft" : "bg-chalk"}`}>
                        <span className="font-semibold">{t.role === "agent" ? "Assistant" : "Caller"}: </span>
                        {t.message}
                      </li>
                    ))}
                  </ol>
                  <p className="mono text-muted">{r.engine === "elevenlabs" ? "Simulated on ElevenLabs with your live agent" : "Simulated with a text fallback"}</p>
                </div>
              </details>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
