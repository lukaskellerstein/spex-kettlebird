/** The back office products: the list, adding one and changing one. */
import { useState, type FormEvent } from 'react'
import { sendJson, useLoaded, type Kind } from './api'
import { goTo } from './navigate'
import { OfficeNav } from './OfficeOrders'
import { czk, KIND_NAMES, Waiting } from './parts'

export interface OfficeVariant {
  /** null for teaware, which has no sizes. */
  size_g: number | null
  price_czk: number | null
  stock: number
}

export interface OfficeProduct {
  id: number
  name: string
  kind: Kind
  text: string
  photo_url: string
  /** All sizes of the kind, with a price or not. */
  variants: OfficeVariant[]
  hidden: boolean
}

// The same limits as the server: backend/kettlebird/office_products.py
const PHOTO_MAX_BYTES = 5 * 1024 * 1024
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const PHOTO_RULE = 'The photo must be a JPEG, PNG or WebP of at most 5 MB.'
const NUMBERS_RULE =
  'The price must be whole CZK from 1 to 1,000,000, the stock a whole number from 0 to 1,000,000.'
const SIZES = [50, 100, 250]
const NO_PRICE_RULE = 'A size with no price is not offered in the shop.'
const FAILED = 'Something went wrong. Please try again.'

interface Refusal {
  detail?: { reason?: string; stock?: number } | unknown[]
}

/** Sends a change. A visitor who is no longer signed in goes to sign in: then null. */
async function send(method: 'POST' | 'PUT', url: string, body: unknown) {
  const response = await sendJson(method, url, body)
  if (response.status === 401) {
    goTo('/office/sign-in')
    return null
  }
  const data: unknown = await response.json()
  const detail = response.ok ? undefined : (data as Refusal).detail
  return {
    ok: response.ok,
    status: response.status,
    data: data as OfficeProduct,
    refusal: Array.isArray(detail) ? undefined : detail,
  }
}

const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    // A data URL: the base64 comes after the comma.
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

const photoRefused = (file: File) => !PHOTO_TYPES.includes(file.type) || file.size > PHOTO_MAX_BYTES

const chosenPhoto = (form: HTMLFormElement) =>
  (form.elements.namedItem('photo') as HTMLInputElement).files?.[0]

const value = (form: HTMLFormElement, name: string) =>
  (form.elements.namedItem(name) as HTMLInputElement).value

function TextFields({ product }: { product?: OfficeProduct }) {
  return (
    <>
      <div className="field">
        <label htmlFor="name">Name</label>
        <input id="name" name="name" required maxLength={100} defaultValue={product?.name} />
      </div>
      <div className="field">
        <label htmlFor="text">Text</label>
        <textarea
          id="text"
          name="text"
          required
          rows={5}
          maxLength={2000}
          defaultValue={product?.text}
        />
      </div>
    </>
  )
}

function PhotoField({ label }: { label: string }) {
  return (
    <div className="field">
      <label htmlFor="photo">{label}</label>
      <input id="photo" name="photo" type="file" accept={PHOTO_TYPES.join(',')} />
      <small>{PHOTO_RULE}</small>
    </div>
  )
}

function NumberField(props: { name: string; label: string; min: number } & React.ComponentProps<'input'>) {
  const { name, label, id = name, ...input } = props
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} name={name} type="number" step={1} max={1_000_000} required {...input} />
    </div>
  )
}

/** Hides the product from the shop, or shows it again. */
function HideButton({
  product,
  onChange,
}: {
  product: OfficeProduct
  onChange: (changed: OfficeProduct) => void
}) {
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function toggle() {
    setSending(true)
    setFailed(false)
    try {
      const answer = await send('PUT', `/api/office/products/${product.id}/hidden`, {
        hidden: !product.hidden,
      })
      if (answer?.ok) onChange(answer.data)
      else if (answer) setFailed(true)
    } catch {
      setFailed(true)
    }
    setSending(false)
  }

  return (
    <>
      <button
        type="button"
        disabled={sending}
        aria-label={`${product.hidden ? 'Show' : 'Hide'} ${product.name}`}
        onClick={() => void toggle()}
      >
        {product.hidden ? 'Show' : 'Hide'}
      </button>
      {failed && <span role="alert">{FAILED}</span>}
    </>
  )
}

