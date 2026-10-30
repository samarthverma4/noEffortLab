import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { MoreHorizontal, Pin, PinOff, Pencil, Lock, LockOpen, Upload, Archive, Trash2, Check } from "lucide-react";
import { api, type AgentRecord } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { emitAgent } from "../lib/agentEvents";

const nameOf = (a: AgentRecord) => a.config.name || a.brief.slice(0, 40);

// Recent agents in the sidebar: pinned first, archived hidden, each with a ⋯ menu.
export function AgentList({ agents, query }: { agents: AgentRecord[] | null; query: string }) {
  const { t } = useI18n();
  const [err, setErr] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const shown = (agents ?? [])
    .filter((a) => !a.archived && (!q || nameOf(a).toLowerCase().includes(q)))
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

  return (
    <>
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pb-3">
        {agents && shown.length === 0 && <li className="px-2.5 py-1.5 text-sm text-muted">{t.sideNoAgents}</li>}
        {shown.map((a) => (
          <AgentRow key={a.id} agent={a} onError={setErr} />
        ))}
      </ul>
      {err && (
        <p role="alert" className="mx-1 mb-2 rounded-lg bg-bad-soft px-2.5 py-1.5 text-xs text-bad">
          {err}
        </p>
      )}
    </>
  );
}

async function patch(a: AgentRecord, body: Partial<Pick<AgentRecord, "pinned" | "archived" | "locked">> & { name?: string }) {
  const rec = await api<AgentRecord>(`/agents/${a.id}`, { method: "PATCH", json: body });
  emitAgent({ agent: rec });
}

// Room the name leaves for the icons on its right, so a long name truncates instead of running
// under them. At rest only the lock and a pinned pin show; on hover (or with the menu open) the
// ⋯ and pin buttons are added. Widths: buttons 28px, lock 14px, gaps 2px, inset 4px.
function pad(agent: AgentRecord, menu: boolean) {
  const lock = agent.locked ? 18 : 0;
  const rest = (agent.locked || agent.pinned ? 4 : 0) + lock + (agent.pinned ? 28 : 0) + 8;
  const hover = 4 + lock + 58 + 8;
  return { "--pad-rest": `${menu ? hover : rest}px`, "--pad-hover": `${hover}px` } as CSSProperties;
}

function AgentRow({ agent, onError }: { agent: AgentRecord; onError: (e: string | null) => void }) {
  const { t } = useI18n();
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const more = useRef<HTMLButtonElement | null>(null);

  const run = async (fn: () => Promise<void>) => {
    onError(null);
    try {
      await fn();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };

  if (renaming) return <RenameRow agent={agent} onDone={(name) => (setRenaming(false), name && run(() => patch(agent, { name })))} />;

  return (
    <li className="group relative">
      <NavLink
        to={`/agents/${agent.id}`}
        style={pad(agent, menu)}
        className={({ isActive }) =>
          `flex h-9 items-center gap-1.5 rounded-lg pl-2.5 pr-[var(--pad-rest)] text-[0.94rem] group-hover:pr-[var(--pad-hover)] group-focus-within:pr-[var(--pad-hover)] [@media(hover:none)]:pr-[var(--pad-hover)] ${isActive || menu ? "bg-black/[0.06]" : "hover:bg-black/5"}`
        }
      >
        <span className="truncate">{nameOf(agent)}</span>
      </NavLink>
      <span className="absolute inset-y-0 right-1 flex items-center gap-0.5">
        {agent.locked && <Lock className="mr-0.5 size-3.5 text-muted" aria-label={t.mLocked} />}
        <span className={`flex items-center gap-0.5 ${menu ? "" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"}`}>
          <button ref={more} className="icon-btn !size-7 !rounded-md" onClick={() => setMenu((m) => !m)} aria-label={t.mMore.replace("{name}", nameOf(agent))} aria-haspopup="menu" aria-expanded={menu}>
            <MoreHorizontal className="size-4" />
          </button>
        </span>
        <button
          className={`icon-btn !size-7 !rounded-md ${agent.pinned || menu ? "" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"}`}
          onClick={() => run(() => patch(agent, { pinned: !agent.pinned }))}
          aria-label={agent.pinned ? t.mUnpin : t.mPin}
          title={agent.pinned ? t.mUnpin : t.mPin}
        >
          <Pin className={`size-4 ${agent.pinned ? "fill-current text-fg" : ""}`} />
        </button>
      </span>

      {menu && (
        <RowMenu
          anchor={more.current}
          agent={agent}
          onClose={() => setMenu(false)}
          onRename={() => setRenaming(true)}
          onAction={(body) => run(() => patch(agent, body))}
          onDelete={() => setConfirmDelete(true)}
        />
      )}
      {confirmDelete && <DeleteDialog agent={agent} onClose={() => setConfirmDelete(false)} onError={onError} />}
    </li>
  );
}

function RenameRow({ agent, onDone }: { agent: AgentRecord; onDone: (name: string | null) => void }) {
  const { t } = useI18n();
  const [value, setValue] = useState(nameOf(agent));
  const done = useRef(false);
  const finish = (name: string | null) => {
    if (done.current) return; // Enter commits, then the blur that follows must not commit again
    done.current = true;
    onDone(name && name.trim() && name.trim() !== agent.config.name ? name.trim() : null);
  };
  return (
    <li className="px-0.5">
      <input
        autoFocus
        onFocus={(e) => e.target.select()}
        value={value}
        maxLength={80}
        aria-label={t.mRename}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish(value);
          if (e.key === "Escape") finish(null);
        }}
        onBlur={() => finish(value)}
        className="h-9 w-full rounded-lg border border-fg/25 bg-white px-2 text-[0.94rem] outline-none"
      />
    </li>
  );
}

