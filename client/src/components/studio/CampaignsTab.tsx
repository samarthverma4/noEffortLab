import { useEffect, useState } from "react";
import Papa from "papaparse";
import { Upload, Megaphone, Clock } from "lucide-react";
import { api, type CampaignRecord } from "../../lib/api";
import { getPack } from "../../../../server/src/lib/packs";
import type { StudioProps } from "../../pages/Studio";

type Row = { phone: string; name?: string };

// Upload a CSV, call everyone in sequence, track status. Calling hours follow the industry pack.
export function CampaignsTab({ agent }: StudioProps) {
  const [camps, setCamps] = useState<CampaignRecord[] | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const hours = getPack(agent.config.pack).outboundHours ?? { start: 9, end: 21 };

  const load = () => api<CampaignRecord[]>(`/agents/${agent.id}/campaigns`).then(setCamps).catch((e) => setErr(e.message));
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.id]);

  const parse = (f: File) => {
    setErr(null);
    Papa.parse<Record<string, string>>(f, {
      header: true,
      skipEmptyLines: true,
      complete: (r) => {
        const key = (row: Record<string, string>, ...names: string[]) => Object.entries(row).find(([k]) => names.includes(k.trim().toLowerCase()))?.[1]?.trim();
        const out = r.data
          .map((row) => ({ phone: (key(row, "phone", "phone_number", "number", "mobile") ?? "").replace(/[^\d+]/g, ""), name: key(row, "name", "full_name", "customer") }))
          .map((x) => ({ ...x, phone: /^\d{10}$/.test(x.phone) ? `+91${x.phone}` : x.phone }))
          .filter((x) => x.phone);
        if (!out.length) setErr("No phone numbers found. The file needs a column called phone (and optionally name).");
        setRows(out.slice(0, 500));
        if (!name) setName(f.name.replace(/\.csv$/i, ""));
      },
      error: () => setErr("Could not read that file. Save it as CSV and try again."),
    });
  };

  const launch = async () => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const r = await api<{ campaign: CampaignRecord; deferred: boolean }>(`/agents/${agent.id}/campaigns`, { method: "POST", json: { name, recipients: rows, consent } });
      setMsg(
        r.campaign.simulated
          ? "Saved as a practice run: connect a phone number in Share & phone to place real calls."
          : r.deferred
            ? `It's outside calling hours, so calls start at ${new Date(r.campaign.scheduledFor!).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", timeStyle: "short", dateStyle: "medium" })}.`
            : "Calls are starting.",
      );
      setRows([]);
      setName("");
      setConsent(false);
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
      <section className="card space-y-4 p-5">
        <h2 className="text-xl font-bold">Call a list</h2>
        <p className="text-ink-2">Reminders, follow-ups or lead calls. Upload a CSV with a <code className="mono">phone</code> column and an optional <code className="mono">name</code> column; 10-digit numbers are treated as Indian (+91).</p>
        <p className="flex items-center gap-2 rounded-xl bg-chalk p-3 text-sm">
          <Clock className="size-4" /> Calls only go out between {hours.start}:00 and {hours.end > 12 ? `${hours.end - 12}:00 PM` : `${hours.end}:00`} IST ({getPack(agent.config.pack).label} rules). Later uploads wait for the next morning.
        </p>
        <label className="btn btn-ghost w-fit cursor-pointer">
          <Upload className="size-4" /> Choose CSV file
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => e.target.files?.[0] && parse(e.target.files[0])} />
        </label>
        {rows.length > 0 && (
          <>
            <p className="font-semibold">{rows.length} people</p>
            <ul className="max-h-48 overflow-y-auto rounded-xl bg-chalk p-2 text-sm">
              {rows.slice(0, 50).map((r, i) => (
                <li key={i} className="mono flex gap-3 px-2 py-0.5">
                  <span>{r.phone}</span>
                  <span className="text-muted">{r.name}</span>
                </li>
              ))}
              {rows.length > 50 && <li className="px-2 text-muted">…and {rows.length - 50} more</li>}
            </ul>
            <input className="field" placeholder="Campaign name" aria-label="Campaign name" value={name} onChange={(e) => setName(e.target.value)} />
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>Everyone on this list has agreed to be contacted by us, and no number is on the DND registry for promotional calls.</span>
            </label>
            <button className="btn btn-primary" disabled={busy || !consent || !name.trim()} onClick={launch}>
              <Megaphone className="size-4" /> {busy ? "Starting…" : `Call ${rows.length} people`}
            </button>
          </>
        )}
        {msg && <p className="text-sm text-peacock">{msg}</p>}
        {err && (
          <p role="alert" className="text-sm text-kumkum">
            {err}
          </p>
        )}
      </section>

      <section className="card p-5">
        <h2 className="text-xl font-bold">Campaigns</h2>
        {!camps && <p className="mt-3 text-muted">Loading…</p>}
        {camps?.length === 0 && <p className="mt-3 text-muted">No campaigns yet.</p>}
        <ul className="mt-3 space-y-3">
          {camps?.map((c) => {
            const done = c.recipients.filter((r) => ["completed", "failed", "voicemail", "no_response"].includes(r.status)).length;
            return (
              <li key={c.id} className="rounded-xl bg-chalk p-3">
                <div className="flex items-center gap-2">
                  <p className="font-semibold">{c.name}</p>
                  <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-xs font-semibold capitalize">{c.status.replace(/_/g, " ")}</span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-white">
                  <div className="h-2 rounded-full bg-peacock" style={{ width: `${(done / Math.max(1, c.recipients.length)) * 100}%` }} />
                </div>
                <p className="mono mt-1 text-muted">
                  {done}/{c.recipients.length} finished{c.scheduledFor ? ` · starts ${new Date(c.scheduledFor).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" })}` : ""}
                </p>
                <details className="mt-1 text-sm">
                  <summary className="cursor-pointer text-ink-2">People</summary>
                  <ul className="mt-1 max-h-40 overflow-y-auto">
                    {c.recipients.map((r) => (
                      <li key={r.phone} className="mono flex gap-3">
                        <span>{r.phone}</span>
                        <span className="text-muted">{r.name}</span>
                        <span className="ml-auto capitalize">{r.status.replace(/_/g, " ")}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
