import { useEffect, useState } from "react";
import { Star, UserRound } from "lucide-react";
import { api, errorText, type User } from "./api";
import { Modal, Form } from "./forms";
import { Photos } from "./photos";
type Person = User & {
  bio: string;
  avatar: boolean;
  rating: number;
  count: number;
  deals: number;
  reviews: { name: string; stars: number; comment: string }[];
};
export function Profile({
  id,
  close,
  done,
}: {
  id: number;
  close: () => void;
  done?: (u: User) => void;
}) {
  const [p, set] = useState<Person>(),
    [error, warn] = useState(""),
    [edit, toggle] = useState(false);
  useEffect(() => {
    api<Person>("people/" + id)
      .then(set)
      .catch((e) => warn(errorText(e)));
  }, [id]);
  return (
    <Modal title={edit ? "Edit profile" : "Profile"} close={close}>
      {!p ? (
        error || "Loading…"
      ) : edit && done ? (
        <Form
          label="Save profile"
          save={async (f) => {
            const name = String(f.get("name")).trim();
            await api("profile", {
              name,
              bio: f.get("bio"),
              photos:
                f.has("photos") || f.has("remove")
                  ? f.getAll("photos")
                  : undefined,
            });
            done({ id, name });
            close();
          }}
        >
          <label>
            Display name
            <input name="name" defaultValue={p.name} maxLength={60} required />
          </label>
          <label>
            About you
            <textarea name="bio" defaultValue={p.bio} maxLength={150} />
          </label>
          <Photos existing={Number(p.avatar)} limit={1} />
          <small>
            Your photo, display name and bio are public. Leave contact details
            out.
          </small>
          <button type="button" className="link" onClick={() => toggle(false)}>
            Cancel
          </button>
        </Form>
      ) : (
        <>
          <div className="line person">
            {p.avatar ? (
              <img src={"/api/people/" + id + "/avatar"} alt={p.name} />
            ) : (
              <span className="symbol">
                <UserRound />
              </span>
            )}
            <div>
              <h3>{p.name}</h3>
              <small>
                Member #{id} · {p.deals} completed orders
              </small>
            </div>
          </div>
          <p>{p.bio}</p>
          {done && (
            <button className="btn smallBtn" onClick={() => toggle(true)}>
              Edit profile
            </button>
          )}
          <h3 className="line">
            <Star fill="#ffb84d" stroke="#ad6400" size={20} />
            {p.rating
              ? p.rating + " / 5 · " + p.count + " reviews"
              : "No reviews yet"}
          </h3>
          {p.reviews.map((r, i) => (
            <div className="quote" key={i}>
              <div className="spread">
                <b>{r.name}</b>
                <span>{r.stars} / 5</span>
              </div>
              <p>{r.comment}</p>
            </div>
          ))}
        </>
      )}
    </Modal>
  );
}
export function PersonLink({ id, name }: { id: number; name: string }) {
  const [visible, set] = useState(false);
  return (
    <>
      <button className="link" onClick={() => set(true)}>
        {name}
      </button>
      {visible && <Profile id={id} close={() => set(false)} />}
    </>
  );
}
type Search = { query: string; category: string; sorting: string };
export function Searches({
  apply,
  close,
}: {
  apply: (s: Search) => void;
  close: () => void;
}) {
  const [items, set] = useState<Search[]>(),
    [error, warn] = useState("");
  useEffect(() => {
    api<Search[]>("searches")
      .then(set)
      .catch((e) => warn(errorText(e)));
  }, []);
  return (
    <Modal title="Saved searches" close={close}>
      {error && <p role="alert">{error}</p>}
      {!items
        ? "Loading…"
        : !items.length
          ? "Save a search in Explore requests to reuse its filters."
          : items.map((s, i) => (
              <div className="spread quote" key={i}>
                <button className="link" onClick={() => apply(s)}>
                  {s.query || "All requests"}
                  <small>
                    {s.category || "All categories"} · {s.sorting}
                  </small>
                </button>
                <button
                  className="danger"
                  onClick={() =>
                    api<Search[]>("searches", { ...s, remove: true })
                      .then(set)
                      .catch((e) => warn(errorText(e)))
                  }
                >
                  Remove
                </button>
              </div>
            ))}
    </Modal>
  );
}
