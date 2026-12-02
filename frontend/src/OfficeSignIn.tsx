/** The ways into the back office: sign-in, and each owner's first setup. */
import { useState, type FormEvent } from 'react'
import { postJson } from './api'
import { goTo } from './navigate'

const FAILED = 'Something went wrong. Please try again.'

interface Field {
  name: string
  label: string
  type: string
  autoComplete: string
}

const EMAIL: Field = { name: 'email', label: 'Email', type: 'email', autoComplete: 'username' }

interface Props {
  title: string
  url: string
  fields: Field[]
  button: string
  /** What to say for each refusal of the server. */
  refusals: Record<number, string>
  children: React.ReactNode
}

function EntryForm({ title, url, fields, button, refusals, children }: Props) {
  const [message, setMessage] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setMessage(null)
    setSending(true)
    try {
      const response = await postJson(url, values)
      if (response.ok) return goTo('/office')
      setMessage(refusals[response.status] ?? FAILED)
    } catch {
      setMessage(FAILED)
    }
    setSending(false)
  }

  return (
    <>
      <h1>{title}</h1>
      {message && <p role="alert">{message}</p>}
      <form method="post" onSubmit={(event) => void submit(event)}>
        {fields.map((field) => (
          <div key={field.name} className="field">
            <label htmlFor={field.name}>{field.label}</label>
            <input id={field.name} required {...field} />
          </div>
        ))}
        <button type="submit" disabled={sending}>
          {button}
        </button>
      </form>
      <p>{children}</p>
    </>
  )
}

export function SignInPage() {
  return (
    <EntryForm
      title="Owner sign-in"
      url="/api/office/sign-in"
      fields={[
        EMAIL,
        { name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' },
      ]}
      button="Sign in"
      refusals={{ 401: 'Wrong email or password.' }}
    >
      First time here? <a href="/office/setup">Set your password</a>.
    </EntryForm>
  )
}

export function SetupPage() {
  return (
    <EntryForm
      title="First setup"
      url="/api/office/setup"
      fields={[
        EMAIL,
        { name: 'code', label: 'Setup code', type: 'password', autoComplete: 'off' },
        {
          name: 'password',
          label: 'New password (at least 12 characters)',
          type: 'password',
          autoComplete: 'new-password',
        },
      ]}
      button="Set password"
      refusals={{
        403: 'Setup refused. Check your email and the setup code.',
        409: 'You have already set your password. Sign in with it.',
        422: 'The password must have 12 to 200 characters.',
      }}
    >
      Already set up? <a href="/office/sign-in">Sign in</a>.
    </EntryForm>
  )
}
