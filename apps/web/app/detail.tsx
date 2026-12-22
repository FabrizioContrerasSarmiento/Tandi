import { useState, useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { api, cents, errorText, money, type Details, type Offer } from "./api";
import { Modal, Form } from "./forms";

export default function Detail({
  id,
  close,
  signedIn,
  login,
  refresh,
}: {
  id: number;
  close: () => void;
  signedIn: boolean;
  login: () => void;
  refresh: () => void;
}) {
  const path = "requests/" + id;
  const [data, setData] = useState<Details>();
  const [error, setError] = useState("");
  const [confirm, select] = useState<Offer | "cancel" | null>(null);
  const [version, reload] = useState(0);
  const [notice, notify] = useState("");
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
    if (!data?.orderId) return;
    const timer = setInterval(() => {
      if (!document.hidden) reload((value) => value + 1);
    }, 8000);
    return () => clearInterval(timer);
  }, [data?.orderId]);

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
      <div className="spread">
        <span className="tag">{r.category}</span>
        <button className="link line" onClick={update}>
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>
      <p className="description">{r.description}</p>
      <div className="spread">
        <span>
          {r.location} · {r.condition}
        </span>
        <b>{money(r.budget)} max</b>
      </div>
      {error && <p className="error">{error}</p>}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {r.state === "cancelled" && (
        <p className="notice">This request was cancelled.</p>
      )}
      {r.state === "accepted" && (
        <p className="notice">
          {orderId
            ? "Order #" +
              orderId +
              " confirmed. Coordinate delivery and payment privately below. Tandi does not process payments."
            : "The buyer selected another offer."}
        </p>
      )}
      {r.mine && <h3>Offers received ({r.count})</h3>}
      {r.mine && !offers.length && active && (
        <p>Waiting for the first offer.</p>
      )}
      {offers.map((o, i) => (
        <div className="quote" key={o.id}>
          <div className="spread">
            <strong>{r.mine ? o.seller : "Your offer"}</strong>
            <strong>{money(o.price)}</strong>
          </div>
          <p>{o.terms}</p>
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
        <div className="notice">
          <Form
            label={
              confirm === "cancel" ? "Confirm cancellation" : "Accept offer"
            }
            save={async () => {
              if (confirm === "cancel") await api(path + "/cancel", {});
              else
                await api(path + "/accept", {
                  offerId: confirm.id,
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
                  This closes the request and opens a private chat. No payment
                  will be taken.
                </small>
              </>
            )}
            <button type="button" className="link" onClick={() => select(null)}>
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
                  price: cents(f.get("price")),
                  terms: f.get("terms"),
                });
                notify("Offer saved to My activity.");
                update();
              }}
            >
              <label>
                Your price (USD)
                <input
                  name="price"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={r.budget / 100}
                  defaultValue={quote ? quote.price / 100 : ""}
                  required
                />
              </label>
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
            </Form>
          </>
        ) : (
          <button className="btn primary switch" onClick={login}>
            Sign in to make an offer
          </button>
        ))}
      {!!orderId && (
        <>
          <h3>Private messages</h3>
          <Form
            label="Send message"
            reset
            save={async (f) => {
              await api(path + "/messages", { body: f.get("body") });
              update();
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
            <div className="quote" key={m.id}>
              <small>
                {m.mine ? "You" : m.name} ·{" "}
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
