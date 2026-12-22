import { useEffect, useState } from "react";
import { Bell, MessagesSquare, ChevronRight } from "lucide-react";
import { api, errorText } from "./api";
import { Modal } from "./forms";
import Detail from "./detail";
type Center = {
  events: {
    id: number;
    request: number;
    title: string;
    event: string;
    seen: boolean;
  }[];
  chats: {
    id: number;
    title: string;
    name: string;
    preview: string;
    unread: number;
  }[];
};
export function Inbox({
  flash,
  open,
}: {
  flash: (s: string) => void;
  open: (id: number) => void;
}) {
  const [data, set] = useState<Center>({ events: [], chats: [] });
  const [panel, show] = useState<"Messages" | "Notifications" | number>();
  const [error, warn] = useState("");
  useEffect(() => {
    let live = true,
      seq = 0,
      last = 0,
      count = 0;
    async function load() {
      if (document.hidden) return;
      const n = ++seq;
      try {
        const d = await api<Center>("center");
        if (!live || n !== seq) return;
        const event = d.events[0],
          chat = d.chats.find((c) => c.unread),
          unread = d.chats.reduce((n, c) => n + c.unread, 0);
        if (!document.querySelector("dialog[open]")) {
          if (chat && unread > count) flash("New message from " + chat.name);
          else if (event && !event.seen && event.id > last)
            flash(event.event + " · " + event.title);
        }
        last = event?.id || 0;
        count = unread;
        set(d);
        warn("");
      } catch (e) {
        if (live) warn(errorText(e));
      }
    }
    load();
    const timer = setInterval(load, 5000);
    window.addEventListener("messages-read", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("messages-read", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [flash]);
  const messages = data.chats.reduce((n, c) => n + c.unread, 0),
    alerts = data.events.filter((e) => !e.seen).length;
  async function mark() {
    try {
      await api("center", { through: data.events[0].id });
      window.dispatchEvent(new Event("messages-read"));
    } catch (e) {
      warn(errorText(e));
    }
  }
  return (
    <>
      {(
        [
          ["Messages", MessagesSquare, messages],
          ["Notifications", Bell, alerts],
        ] as const
      ).map(([title, Icon, n]) => (
        <button
          key={title}
          className="bell"
          title={title}
          aria-label={title + ", " + n + " unread"}
          onClick={() => show(title)}
        >
          <Icon size={19} />
          <span aria-live="polite">{n > 0 && <b>{n > 59 ? "59+" : n}</b>}</span>
        </button>
      ))}
      {typeof panel === "string" && (
        <Modal title={panel} close={() => show(undefined)}>
          {error && <p role="alert">{error}</p>}
          {panel === "Messages" ? (
            <>
              {!data.chats.length && (
                <p>
                  When an offer is accepted, your private conversation will
                  appear here.
                </p>
              )}
              {data.chats.map((c) => (
                <button
                  key={c.id}
                  className="thread spread"
                  onClick={() => show(c.id)}
                >
                  <span>
                    <b>{c.name}</b> · {c.title}
                    <small className="line-clamp-2">
                      {c.preview || "Start a conversation"}
                    </small>
                  </span>
                  {c.unread ? (
                    <b className="pill">{c.unread} new</b>
                  ) : (
                    <ChevronRight size={16} />
                  )}
                </button>
              ))}
            </>
          ) : (
            <>
              {!data.events.length && (
                <p>Offers, counteroffers and order updates will appear here.</p>
              )}
              {!!alerts && (
                <button className="link" onClick={mark}>
                  Mark all as read
                </button>
              )}
              {data.events.map((e) => (
                <button
                  key={e.id}
                  className={"thread spread " + (!e.seen ? "unseen" : "")}
                  onClick={async () => {
                    try {
                      await api("center", { id: e.id });
                      window.dispatchEvent(new Event("messages-read"));
                      show(undefined);
                      open(e.request);
                    } catch (e) {
                      warn(errorText(e));
                    }
                  }}
                >
                  <span>
                    {e.event}
                    <small>{e.title}</small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
            </>
          )}
        </Modal>
      )}
      {typeof panel === "number" && (
        <Detail
          id={panel}
          chatOnly
          viewOrder={() => {
            show(undefined);
            open(panel);
          }}
          back={() => show("Messages")}
          close={() => show(undefined)}
          signedIn
          login={() => {}}
          flash={flash}
          refresh={() => {}}
        />
      )}
    </>
  );
}
