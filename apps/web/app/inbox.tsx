import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { api } from "./api";
import { Modal } from "./forms";
type Thread = {
  id: number;
  title: string;
  sender: string;
  count: number;
  last: number;
};
export function Inbox({
  open,
  flash,
}: {
  open: (id: number) => void;
  flash: (text: string) => void;
}) {
  const [items, set] = useState<Thread[]>([]);
  const [visible, toggle] = useState(false);
  const [failed, fail] = useState(false);
  useEffect(() => {
    let latest = 0;
    let live = true,
      sequence = 0;
    async function refresh() {
      if (document.hidden) return;
      const seq = ++sequence;
      try {
        const threads = await api<Thread[]>("inbox");
        if (live && seq === sequence) {
          const newest = threads[0];
          if (
            newest &&
            newest.last > latest &&
            !document.querySelector("dialog[open]")
          ) {
            flash("New message from " + newest.sender);
          }
          latest = Math.max(latest, newest?.last ?? 0);
          set(threads);
          fail(false);
        }
      } catch {
        if (live && seq === sequence) fail(true);
      }
    }
    refresh();
    const timer = setInterval(refresh, 5000);
    window.addEventListener("messages-read", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("messages-read", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [flash]);
  const count = items.reduce((n, t) => n + t.count, 0);
  return (
    <>
      <button
        className="bell"
        aria-label={"Messages, " + count + " unread"}
        title="Unread messages"
        onClick={() => toggle(true)}
      >
        <Bell size={20} />
        <span aria-live="polite">{count > 0 && <b>{count}</b>}</span>
      </button>
      {visible && (
        <Modal title="Unread messages" close={() => toggle(false)}>
          {failed ? (
            <p role="alert">Unable to refresh. Retrying…</p>
          ) : (
            !count && <p>All caught up. Find previous chats in My activity.</p>
          )}
          {items.map((t) => (
            <button
              className="thread spread"
              key={t.id}
              onClick={() => {
                toggle(false);
                open(t.id);
              }}
            >
              <span>
                {t.sender}
                <small>{t.title}</small>
              </span>
              <b className="pill">{t.count} new</b>
            </button>
          ))}
        </Modal>
      )}
    </>
  );
}
