"use client";
import { useState, useEffect } from "react";
import {
  Plus,
  Search,
  Laptop,
  MapPin,
  LogOut,
  Check,
  ClipboardList,
  MessagesSquare,
  Handshake,
  RefreshCw,
} from "lucide-react";
import {
  api,
  icons,
  money,
  errorText,
  type List,
  type User,
  type RequestItem,
} from "./api";
import { Auth, NewRequest } from "./forms";
import { Inbox } from "./inbox";
import Detail from "./detail";

type View = "Home" | "Explore requests" | "My activity";
type Dialog = "auth" | "new" | number | null;
function Hero({ post, explore }: { post: () => void; explore: () => void }) {
  return (
    <>
      <section className="hero">
        <div>
          <h1>
            Buy on
            <br />
            your terms<span>.</span>
          </h1>
          <p>
            Tell sellers what you need, set your budget, and let offers come to
            you.
          </p>
          <div className="actions">
            <button className="btn amber" onClick={post}>
              Post a request
            </button>
            <button className="btn outline" onClick={explore}>
              Explore requests
            </button>
          </div>
          <small>Free to post. No obligation to accept an offer.</small>
        </div>
        <div className="example">
          <div className="line">
            <span className="symbol">
              <Laptop />
            </span>
            <div>
              <strong>16 GB laptop</strong>
              <small>Target budget · $500</small>
            </div>
            <span className="sample">Example</span>
          </div>
          {[
            ["Tech Supply", 490],
            ["Digital Hub", 465],
            ["NextGear", 425],
          ].map(([name, value], i) => (
            <div key={name} className={"price-row " + (i === 2 ? "best" : "")}>
              <span>{name}</span>
              {i === 2 && (
                <span className="line">
                  <Check size={14} />
                  Best price
                </span>
              )}
              <b>{money(Number(value) * 100)}</b>
            </div>
          ))}
          <div className="savings spread">
            <b>Potential savings</b>
            <b>$75</b>
          </div>
        </div>
      </section>
      <div className="steps">
        {(
          [
            [
              ClipboardList,
              "Post what you need",
              "Describe it and set your budget.",
            ],
            [
              MessagesSquare,
              "Receive competing offers",
              "Sellers come to you.",
            ],
            [Handshake, "Choose your deal", "You’re always in control."],
          ] as const
        ).map(([Icon, title, text]) => (
          <div className="line" key={String(title)}>
            <span className="symbol">
              <Icon size={22} />
            </span>
            <div>
              <b>{String(title)}</b>
              <small>{String(text)}</small>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function Card({ item: r, open }: { item: RequestItem; open: () => void }) {
  const Icon = icons[r.category];
  return (
    <article className="card">
      <div className="spread">
        {r.photoCount ? (
          <button className="cover" aria-label="View photos" onClick={open}>
            <img
              loading="lazy"
              src={"/api/requests/" + r.id + "/photos/1"}
              alt={r.title}
            />
          </button>
        ) : (
          <span className="symbol">
            <Icon />
          </span>
        )}
        <span className="pill">
          {r.won
            ? "Your offer won"
            : r.state === "open"
              ? r.mine
                ? "Your request"
                : r.offered
                  ? "Offer sent"
                  : "Open request"
              : r.state === "accepted" && !r.mine
                ? "Not selected"
                : r.state}
        </span>
      </div>
      <small>
        {r.category} · {r.mine ? "You" : r.buyer}
      </small>
      <h3>{r.title}</h3>
      <p className="line-clamp-2">{r.description}</p>
      <div className="price">
        <small>
          {r.mode === "strict"
            ? "Maximum budget"
            : r.mode === "hidden"
              ? "Private budget"
              : "Flexible budget"}
        </small>
        <strong>{r.budget ? money(r.budget) : "Make an offer"}</strong>
      </div>
      <small className="line">
        <MapPin size={15} />
        {r.location} · {r.condition}
      </small>
      <div className="spread card-actions">
        <small>
          {r.count} {r.count === 1 ? "offer" : "offers"}
        </small>
        <button className="btn smallBtn" onClick={open}>
          {r.won || (r.mine && r.state === "accepted")
            ? "View order"
            : "View request"}
        </button>
      </div>
    </article>
  );
}

export default function Page() {
  const [view, setView] = useState<View>("Home");
  const [scope, setScope] = useState("buying");
  const [dialog, show] = useState<Dialog>(null);
  const [afterAuth, setAfter] = useState<Dialog>(null);
  const [user, setUser] = useState<User | null>(null);
  const [version, bump] = useState(0);
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("new");
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<List>();
  const [error, setError] = useState("");
  const [toast, flash] = useState("");
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => flash(""), 4000);
    return () => clearTimeout(timer);
  }, [toast]);
  const activity = view === "My activity";
  function refresh() {
    bump((v) => v + 1);
  }
  function navigate(next: View) {
    if (next === "My activity" && !user) {
      setAfter(null);
      show("auth");
      return;
    }
    setView(next);
    setOffset(0);
    setCategory("");
    setQ("");
    setSort("new");
    window.scrollTo(0, 0);
  }
  function post() {
    if (!user) {
      setAfter("new");
      show("auth");
    } else show("new");
  }
  useEffect(() => {
    api<User | null>("me")
      .then(setUser)
      .catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    let live = true;
    const query = new URLSearchParams({
      scope: activity ? scope : "",
      category,
      q,
      sort,
      offset: String(offset),
    });
    setData(undefined);
    setError("");
    const timer = setTimeout(
      () =>
        api<List>("requests?" + query)
          .then((d) => {
            if (live) setData(d);
          })
          .catch((e) => {
            if (live) setError(errorText(e));
          }),
      q ? 220 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [view, activity, scope, category, q, sort, offset, version, user]);
  async function signOut() {
    try {
      await api("logout", {});
      setUser(null);
      show(null);
      navigate("Home");
    } catch (e) {
      setError(errorText(e));
    }
  }
  const close = () => {
    show(null);
    setAfter(null);
  };
  return (
    <>
      {toast && (
        <div className="toast line" role="status">
          <Check size={18} />
          {toast}
        </div>
      )}
      <header>
        <div className="wrap nav">
          <button
            aria-label="Tandi home"
            className="logo"
            onClick={() => navigate("Home")}
          >
            tandi<span>.</span>
          </button>
          <nav>
            {(["Home", "Explore requests", "My activity"] as View[]).map(
              (n) => (
                <button
                  key={n}
                  aria-current={view === n ? "page" : undefined}
                  onClick={() => navigate(n)}
                >
                  {n}
                </button>
              ),
            )}
          </nav>
          <div className="account">
            {user ? (
              <>
                <Inbox flash={flash} open={show} />
                <button
                  className="username"
                  title={user.name}
                  onClick={() => navigate("My activity")}
                >
                  {user.name}
                </button>
                <button
                  aria-label="Sign out"
                  title="Sign out"
                  onClick={signOut}
                >
                  <LogOut size={18} />
                </button>
              </>
            ) : (
              <button onClick={() => show("auth")}>Sign in</button>
            )}
            <button className="btn primary" onClick={post}>
              <Plus size={18} />
              Post a request
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {view === "Home" && (
          <Hero post={post} explore={() => navigate("Explore requests")} />
        )}
        <section className="market">
          <div className="spread heading">
            <h2>{activity ? "My activity" : "Explore requests"}</h2>
            <button className="link line" onClick={refresh}>
              <RefreshCw size={16} />
              Refresh
            </button>
          </div>
          {activity && (
            <div className="chips">
              {["buying", "selling"].map((s, i) => (
                <button
                  key={s}
                  aria-pressed={scope === s}
                  onClick={() => {
                    setScope(s);
                    setOffset(0);
                  }}
                >
                  {i ? "My offers" : "My requests"}
                </button>
              ))}
            </div>
          )}
          <div className="filters">
            <label className="search line">
              <Search size={19} />
              <input
                type="search"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setOffset(0);
                }}
                placeholder="Search by item or location"
                aria-label="Search requests"
              />
            </label>
            <select
              aria-label="Sort"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setOffset(0);
              }}
            >
              <option value="new">Newest first</option>
              <option value="low">Budget: low to high</option>
              <option value="high">Budget: high to low</option>
              <option value="offers">Most offers</option>
            </select>
          </div>
          {!activity && (
            <div className="chips">
              {["", ...Object.keys(icons)].map((c) => (
                <button
                  key={c}
                  aria-pressed={c === category}
                  onClick={() => {
                    setCategory(c);
                    setOffset(0);
                  }}
                >
                  {c || "All"}
                </button>
              ))}
            </div>
          )}
          {error ? (
            <p role="alert" className="error">
              {error}
            </p>
          ) : !data ? (
            <p role="status">Loading requests…</p>
          ) : !data.items.length ? (
            <div className="empty">
              <h3>
                {q || category
                  ? "No matching requests"
                  : activity && scope === "selling"
                    ? "You haven’t submitted an offer yet"
                    : "No requests yet"}
              </h3>
              {q || category ? (
                <button
                  className="link"
                  onClick={() => {
                    setCategory("");
                    setQ("");
                    setOffset(0);
                  }}
                >
                  Clear filters
                </button>
              ) : activity && scope === "selling" ? (
                <button
                  className="link"
                  onClick={() => navigate("Explore requests")}
                >
                  Explore requests
                </button>
              ) : (
                <button className="link" onClick={post}>
                  Post a request
                </button>
              )}
            </div>
          ) : (
            <div className="cards">
              {data.items.map((r) => (
                <Card key={r.id} item={r} open={() => show(r.id)} />
              ))}
            </div>
          )}
          {(offset > 0 || data?.more) && (
            <div className="spread pages">
              <button
                disabled={!offset}
                className="btn"
                onClick={() => setOffset(offset - 12)}
              >
                Previous
              </button>
              <button
                disabled={!data?.more}
                className="btn"
                onClick={() => setOffset(offset + 12)}
              >
                Next
              </button>
            </div>
          )}
        </section>
      </main>
      <footer>
        <div className="wrap spread">
          <span className="logo">
            tandi<span>.</span>
          </span>
          <small>Buy on your terms. · Prices in USD</small>
        </div>
      </footer>
      {dialog === "auth" && (
        <Auth
          close={close}
          done={(u) => {
            setUser(u);
            show(afterAuth);
            setAfter(null);
            if (afterAuth === null) {
              setView("My activity");
              setOffset(0);
              setQ("");
              setCategory("");
            }
          }}
        />
      )}
      {dialog === "new" && (
        <NewRequest
          close={close}
          done={() => {
            setScope("buying");
            navigate("My activity");
            refresh();
            close();
            flash("Request published.");
          }}
        />
      )}
      {typeof dialog === "number" && (
        <Detail
          key={dialog}
          id={dialog}
          close={close}
          signedIn={!!user}
          login={() => {
            setAfter(dialog);
            show("auth");
          }}
          flash={flash}
          refresh={refresh}
        />
      )}
    </>
  );
}
