import { Deal, Negotiate } from "./deal";
import { PersonLink } from "./profile";
import { Photos, Gallery } from "./photos";
import { useRef, useState, useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { api, cents, errorText, money, type Details, type Offer } from "./api";
import { Modal, Form } from "./forms";

export default function Detail({
  id,
  chatOnly,
  back,
  viewOrder,
  close,
  signedIn,
  login,
  flash,
  refresh,
}: {
  id: number;
  chatOnly?: boolean;
  viewOrder?: () => void;
  back?: () => void;
  close: () => void;
  signedIn: boolean;
  login: () => void;
  flash: (text: string) => void;
  refresh: () => void;
}) {
  const path = "requests/" + id;
  const [data, setData] = useState<Details>();
  const [error, setError] = useState("");
  const [confirm, select] = useState<Offer | "cancel" | null>(null);
  const [version, reload] = useState(0);
  const [price, setPrice] = useState(0);
  const chat = useRef<HTMLHeadingElement>(null);
  const review = useRef<HTMLDivElement>(null);
  const incoming = data?.messages.find((m) => !m.mine)?.id;
  useEffect(() => {
    review.current?.scrollIntoView({ block: "center" });
  }, [confirm]);
  useEffect(() => {
    if (chatOnly && data?.orderId)
      chat.current?.scrollIntoView({ block: "start" });
  }, [data?.orderId, chatOnly]);
  useEffect(() => {
    if (!incoming) return;
    const el = document.getElementById("incoming-" + incoming);
    if (!el) return;
    let visible = false,
      done = false;
    async function read() {
      if (!visible || document.hidden || done) return;
      done = true;
      try {
        await api(path + "/read", { through: incoming });
        window.dispatchEvent(new Event("messages-read"));
      } catch {
        done = false;
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      read();
    });
    observer.observe(el);
    document.addEventListener("visibilitychange", read);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", read);
    };
  }, [incoming, path]);
  useEffect(() => {
    let live = true;
    api<Details>(path)
      .then((d) => {
        if (live) {
          setData(d);
          setError("");
        }
      })
      .catch((e) => {
        if (live) setError(errorText(e));
      });
    return () => {
      live = false;
    };
  }, [path, version]);
  useEffect(() => {
    if (
      !data?.orderId &&
      !(
        (data?.request.mine || data?.request.offered) &&
        data.request.state === "open" &&
        !confirm
      )
    )
      return;
    const timer = setInterval(() => {
      if (!document.hidden) reload((value) => value + 1);
    }, 5000);
    return () => clearInterval(timer);
  }, [data?.orderId, data?.request.mine, data?.request.state, confirm]);

  function update() {
    select(null);
    reload((v) => v + 1);
    refresh();
  }
  if (!data)
    return (
      <Modal title="Request details" close={close}>
        {error || "Loading…"}
      </Modal>
    );
  const { request: r, offers, orderId, messages } = data;
  const active = r.state === "open";
  const quote = offers[0];
  return (
    <Modal title={r.title} close={close}>
      {chatOnly ? (
        <div className="spread">
          <button className="link" onClick={back}>
            ← Conversations
          </button>
          <button className="link" onClick={viewOrder}>
            View order
          </button>
        </div>
      ) : (
        <>
          <div className="spread">
            <span className="tag">{r.category}</span>
            <button className="link line" onClick={update}>
              <RefreshCw size={15} />
              Refresh
            </button>
          </div>
          <div className="byline">
            <b>{Array.from(r.buyer)[0]?.toUpperCase()}</b>Requested by{" "}
            {r.mine ? "you" : <PersonLink id={r.buyerId} name={r.buyer} />}
          </div>
          <Gallery path={path} count={r.photoCount} />
          <p className="description">{r.description}</p>
          <div className="spread">
            <span>
              {r.location} · {r.condition}
            </span>
            <b>
              {r.budget ? money(r.budget) + " · " : ""}
              {r.mode === "strict"
                ? "Max"
                : r.mode === "flexible"
                  ? "Flexible"
                  : "Private budget"}
            </b>
          </div>
          {error && <p className="error">{error}</p>}
          {r.state === "cancelled" && (
            <p className="notice">This request was cancelled.</p>
          )}
          {r.state === "accepted" && (
            <p className="notice">
              {orderId
                ? "Order #" +
                  orderId +
                  " confirmed. See payment and delivery below."
                : "The buyer selected another offer."}
            </p>
          )}
          {r.mine && !orderId && <h3>Offers received ({r.count})</h3>}
          {r.mine && !offers.length && active && (
            <p>Waiting for the first offer.</p>
          )}
          {offers
            .filter((o) => !orderId || o.accepted)
            .map((o, i) => (
              <div className="quote" key={o.id}>
                <div className="spread">
                  <strong>
                    {r.mine ? (
                      <span className="line">
                        {o.avatar && (
                          <img
                            className="mini"
                            alt=""
                            src={"/api/people/" + o.sellerId + "/avatar"}
                          />
                        )}
                        <span>
                          <PersonLink id={o.sellerId} name={o.seller} />
                          <small>
                            {o.rating
                              ? "★ " + o.rating + " / 5"
                              : "No reviews yet"}
                          </small>
                        </span>
                      </span>
                    ) : (
                      "Your offer"
                    )}
                  </strong>
                  <strong>{money(o.price)}</strong>
                </div>
                {r.budget > 0 && o.price > r.budget && (
                  <small className="above">
                    {money(o.price - r.budget)} over budget
                  </small>
                )}
                <Gallery
                  key={o.revision}
                  path={"offers/" + o.id}
                  count={o.photoCount}
                />
                <p>{o.terms}</p>
                {active && !confirm && (
                  <Negotiate o={o} path={path} buyer={r.mine} update={update} />
                )}
                <div className="spread">
                  {o.accepted ? (
                    <span className="pill">Accepted</span>
                  ) : i === 0 && active && r.mine ? (
                    <span className="pill">Lowest price</span>
                  ) : (
                    <span />
                  )}
                  {r.mine && active && !confirm && (
                    <button className="btn smallBtn" onClick={() => select(o)}>
                      Review offer
                    </button>
                  )}
                </div>
              </div>
            ))}
          {r.mine && active && !confirm && (
            <button className="link danger" onClick={() => select("cancel")}>
              Cancel request
            </button>
          )}
          {confirm && (
            <div ref={review} className="notice">
              <Form
                label={
                  confirm === "cancel" ? "Confirm cancellation" : "Accept offer"
                }
                save={async () => {
                  if (confirm === "cancel") await api(path + "/cancel", {});
                  else
                    await api(path + "/accept", {
                      offerId: confirm.id,
                      revision: confirm.revision,
                      price: confirm.price,
                      terms: confirm.terms,
                    });
                  update();
                }}
              >
                <strong>
                  {confirm === "cancel"
                    ? "Close this request permanently?"
                    : "Accept " +
                      money(confirm.price) +
                      " from " +
                      confirm.seller +
                      "?"}
                </strong>
                {confirm !== "cancel" && (
                  <>
                    <span>{confirm.terms}</span>
                    <small>
                      This closes the request and opens a private chat. No
                      payment will be taken.
                    </small>
                  </>
                )}
                <button
                  type="button"
                  className="link"
                  onClick={() => select(null)}
                >
                  Go back
                </button>
              </Form>
            </div>
          )}
          {!r.mine &&
            active &&
            (signedIn ? (
              <>
                <h3>{quote ? "Revise your offer" : "Make an offer"}</h3>
                <Form
                  label={quote ? "Update offer" : "Submit offer"}
                  save={async (f) => {
                    await api(path + "/offers", {
                      photos:
                        f.has("photos") || f.has("remove")
                          ? f.getAll("photos")
                          : undefined,
                      price: cents(f.get("price")),
                      terms: f.get("terms"),
                    });
                    refresh();
                    close();
                    flash(quote ? "Offer updated." : "Offer sent.");
                  }}
                >
                  <label>
                    Your price (USD)
                    <input
                      name="price"
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={r.mode === "strict" ? r.budget / 100 : 1000000}
                      onChange={(e) =>
                        setPrice(Math.round(Number(e.target.value) * 100))
                      }
                      defaultValue={quote ? quote.price / 100 : ""}
                      required
                    />
                  </label>
                  {r.budget > 0 && price > r.budget && (
                    <small className="above">
                      {r.mode === "strict"
                        ? "Maximum allowed is " + money(r.budget)
                        : money(price - r.budget) + " above the buyer’s target"}
                    </small>
                  )}
                  <label>
                    Delivery and terms
                    <textarea
                      name="terms"
                      placeholder="Include condition, timing and delivery costs."
                      defaultValue={quote?.terms}
                      maxLength={300}
                      required
                    />
                  </label>
                  <Photos existing={quote?.photoCount} />
                  <small>Photos are visible to you and the buyer.</small>
                </Form>
              </>
            ) : (
              <button className="btn primary switch" onClick={login}>
                Sign in to make an offer
              </button>
            ))}
          {!!orderId && <Deal data={data} update={update} />}
        </>
      )}
      {!!orderId && (
        <>
          <h3 ref={chat} style={{ scrollMarginTop: 90 }}>
            Private messages
          </h3>
          <small>
            Chat with{" "}
            {r.mine ? offers.find((o) => o.accepted)?.seller : r.buyer}
          </small>
          <Form
            label="Send message"
            secondary="Send and close"
            reset
            save={async (f) => {
              await api(path + "/messages", { body: f.get("body") });
              if (f.has("close")) {
                close();
                flash("Message sent.");
                return;
              }
              reload((v) => v + 1);
              chat.current?.scrollIntoView({ block: "start" });
            }}
          >
            <label>
              Message
              <textarea
                name="body"
                maxLength={1000}
                required
                placeholder="Arrange next steps…"
              />
            </label>
          </Form>
          {messages.map((m) => (
            <div
              id={"incoming-" + m.id}
              className={m.mine ? "bubble sent" : "bubble"}
              key={m.id}
            >
              <small>
                {m.mine ? "You · Sent" : m.name} ·{" "}
                {new Date(m.created).toLocaleString()}
              </small>
              <p>{m.body}</p>
            </div>
          ))}
        </>
      )}
    </Modal>
  );
}