function ProductList({ loaded }: { loaded: OfficeProduct[] }) {
  const [products, setProducts] = useState(loaded)
  const replace = (changed: OfficeProduct) =>
    setProducts((all) => all.map((p) => (p.id === changed.id ? changed : p)))

  return (
    <ul className="lines">
      {products.map((product) => (
        <li key={product.id}>
          <img className="thumb" src={product.photo_url} alt="" />
          <a href={`/office/products/${product.id}`}>{product.name}</a>
          <span>{KIND_NAMES[product.kind]}</span>
          {product.variants.map((variant) => (
            <span key={variant.size_g}>
              {variant.size_g !== null && `${variant.size_g} g: `}
              {variant.price_czk === null ? 'No price' : czk(variant.price_czk)},{' '}
              {variant.stock} in stock
            </span>
          ))}
          <strong>{product.hidden ? 'Hidden' : 'In the shop'}</strong>
          <HideButton product={product} onChange={replace} />
        </li>
      ))}
    </ul>
  )
}

export function OfficeProductsPage() {
  const loaded = useLoaded<{ products: OfficeProduct[] }>('/api/office/products')
  if (loaded.state !== 'ready') return <Waiting state={loaded.state} />
  return (
    <>
      <OfficeNav />
      <h1>Products</h1>
      <p>
        <a href="/office/products/new">Add a product</a>
      </p>
      <ProductList loaded={loaded.data.products} />
    </>
  )
}

/** The price and stock of a new product: one pair for teaware, one for each size of a tea. */
function NewPrices({ teaware }: { teaware: boolean }) {
  if (teaware) {
    return (
      <>
        <NumberField name="price_czk" label="Price in CZK" min={1} />
        <NumberField name="stock" label="Stock" min={0} />
      </>
    )
  }
  return (
    <>
      <p>{NO_PRICE_RULE} Give at least one size a price.</p>
      {SIZES.map((size) => (
        <fieldset key={size}>
          <legend>{size} g</legend>
          <NumberField
            name={`price_czk_${size}`}
            label={`Price of ${size} g in CZK`}
            min={1}
            required={false}
          />
          <NumberField
            name={`stock_${size}`}
            label={`Stock of ${size} g`}
            min={0}
            required={false}
          />
        </fieldset>
      ))}
    </>
  )
}

/** An empty price is no price; an empty stock is none. */
function newVariants(form: HTMLFormElement, teaware: boolean) {
  const variant = (size_g: number | null, suffix: string) => {
    const price = value(form, `price_czk${suffix}`)
    return {
      size_g,
      price_czk: price === '' ? null : Number(price),
      stock: Number(value(form, `stock${suffix}`)),
    }
  }
  return teaware ? [variant(null, '')] : SIZES.map((size) => variant(size, `_${size}`))
}

export function NewProductPage() {
  const [kind, setKind] = useState('')
  const teaware = kind === 'teaware'
  const [message, setMessage] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const photo = chosenPhoto(form)
    if (!photo) return setMessage('Choose a photo.')
    if (photoRefused(photo)) return setMessage(PHOTO_RULE)
    const variants = newVariants(form, teaware)
    if (variants.every((v) => v.price_czk === null)) return setMessage('Give a price.')
    setMessage(null)
    setSending(true)
    try {
      const answer = await send('POST', '/api/office/products', {
        name: value(form, 'name'),
        kind: value(form, 'kind'),
        text: value(form, 'text'),
        photo: await base64(photo),
        variants,
      })
      if (!answer) return
      if (answer.ok) return goTo('/office/products')
      if (answer.refusal?.reason === 'photo') setMessage(PHOTO_RULE)
      else if (answer.status === 422) setMessage(`Check the fields. ${NUMBERS_RULE}`)
      else setMessage(FAILED)
    } catch {
      setMessage(FAILED)
    }
    setSending(false)
  }

  return (
    <>
      <OfficeNav />
      <h1>Add a product</h1>
      <form method="post" onSubmit={(event) => void submit(event)}>
        <TextFields />
        <div className="field">
          <label htmlFor="kind">Kind</label>
          <select
            id="kind"
            name="kind"
            required
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="" disabled>
              Choose…
            </option>
            {Object.entries(KIND_NAMES).map(([kind, name]) => (
              <option key={kind} value={kind}>
                {name}
              </option>
            ))}
          </select>
          <small>The kind cannot be changed later.</small>
        </div>
        <PhotoField label="Photo" />
        {kind !== '' && <NewPrices teaware={teaware} />}
        {message && <p role="alert">{message}</p>}
        <button type="submit" disabled={sending}>
          Add product
        </button>
      </form>
    </>
  )
}

