import { requestLink } from "./actions";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { sent, error } = await searchParams;
  return (
    <main>
      <h1>Back office sign-in</h1>
      {sent && <p className="ok">If that email belongs to an owner, a sign-in link is on its way. It works once for 15 minutes.</p>}
      {error && <p className="error">That sign-in link is not valid any more. Ask for a new one.</p>}
      <form action={requestLink}>
        <label htmlFor="email">Your email</label>
        <input id="email" name="email" type="email" required autoComplete="email" />
        <p><button type="submit">Email me a sign-in link</button></p>
      </form>
    </main>
  );
}
