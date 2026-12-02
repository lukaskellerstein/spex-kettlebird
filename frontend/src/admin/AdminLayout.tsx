import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { api, ApiError } from "../api";
import { errorText } from "../text";

export default function AdminLayout() {
  // undefined: not known yet; null: signed out.
  const [email, setEmail] = useState<string | null>();
  const [error, setError] = useState<string>();

  const check = useCallback(async () => {
    try {
      setEmail((await api<{ email: string }>("/admin/me")).email);
    } catch (e) {
      setEmail(null);
      if (!(e instanceof ApiError && e.status === 401)) setError(errorText(e));
    }
  }, []);
  useEffect(() => void check(), [check]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    try {
      await api("/admin/login", "POST", Object.fromEntries(new FormData(event.currentTarget)));
      await check();
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (email === undefined) return <main>Načítám…</main>;
  if (email === null)
    return (
      <main>
        <h1>Správa obchodu</h1>
        <form className="form" onSubmit={login}>
          <label>
            E-mail
            <input name="email" type="email" autoComplete="username" required />
          </label>
          <label>
            Heslo
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary">Přihlásit</button>
        </form>
      </main>
    );
  return (
    <>
      <header className="admin">
        <strong>Správa</strong>
        <nav>
          <NavLink to="/admin" end>Objednávky</NavLink>
          <NavLink to="/admin/zbozi">Zboží</NavLink>
          <Link to="/">Obchod</Link>
        </nav>
        <span className="muted">{email}</span>
        <button
          onClick={async () => {
            await api("/admin/logout", "POST").catch(() => {});
            setEmail(null);
          }}
        >
          Odhlásit
        </button>
      </header>
      <main>
        <Outlet context={{ expired: () => setEmail(null) }} />
      </main>
    </>
  );
}
