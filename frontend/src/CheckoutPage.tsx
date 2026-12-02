import { useState, type FormEvent } from 'react'
import { postJson, type PlacedOrder } from './api'
import { EmptyBasket } from './BasketPage'
import { basketOrdered, useBasket } from './basket'
import { goTo } from './navigate'
import { OrderSummary } from './OrderPage'
import { Waiting } from './parts'
import { QuoteLines, Totals, useQuote } from './quote'

// The same rules as the API: backend/kettlebird/orders.py
const EMAIL = /^[^@\s,;<>]+@[^@\s,;<>.]+(\.[^@\s,;<>.]+)+$/
const POSTCODE = /^\s*[0-9]{3} ?[0-9]{2}\s*$/

const filled = (value: string) => value.trim() !== ''

const FIELDS = [
  {
    name: 'name',
    label: 'Name',
    autoComplete: 'name',
    valid: filled,
    error: 'Enter your name.',
  },
  {
    name: 'street',
    label: 'Street and number',
    autoComplete: 'street-address',
    valid: filled,
    error: 'Enter your street and number.',
  },
  {
    name: 'city',
    label: 'City',
    autoComplete: 'address-level2',
    valid: filled,
    error: 'Enter your city.',
  },
  {
    name: 'postcode',
    label: 'Postcode (5 digits, Czechia)',
    autoComplete: 'postal-code',
    valid: (value: string) => POSTCODE.test(value),
    error: 'Enter a 5-digit Czech postcode.',
  },
  {
    name: 'email',
    label: 'Email',
    autoComplete: 'email',
    valid: (value: string) => EMAIL.test(value),
    error: 'Enter a valid email address.',
  },
] as const

type FieldName = (typeof FIELDS)[number]['name']

const TERMS_ERROR = 'Accept the terms to place the order.'
const CHANGED = 'Your order was not placed: stock or prices have changed. Please check it again.'
const FAILED = 'Something went wrong and your order was not placed. Please try again.'

export function CheckoutPage() {
  const basket = useBasket()
  const { quote, failed, fresh, refresh } = useQuote(basket)
  // The customer's details live only on this page: nothing keeps them in the browser.
  const [values, setValues] = useState<Record<FieldName, string>>({
    name: '',
    street: '',
    city: '',
    postcode: '',
    email: '',
  })
  const [accepted, setAccepted] = useState(false)
  const [wrong, setWrong] = useState<string[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [placed, setPlaced] = useState<PlacedOrder | null>(null)

  if (placed) return <OrderSummary order={placed} token={placed.token} />

  const blocked = quote?.lines.some((line) => line.problem) ?? false

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!quote || !fresh || blocked || sending) return
    const invalid: string[] = FIELDS.filter((f) => !f.valid(values[f.name])).map((f) => f.name)
    if (!accepted) invalid.push('accept_terms')
    setWrong(invalid)
    setMessage(null)
    if (invalid.length > 0) return

    setSending(true)
    try {
      const response = await postJson('/api/orders', {
        ...values,
        accept_terms: accepted,
        lines: basket,
        expected_total_czk: quote.total_czk,
      })
      if (response.status === 201) {
        const order = (await response.json()) as PlacedOrder
        basketOrdered(order.token)
        // A reload or a step back now shows the saved order and cannot place it a second time.
        window.history.replaceState(null, '', `/orders/${order.token}`)
        setPlaced(order)
        if (order.payment_url) goTo(order.payment_url)
        return
      }
      if (response.status === 409) {
        setMessage(CHANGED)
        refresh()
      } else if (response.status === 422) {
        const { detail } = (await response.json()) as { detail: { loc: string[] }[] }
        const refused = detail.map((error) => error.loc[1])
        setWrong(refused)
        if (!refused.some((name) => FIELDS.some((f) => f.name === name))) setMessage(FAILED)
      } else {
        setMessage(FAILED)
      }
    } catch {
      setMessage(FAILED)
    }
    setSending(false)
  }

  function content() {
    if (basket.length === 0) return <EmptyBasket />
    if (failed) return <Waiting state="failed" />
    if (!quote) return <Waiting state="loading" />
    return (
      <>
        <QuoteLines lines={quote.lines} />
        <Totals {...quote} />
        <p>
          <a href="/basket">Change your basket</a>
        </p>
        {message && <p role="alert">{message}</p>}
        <form noValidate onSubmit={(event) => void submit(event)}>
          <p>We ship inside Czechia only.</p>
          {FIELDS.map((field) => {
            const invalid = wrong.includes(field.name)
            return (
              <div key={field.name} className="field">
                <label htmlFor={field.name}>{field.label}</label>
                <input
                  id={field.name}
                  name={field.name}
                  type={field.name === 'email' ? 'email' : 'text'}
                  autoComplete={field.autoComplete}
                  maxLength={field.name === 'email' ? 254 : 200}
                  value={values[field.name]}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? `${field.name}-error` : undefined}
                  onChange={(event) => setValues({ ...values, [field.name]: event.target.value })}
                />
                {invalid && (
                  <span id={`${field.name}-error`} className="out-of-stock">
                    {field.error}
                  </span>
                )}
              </div>
            )
          })}
          <p>
            <label>
              <input
                type="checkbox"
                checked={accepted}
                onChange={(event) => setAccepted(event.target.checked)}
              />{' '}
              I accept the terms and conditions
            </label>
          </p>
          {/* New tabs, so that reading them does not empty the form. */}
          <p>
            Read the{' '}
            <a href="/terms" target="_blank">
              terms and conditions
            </a>
            , the{' '}
            <a href="/privacy" target="_blank">
              privacy notice
            </a>{' '}
            and how to{' '}
            <a href="/withdrawal" target="_blank">
              withdraw from the contract
            </a>
            .
          </p>
          {wrong.includes('accept_terms') && <p className="out-of-stock">{TERMS_ERROR}</p>}
          {blocked && <p>Change your basket to order.</p>}
          <button type="submit" disabled={!fresh || blocked || sending}>
            Place order
          </button>
          <p>Placing the order obliges you to pay the total above.</p>
        </form>
      </>
    )
  }

  return (
    <>
      <h1>Checkout</h1>
      {content()}
    </>
  )
}
