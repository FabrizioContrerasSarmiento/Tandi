import {
  useState,
  useRef,
  useEffect,
  type ReactNode,
  type FormEvent,
} from "react";
import { Photos } from "./photos";
import { X } from "lucide-react";
import { api, cents, errorText, icons, type User } from "./api";

export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close} aria-labelledby="dialog-title">
      <div className="dialog-title">
        <h2 id="dialog-title">{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X size={21} />
        </button>
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}

export function Form({
  children,
  save,
  label,
  secondary,
  reset = false,
}: {
  children?: ReactNode;
  save: (data: FormData) => Promise<void>;
  label: string;
  secondary?: string;
  reset?: boolean;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      const fields = new FormData(
        form,
        (event.nativeEvent as SubmitEvent).submitter,
      );
      if (fields.has("processing"))
        throw Error("Wait for the photos to finish processing.");
      await save(fields);
      if (reset) form.reset();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      {children}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="btn primary" type="submit" disabled={busy}>
        {busy ? "Working…" : label}
      </button>
      {secondary && (
        <button
          type="submit"
          name="close"
          value="yes"
          className="link"
          disabled={busy}
        >
          {secondary}
        </button>
      )}
    </form>
  );
}

export function Auth({
  done,
  close,
}: {
  done: (u: User) => void;
  close: () => void;
}) {
  const [signup, toggle] = useState(false);
  return (
    <Modal
      title={signup ? "Create your account" : "Sign in to Tandi"}
      close={close}
    >
      <Form
        key={String(signup)}
        label={signup ? "Create account" : "Sign in"}
        save={async (data) =>
          done(
            await api<User>(
              signup ? "register" : "login",
              Object.fromEntries(data),
            ),
          )
        }
      >
        {signup && (
          <label>
            Public display name
            <input
              name="name"
              maxLength={60}
              autoComplete="nickname"
              required
            />
          </label>
        )}
        <label>
          Email
          <input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
          />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            minLength={10}
            maxLength={72}
            autoComplete={signup ? "new-password" : "current-password"}
            required
          />
          {signup && <small>Use at least 10 characters.</small>}
        </label>
      </Form>
      <button className="link switch" onClick={() => toggle(!signup)}>
        {signup ? "Already a member? Sign in" : "New to Tandi? Create account"}
      </button>
    </Modal>
  );
}
export function NewRequest({
  close,
  done,
}: {
  close: () => void;
  done: (id: number) => void;
}) {
  const [mode, setMode] = useState("flexible");
  const [category, setCategory] = useState("Electronics");
  return (
    <Modal title="Post a request" close={close}>
      <Form
        label="Publish request"
        save={async (data) => {
          const { id } = await api<{ id: number }>("requests", {
            ...Object.fromEntries(data),
            photos: data.getAll("photos"),
            budget: cents(data.get("budget")),
          });
          done(id);
        }}
      >
        <label>
          What are you looking for?
          <input
            name="title"
            placeholder="e.g. Laptop with 16 GB RAM"
            maxLength={100}
            required
          />
        </label>
        <div className="pair">
          <label>
            Category
            <select
              name="category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {Object.keys(icons).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Budget (USD)
            <input
              name="budget"
              type="number"
              min="0.01"
              max="1000000"
              step="0.01"
              placeholder="500"
              required
            />
          </label>
        </div>
        <div className="pair">
          <label>
            City and country
            <input
              name="location"
              placeholder="Buenos Aires, AR"
              maxLength={80}
              required
            />
          </label>
          <label>
            Condition
            <select
              name="condition"
              key={category === "Services" ? "service" : "goods"}
            >
              {category === "Services" ? (
                <option>Service</option>
              ) : (
                <>
                  <option>New or used</option>
                  <option>New</option>
                  <option>Used</option>
                </>
              )}
            </select>
          </label>
        </div>
        <label>
          Budget preference
          <select
            name="mode"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="flexible">Flexible · Open to higher offers</option>
            <option value="strict">Strict · Set a hard limit</option>
            <option value="hidden">Private · Hide my budget</option>
          </select>
          <small>
            {mode === "strict"
              ? "Higher offers will be blocked."
              : mode === "hidden"
                ? "Only you see the amount. Sellers can offer any price."
                : "Sellers can quote above your target."}
          </small>
        </label>
        <label>
          Requirements
          <textarea
            name="description"
            maxLength={500}
            placeholder="What matters most to you?"
            required
          />
        </label>
        <Photos />
        <small>
          Your name, request and photos will be public. Keep personal contact
          details out of the listing.
        </small>
      </Form>
    </Modal>
  );
}
