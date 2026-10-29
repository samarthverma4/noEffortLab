import { useEffect, useState } from "react";
import { Copy, Check, Phone, PhoneOutgoing, ExternalLink, Plus } from "lucide-react";
import { api, type AgentRecord, type PhoneNumber } from "../../lib/api";
import type { StudioProps } from "../../pages/Studio";

function CopyBox({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="label">{label}</p>
      <div className="mt-1 flex gap-2">
        <code className="mono block flex-1 overflow-x-auto whitespace-pre rounded-xl bg-chalk p-3">{value}</code>
        <button
          className="btn btn-ghost self-start"
          aria-label={`Copy ${label}`}
          onClick={async () => {
            await navigator.clipboard.writeText(value).catch(() => {});
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check className="size-4 text-peacock" /> : <Copy className="size-4" />}
        </button>
      </div>
    </div>
  );
}

export function ShareTab({ agent, setAgent }: StudioProps) {
  const origin = window.location.origin;
  const link = `${origin}/talk/${agent.slug}`;
  const embed = `<script src="${origin}/widget.js" data-agent="${agent.slug}" async></script>`;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="card space-y-4 p-5">
        <h2 className="text-xl font-bold">On the web</h2>
        <CopyBox label="Shareable test link" value={link} />
        <a className="btn btn-ghost w-fit" href={link} target="_blank" rel="noreferrer">
          <ExternalLink className="size-4" /> Open the page
        </a>
        <CopyBox label="Website widget: paste before </body>" value={embed} />
        <p className="text-sm text-muted">Adds a “Talk to us” button at the bottom corner of your site. Visitors talk in the browser; no app needed.</p>
      </section>
      <PhoneSetup agent={agent} setAgent={setAgent} />
    </div>
  );
}

function PhoneSetup({ agent, setAgent }: { agent: AgentRecord; setAgent: (a: AgentRecord) => void }) {
  const [numbers, setNumbers] = useState<PhoneNumber[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [to, setTo] = useState("");
  const [calling, setCalling] = useState(false);
  const [called, setCalled] = useState<string | null>(null);
  const load = () => api<PhoneNumber[]>("/phone-numbers").then(setNumbers).catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, []);

  const assign = async (id: string) => {
    setErr(null);
    try {
      setAgent(await api<AgentRecord>(`/agents/${agent.id}/phone`, { method: "POST", json: { phoneNumberId: id } }));
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const call = async () => {
    setCalling(true);
    setErr(null);
    setCalled(null);
    try {
      await api(`/agents/${agent.id}/call`, { method: "POST", json: { to } });
      setCalled(`Calling ${to}… pick up and talk to your assistant.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setCalling(false);
    }
  };
  const mine = numbers?.find((n) => n.id === agent.phoneNumberId);

  return (
    <section className="card space-y-4 p-5">
      <h2 className="text-xl font-bold">On the phone</h2>
      {mine ? (
        <div className="rounded-xl bg-peacock-soft p-4 text-peacock">
          <p className="flex items-center gap-2 font-semibold">
            <Phone className="size-4" /> Answering calls on {mine.number}
          </p>
          <p className="text-sm">Calls to this number go to your assistant ({mine.provider}).</p>
        </div>
      ) : (
        <p className="text-ink-2">Connect a phone number so callers can reach your assistant, and so it can call people back.</p>
      )}

      {numbers && numbers.length > 0 && (
        <ul className="space-y-2">
          {numbers.map((n) => (
            <li key={n.id} className="flex items-center gap-3 rounded-xl bg-chalk px-3 py-2">
              <span className="mono flex-1">
                {n.number} <span className="text-muted">{n.label}</span>
              </span>
              {n.id === agent.phoneNumberId ? (
                <span className="text-sm text-peacock">Connected</span>
              ) : (
                <button className="btn btn-ghost !py-1 text-sm" onClick={() => assign(n.id)}>
                  Use for this assistant
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {numbers?.length === 0 && !adding && <p className="text-sm text-muted">No phone numbers on the ElevenLabs account yet.</p>}
      {adding ? <AddNumber onDone={() => (setAdding(false), load())} /> : (
        <button className="btn btn-ghost" onClick={() => setAdding(true)}>
          <Plus className="size-4" /> Connect a number
        </button>
      )}

      {mine && (
        <div className="space-y-2 border-t border-line pt-4">
          <p className="label">Have it call you</p>
          <div className="flex gap-2">
            <input className="field" placeholder="+919876543210" aria-label="Number to call" value={to} onChange={(e) => setTo(e.target.value.replace(/[^\d+]/g, ""))} />
            <button className="btn btn-voice" onClick={call} disabled={calling || to.length < 8}>
              <PhoneOutgoing className="size-4" /> Call
            </button>
          </div>
          {called && <p className="text-sm text-peacock">{called}</p>}
        </div>
      )}
      {err && (
        <p role="alert" className="text-sm text-kumkum">
          {err}
        </p>
      )}
      <details className="text-sm text-ink-2">
        <summary className="cursor-pointer font-semibold">No number yet?</summary>
        <p className="mt-2">
          Use “Simulate a phone call” in Talk & tweak: it runs the same assistant with phone settings and the call shows up in Calls marked as a phone test. For an Indian +91 number, connect an Exotel virtual number here (ElevenLabs supports Exotel natively); KYC usually takes 1–3 working days.
        </p>
      </details>
    </section>
  );
}

function AddNumber({ onDone }: { onDone: () => void }) {
  const [provider, setProvider] = useState<"twilio" | "exotel">("twilio");
  const [f, setF] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const field = (k: string, label: string, type = "text") => (
    <input className="field" type={type} placeholder={label} aria-label={label} value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} autoComplete="off" />
  );
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api("/phone-numbers", { method: "POST", json: { provider, ...f } });
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 rounded-xl border border-line p-3">
      <div className="flex gap-2">
        {(["twilio", "exotel"] as const).map((p) => (
          <button key={p} aria-pressed={provider === p} onClick={() => setProvider(p)} className={`rounded-full border px-3 py-1 text-sm capitalize ${provider === p ? "border-ink bg-ink text-white" : "border-line"}`}>
            {p === "exotel" ? "Exotel (India +91)" : "Twilio"}
          </button>
        ))}
      </div>
      {field("phoneNumber", "Phone number with country code")}
      {field("label", "Label, e.g. Clinic front desk")}
      {provider === "twilio" ? (
        <>
          {field("sid", "Twilio Account SID")}
          {field("token", "Twilio Auth Token", "password")}
        </>
      ) : (
        <>
          {field("accountSid", "Exotel Account SID")}
          {field("apiKey", "Exotel API key")}
          {field("apiToken", "Exotel API token", "password")}
          {field("appId", "Exotel App (flow) ID")}
          {field("apiSubdomain", "API subdomain (api.exotel.com or api.in.exotel.com)")}
        </>
      )}
      <p className="text-xs text-muted">These go straight to ElevenLabs and are not stored by VoiceForge.</p>
      <div className="flex gap-2">
        <button className="btn btn-primary" onClick={submit} disabled={busy || !f.phoneNumber}>
          Connect
        </button>
        <button className="btn btn-ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
      {err && <p className="text-sm text-kumkum">{err}</p>}
    </div>
  );
}
