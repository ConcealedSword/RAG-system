import { useMemo, useState } from "react";
import { ConversationSummary } from "../../api/chat";
import Icon from "../Icon";

interface Props {
  items: ConversationSummary[];
  activeId: string | null;
  disabled: boolean;
  onNew: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  /** small screens: whether the slide-over drawer is showing */
  open?: boolean;
}

function groupOf(iso: string): string {
  const d = new Date(iso), now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  return diff <= 0 ? "Today" : diff === 1 ? "Yesterday" : diff < 7 ? "This week" : "Earlier";
}

export default function ChatSidebar({ items, activeId, disabled, onNew, onOpen, onDelete, open = false }: Props) {
  const [q, setQ] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);

  const groups = useMemo(() => {
    const out: Record<string, ConversationSummary[]> = {};
    items.filter((c) => c.title.toLowerCase().includes(q.toLowerCase())).forEach((c) => (out[groupOf(c.updated_at)] ??= []).push(c));
    return out;
  }, [items, q]);

  return (
    <aside className={`chat-aside ${open ? "open" : ""} bg-paper border-r border-line flex flex-col min-h-0 min-w-0 overflow-hidden`} aria-label="Chats">
      <div className="p-4 pb-2.5">
        <button onClick={onNew} disabled={disabled}
          className="w-full h-10 rounded-[11px] border border-line2 bg-paper flex items-center justify-center gap-2 font-semibold text-sm shadow-card hover:bg-wash disabled:opacity-50">
          <Icon name="plus" />New chat
        </button>
      </div>
      <label className="mx-4 mb-2 flex items-center gap-2 h-9 rounded-[10px] bg-wash border border-line px-3 text-dim">
        <Icon name="search" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" aria-label="Search chats"
          className="flex-1 min-w-0 border-0 bg-transparent outline-none text-[13.5px] text-ink" />
      </label>
      <div className="flex-1 overflow-auto px-2.5 pb-4">
        {Object.keys(groups).length === 0 && <p className="px-3 py-4 text-sm text-dim">{items.length ? "No chats match." : "No chats yet. Ask your first question."}</p>}
        {Object.entries(groups).map(([g, cs]) => (
          <div key={g}>
            <div className="text-[11px] font-bold tracking-[.1em] uppercase text-dim px-2 pt-3 pb-1.5">{g}</div>
            {cs.map((c) =>
              confirming === c.conversation_id ? (
                <div key={c.conversation_id} className="rounded-[10px] bg-red-50 border border-red-200 px-3 py-2 text-[13px]">
                  <div className="font-semibold text-red-700">Delete this chat?</div>
                  <div className="text-soft text-xs mb-2">Its record stays on the Logs page.</div>
                  <div className="flex gap-2">
                    <button className="px-3 py-1 rounded-md bg-red-600 text-white text-xs font-semibold" onClick={() => { setConfirming(null); onDelete(c.conversation_id); }}>Delete</button>
                    <button className="px-3 py-1 rounded-md border border-line2 bg-paper text-xs font-semibold" onClick={() => setConfirming(null)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <div key={c.conversation_id} className={`group relative rounded-[10px] ${c.conversation_id === activeId ? "bg-accs" : "hover:bg-wash"}`}>
                  <button disabled={disabled} onClick={() => onOpen(c.conversation_id)} className="block w-full text-left px-2.5 py-2 pr-9 disabled:opacity-60">
                    <b className="block text-[13.5px] font-semibold truncate">{c.title}</b>
                    <small className="text-soft text-xs">{c.turn_count} {c.turn_count === 1 ? "question" : "questions"}</small>
                  </button>
                  <button aria-label="Delete chat" title="Delete chat" onClick={() => setConfirming(c.conversation_id)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md grid place-items-center text-dim opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-red-600 hover:bg-paper">
                    <Icon name="trash" className="w-4 h-4" />
                  </button>
                </div>
              )
            )}
          </div>
        ))}
      </div>
    </aside>
  );
}
