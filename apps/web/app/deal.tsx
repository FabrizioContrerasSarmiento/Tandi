import { useState } from "react";
import { api, cents, errorText, money, type Offer, type Details } from "./api";
import { Form } from "./forms";
import { CheckCircle2, CreditCard, Package } from "lucide-react";

export function Negotiate({
  o,
  buyer,
  path,
  update,
}: {
  o: Offer;
  buyer: boolean;
  path: string;
  update: () => void;
}) {
  const [visible, set] = useState(false),
    [notice, say] = useState("");
  async function submit(action: string, amount: number) {
    await api(path + "/negotiate", {
      action,
      amount,
      offerId: o.id,
      revision: o.revision,
      price: o.price,
    });
    set(false);
    say(
      action === "agree"
        ? "Price updated. Waiting for the buyer to confirm."
        : action === "decline"
          ? "Counteroffer declined."
          : "Counteroffer sent.",
    );
    update();
  }
  return (
    <div className="negotiation">
      {notice && <small role="status">{notice}</small>}
      {o.counter > 0 && (
        <div className="notice">
          <b>
            {buyer ? "Your counteroffer" : "Buyer proposes"} ·{" "}
            {money(o.counter)}
          </b>
          {!buyer && (
            <>
              <p>
                Agreeing changes your quote. The buyer still needs to confirm.
              </p>
              <Form
                label="Agree to price"
                save={() => submit("agree", o.counter)}
              />
              <Form label="Decline" save={() => submit("decline", o.counter)} />
            </>
          )}
        </div>
      )}
      {buyer &&
        o.price > 1 &&
        (visible ? (
          <Form
            label="Send counteroffer"
            save={(f) => submit("counter", cents(f.get("amount")))}
          >
            <label>
              New price (USD)
              <input
                name="amount"
                step=".01"
                type="number"
                min=".01"
                max={(o.price - 1) / 100}
                required
              />
            </label>
            <button type="button" className="link" onClick={() => set(false)}>
              Cancel
            </button>
          </Form>
        ) : (
          <button className="link" onClick={() => set(true)}>
            {o.counter ? "Change counteroffer" : "Make counteroffer"}
          </button>
        ))}
    </div>
  );
}

export function Deal({ data, update }: { data: Details; update: () => void }) {
  const { request: r, deal: d } = data;
  const [note, say] = useState(""),
    [busy, wait] = useState(false);
  async function act(action: string, value = "", stars = 0) {
    wait(true);
    say("");
    try {
      const res = await api<{ url: string }>("requests/" + r.id + "/order", {
        action,
        value,
        stars,
      });
      if (res.url) {
        window.location.assign(res.url);
        return;
      }
      say(action === "review" ? "Review published." : "Order updated.");
      update();
    } catch (e) {
      say(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="deal">
      <div className="spread">
        <h3>Order #{d.id}</h3>
        <strong>{money(d.price)} USD</strong>
      </div>
      {d.issue ? (
        <div className="notice">
          <b>Order paused</b>
          <p>{d.issue}</p>
          <small>
            Discuss this in the chat. Only the person who raised the issue can
            close it. External payments are unaffected.
          </small>
          {d.reporter === (r.mine ? d.buyer : d.seller) && (
            <button
              className="link"
              disabled={busy}
              onClick={() => act("resolve")}
            >
              Mark issue resolved
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="line">
            <CreditCard size={19} />
            <b>{d.paid ? "Payment confirmed" : d.method || "Payment method"}</b>
          </div>
          {d.paid ? (
            <small>
              {d.method === "Card"
                ? "Test payment · No money transferred"
                : d.method + " · Confirmed by seller"}
            </small>
          ) : (
            <>
              {!d.method && r.mine && (
                <>
                  <p>
                    Agree on a method with the seller. Direct payments have no
                    purchase protection through Tandi.
                  </p>
                  <div className="actions">
                    {["Cash", "Bank transfer"].map((m) => (
                      <button
                        key={m}
                        disabled={busy}
                        className="btn smallBtn"
                        onClick={() => act("method", m)}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  {!d.card && (
                    <small>Card checkout unavailable for this order.</small>
                  )}
                </>
              )}
              {d.card && ((!d.method && r.mine) || d.method === "Card") && (
                <button
                  disabled={busy}
                  className="btn primary"
                  onClick={() => act("checkout")}
                >
                  {!d.method
                    ? "Card · Stripe test checkout"
                    : r.mine
                      ? "Verify or resume test payment"
                      : "Check test payment"}
                </button>
              )}
              {!d.method && !r.mine && (
                <p>Waiting for the buyer to select a payment method.</p>
              )}
              {d.method && d.method !== "Card" && (
                <>
                  <p>
                    {r.mine
                      ? "Pay the seller directly. Only the seller can confirm receipt."
                      : "Check that you received the full amount before confirming."}
                  </p>
                  {!r.mine && (
                    <button
                      disabled={busy}
                      className="btn smallBtn"
                      onClick={() => {
                        if (
                          confirm(
                            "Confirm you received " +
                              money(d.price) +
                              " in full?",
                          )
                        )
                          act("paid");
                      }}
                    >
                      Confirm payment received
                    </button>
                  )}
                </>
              )}
            </>
          )}
          <div className="line">
            <Package size={19} />
            <b>{d.received ? "Delivery confirmed" : "Delivery or pickup"}</b>
          </div>
          {d.tracking && <p>{d.tracking}</p>}
          {!d.received &&
            (r.mine ? (
              d.tracking ? (
                <button
                  disabled={busy}
                  className="btn smallBtn"
                  onClick={() => {
                    if (confirm("Have you received the item or service?"))
                      act("receive");
                  }}
                >
                  Confirm delivery
                </button>
              ) : (
                <small>Waiting for the seller’s update.</small>
              )
            ) : (
              <Form
                label="Share delivery update"
                save={(f) => act("ship", String(f.get("tracking")))}
              >
                <label>
                  Tracking, pickup or service details
                  <input
                    name="tracking"
                    defaultValue={d.tracking}
                    maxLength={140}
                    required
                  />
                </label>
              </Form>
            ))}
          {d.paid && d.received && (
            <>
              <b className="line">
                <CheckCircle2 size={18} />
                Order complete
              </b>
              {!d.reviewed ? (
                <Form
                  label="Publish review"
                  save={(f) =>
                    act(
                      "review",
                      String(f.get("comment")),
                      Number(f.get("stars")),
                    )
                  }
                >
                  <label>
                    Rate the {r.mine ? "seller" : "buyer"}
                    <select required name="stars" defaultValue="">
                      <option value="" disabled>
                        Choose a rating
                      </option>
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option value={n} key={n}>
                          {n} / 5
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Public review
                    <textarea name="comment" maxLength={400} required />
                  </label>
                </Form>
              ) : (
                <small>Review published</small>
              )}
            </>
          )}
          {!(d.paid && d.received) && (
            <details>
              <summary>Report a problem</summary>
              <Form
                label="Pause order"
                save={(f) => act("issue", String(f.get("issue")))}
              >
                <label>
                  Explain the problem
                  <textarea name="issue" maxLength={400} required />
                </label>
                <small>
                  This shares the issue with the other party and pauses order
                  updates. It does not stop a payment, request a refund or
                  contact a support team.
                </small>
              </Form>
            </details>
          )}
        </>
      )}
      {note && <p role="status">{note}</p>}
    </section>
  );
}
