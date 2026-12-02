import { confirmSignIn } from "../actions";

// The link only shows a button; the token is spent on the click, so mail scanners that open links cannot use it up.
export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <main>
      <h1>Sign in</h1>
      <form action={confirmSignIn}>
        <input type="hidden" name="token" value={token ?? ""} />
        <button type="submit">Sign in to the back office</button>
      </form>
    </main>
  );
}