function DetailsForm({
  product,
  onChange,
}: {
  product: OfficeProduct
  onChange: (changed: OfficeProduct) => void
}) {
  const [message, setMessage] = useState<{ ok: boolean; words: string } | null>(null)
  const [sending, setSending] = useState(false)
  const refuse = (words: string) => setMessage({ ok: false, words })

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const photo = chosenPhoto(form)
    if (photo && photoRefused(photo)) return refuse(PHOTO_RULE)
    setMessage(null)
    setSending(true)
    try {
      const answer = await send('PUT', `/api/office/products/${product.id}`, {
        name: value(form, 'name'),
        text: value(form, 'text'),
        photo: photo ? await base64(photo) : null,
      })
      if (!answer) return
      if (answer.ok) {
        onChange(answer.data)
        // So that the same photo is not sent again.
        ;(form.elements.namedItem('photo') as HTMLInputElement).value = ''
        setMessage({ ok: true, words: 'Saved.' })
      } else if (answer.refusal?.reason === 'photo') refuse(PHOTO_RULE)
      else if (answer.status === 422) refuse('Check the name and the text.')
      else refuse(FAILED)
    } catch {
      refuse(FAILED)
    }
    setSending(false)
  }

  return (
    <form aria-label="Name, text and photo" method="post" onSubmit={(e) => void submit(e)}>
      <h2>Name, text and photo</h2>
      <TextFields product={product} />
      <img className="preview" src={product.photo_url} alt={`Photo of ${product.name}`} />
      <PhotoField label="New photo (leave empty to keep this one)" />
      {message && <p role={message.ok ? 'status' : 'alert'}>{message.words}</p>}
      <button type="submit" disabled={sending}>
        Save
      </button>
    </form>
  )
}

function PriceForm({
  product,
  variant,
  onChange,
}: {
  product: OfficeProduct
  variant: OfficeVariant
  onChange: (changed: OfficeProduct) => void
}) {
  const size = variant.size_g
  const of = size === null ? '' : ` of ${size} g`
  const [price, setPrice] = useState(String(variant.price_czk ?? ''))
  const [stock, setStock] = useState(String(variant.stock))
  // The stock as last heard from the server.
  const [seen, setSeen] = useState(variant.stock)
  const [message, setMessage] = useState<{ ok: boolean; words: string } | null>(null)
  const [sending, setSending] = useState(false)
  const refuse = (words: string) => setMessage({ ok: false, words })

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage(null)
    setSending(true)
    try {
      const answer = await send('PUT', `/api/office/products/${product.id}/price-stock`, {
        size_g: size,
        price_czk: price === '' ? null : Number(price),
        stock: Number(stock),
        seen_stock: seen,
      })
      if (!answer) return
      if (answer.ok) {
        onChange(answer.data)
        const saved = answer.data.variants.find((v) => v.size_g === size)!
        setStock(String(saved.stock))
        setSeen(saved.stock)
        setMessage({ ok: true, words: `Saved. ${saved.stock} in stock.` })
      } else if (answer.refusal?.reason === 'stock' && answer.refusal.stock !== undefined) {
        const now = answer.refusal.stock
        setStock(String(now))
        setSeen(now)
        refuse(`Nothing was saved: the stock changed meanwhile and is now ${now}. Check and save again.`)
      } else if (answer.status === 422) refuse(NUMBERS_RULE)
      else refuse(FAILED)
    } catch {
      refuse(FAILED)
    }
    setSending(false)
  }

  return (
    <form aria-label={`Price and stock${of}`} method="post" onSubmit={(e) => void submit(e)}>
      <h2>Price and stock{of}</h2>
      <NumberField
        id={`price_czk${size ?? ''}`}
        name="price_czk"
        label="Price in CZK"
        min={1}
        required={size === null}
        value={price}
        onChange={(e) => setPrice(e.target.value)}
      />
      <NumberField
        id={`stock${size ?? ''}`}
        name="stock"
        label="Stock"
        min={0}
        value={stock}
        onChange={(e) => setStock(e.target.value)}
      />
      {message && <p role={message.ok ? 'status' : 'alert'}>{message.words}</p>}
      <button type="submit" disabled={sending}>
        Save price and stock{of}
      </button>
    </form>
  )
}

function ProductEditor({ loaded }: { loaded: OfficeProduct }) {
  const [product, setProduct] = useState(loaded)
  return (
    <>
      <OfficeNav />
      <h1>{product.name}</h1>
      <p>
        {KIND_NAMES[product.kind]} · {product.hidden ? 'Hidden from the shop' : 'In the shop'}{' '}
        <HideButton product={product} onChange={setProduct} />
      </p>
      <DetailsForm product={product} onChange={setProduct} />
      {product.kind !== 'teaware' && <p>{NO_PRICE_RULE}</p>}
      {product.variants.map((variant) => (
        <PriceForm
          key={variant.size_g}
          product={product}
          variant={variant}
          onChange={setProduct}
        />
      ))}
    </>
  )
}

export function EditProductPage({ id }: { id: string }) {
  const product = useLoaded<OfficeProduct>(`/api/office/products/${id}`)
  if (product.state !== 'ready') return <Waiting state={product.state} />
  return <ProductEditor loaded={product.data} />
}