type MenuProps = {
  anchor: HTMLElement | null;
  agent: AgentRecord;
  onClose: () => void;
  onRename: () => void;
  onAction: (body: { pinned?: boolean; archived?: boolean; locked?: boolean }) => void;
  onDelete: () => void;
};

// Rendered in a portal with fixed positioning so the sidebar's scrolling list does not clip it.
function RowMenu({ anchor, agent, onClose, onRename, onAction, onDelete }: MenuProps) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);

  useLayoutEffect(() => {
    if (!anchor || !box.current) return;
    const r = anchor.getBoundingClientRect();
    const h = box.current.offsetHeight;
    const w = box.current.offsetWidth;
    const below = r.bottom + 6 + h <= window.innerHeight - 8;
    setPos({ top: below ? r.bottom + 6 : Math.max(8, r.top - h - 6), left: Math.max(8, Math.min(r.left - 8, window.innerWidth - w - 8)) });
    box.current.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
  }, [anchor]);

  useEffect(() => {
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && !anchor?.contains(e.target as Node) && onClose();
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      onClose();
      anchor?.focus();
    };
    const gone = () => onClose();
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", gone);
    document.addEventListener("scroll", gone, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("resize", gone);
      document.removeEventListener("scroll", gone, true);
    };
  }, [anchor, onClose]);

  // Arrow keys move between items, like a native menu.
  const arrows = (e: ReactKeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(box.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  };

  const act = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const share = async () => {
    const url = `${window.location.origin}/talk/${agent.slug}`;
    // Phones get the native share sheet (WhatsApp etc.); everyone else gets the link copied.
    if (navigator.share && window.matchMedia("(hover: none)").matches) {
      onClose();
      await navigator.share({ title: nameOf(agent), url }).catch(() => {});
      return;
    }
    const ok = await copyText(url);
    setCopied(ok ? "ok" : "fail");
    if (ok) setTimeout(onClose, 1100); // on failure the link stays on screen to copy by hand
  };

  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label={nameOf(agent)}
      onKeyDown={arrows}
      className="fixed z-[60] w-56 rounded-2xl border border-line bg-white p-1.5 shadow-[0_8px_30px_rgba(17,17,20,0.12)]"
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
    >
      <MenuItem icon={Pencil} label={t.mRename} onClick={act(onRename)} disabled={agent.locked} />
      <MenuItem icon={agent.pinned ? PinOff : Pin} label={agent.pinned ? t.mUnpin : t.mPin} onClick={act(() => onAction({ pinned: !agent.pinned }))} />
      <MenuItem icon={agent.locked ? LockOpen : Lock} label={agent.locked ? t.mUnlock : t.mLock} onClick={act(() => onAction({ locked: !agent.locked }))} />
      <hr className="mx-2.5 my-1.5 border-line" />
      {copied === "fail" ? (
        <div className="px-2.5 py-1.5">
          <p className="text-xs text-muted">{t.mCopyFailed}</p>
          <input
            readOnly
            autoFocus
            onFocus={(e) => e.target.select()}
            value={`${window.location.origin}/talk/${agent.slug}`}
            aria-label={t.mShare}
            className="mt-1 h-8 w-full rounded-lg border border-line bg-subtle px-2 text-xs outline-none"
          />
        </div>
      ) : (
        <MenuItem icon={copied === "ok" ? Check : Upload} label={copied === "ok" ? t.mCopied : t.mShare} onClick={share} />
      )}
      <hr className="mx-2.5 my-1.5 border-line" />
      <MenuItem icon={Archive} label={t.mArchive} onClick={act(() => onAction({ archived: true }))} />
      <MenuItem icon={Trash2} label={t.mDelete} onClick={act(onDelete)} danger />
    </div>,
    document.body,
  );
}

// The async clipboard API can be refused (embedded browsers, plain-http LAN addresses); the
// older selection-based copy still works in most of those.
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;opacity:0;pointer-events:none";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

function MenuItem({ icon: Icon, label, onClick, danger, disabled }: { icon: typeof Pin; label: string; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <button role="menuitem" type="button" onClick={onClick} disabled={disabled} className={`side-item w-full focus-visible:bg-black/5 focus-visible:outline-none disabled:opacity-40 ${danger ? "!text-bad" : ""}`}>
      <Icon className="size-[18px]" /> {label}
    </button>
  );
}

function DeleteDialog({ agent, onClose, onError }: { agent: AgentRecord; onClose: () => void; onError: (e: string | null) => void }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const loc = useLocation();
  const [busy, setBusy] = useState(false);
  const cancel = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    cancel.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [busy, onClose]);

  const remove = async () => {
    setBusy(true);
    onError(null);
    try {
      await api(`/agents/${agent.id}`, { method: "DELETE" });
      emitAgent({ deleted: agent.id });
      if (loc.pathname.startsWith(`/agents/${agent.id}`)) nav("/");
      onClose();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
      setBusy(false);
      onClose();
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/30 p-4" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="del-title" aria-describedby="del-body" className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
        <h2 id="del-title" className="text-lg">
          {t.mDeleteTitle.replace("{name}", nameOf(agent))}
        </h2>
        <p id="del-body" className="mt-2 text-sm text-fg-2">
          {t.mDeleteBody}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button ref={cancel} className="btn btn-ghost" onClick={onClose} disabled={busy}>
            {t.mCancel}
          </button>
          <button className="btn bg-bad text-white hover:opacity-90" onClick={remove} disabled={busy}>
            {busy ? t.mDeleting : t.mDelete}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
