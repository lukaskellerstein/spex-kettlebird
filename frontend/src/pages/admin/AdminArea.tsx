import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, Route, Routes } from "react-router-dom";
import { api } from "../../api";
import { Orders } from "./Orders";
import { postJson } from "./send";
import { ProductForm } from "./ProductForm";
import { ProductList } from "./ProductList";

interface Status {
  setup_needed: boolean;
  username: string | null;
}

function values(event: FormEvent<HTMLFormElement>): Record<string, string> {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
}

function Gate({
  title,
  button,
  send,
  children,
}: {
  title: string;
  button: string;
  send: (form: Record<string, string>) => Promise<unknown>;
  children: ReactNode;
}) {
  const [error, setError] = useState("");
  return (
    <form
      onSubmit={(event) => {
        setError("");
        send(values(event)).catch((failure: Error) => setError(failure.message));
      }}
    >
      <h2>{title}</h2>
      {children}
      {error && <p className="error">{error}</p>}
      <button>{button}</button>
    </form>
  );
}

function Setup({ done }: { done: () => void }) {
  return (
    <Gate
      title="First setup"
      button="Create the two accounts"
      send={(form) =>
        postJson("/api/auth/setup", {
          code: form.code,
          accounts: [1, 2].map((n) => ({
            username: form[`username${n}`],
            password: form[`password${n}`],
          })),
        }).then(done)
      }
    >
      <label>
        Setup code <input name="code" type="password" required />
      </label>
      {[1, 2].map((n) => (
        <fieldset key={n}>
          <legend>Owner {n}</legend>
          <label>
            User name <input name={`username${n}`} required minLength={2} />
          </label>
          <label>
            Password (at least 10 characters){" "}
            <input name={`password${n}`} type="password" required minLength={10} />
          </label>
        </fieldset>
      ))}
    </Gate>
  );
}

function SignIn({ done }: { done: () => void }) {
  return (
    <Gate
      title="Sign in"
      button="Sign in"
      send={(form) => postJson("/api/auth/login", form).then(done)}
    >
      <label>
        User name <input name="username" required autoComplete="username" />
      </label>
      <label>
        Password <input name="password" type="password" required autoComplete="current-password" />
      </label>
    </Gate>
  );
}

/** Everything under /admin: no page shows before the server says who is signed in. */
export function AdminArea() {
  const [status, setStatus] = useState<Status>();
  const [error, setError] = useState("");
  const refresh = useCallback(() => {
    api<Status>("/api/auth/status").then(setStatus, (failure: Error) => setError(failure.message));
  }, []);
  useEffect(refresh, [refresh]);

  if (error) return <p className="error">{error}</p>;
  if (!status) return <p>Loading…</p>;
  if (status.setup_needed) return <Setup done={refresh} />;
  if (!status.username) return <SignIn done={refresh} />;
  return (
    <>
      <nav>
        <Link to="/admin">Products</Link> · <Link to="/admin/orders">Orders</Link> ·{" "}
        {status.username}{" "}
        <button onClick={() => postJson("/api/auth/logout", {}).then(refresh)}>Sign out</button>
      </nav>
      <Routes>
        <Route index element={<ProductList />} />
        <Route path="orders" element={<Orders />} />
        <Route path="products/:id" element={<ProductForm />} />
        <Route path="*" element={<p>Page not found.</p>} />
      </Routes>
    </>
  );
}
