export const money = (cents, currency = 'EUR') =>
  `${(cents / 100).toFixed(2)} ${currency}`;

export function confirmationEmail(order, { shopName, currency }) {
  const lines = order.items.map(i =>
    `${i.qty} × ${i.name}${i.label ? ` (${i.label})` : ''} — ${money(i.unitCents * i.qty, currency)}`);
  const text = [
    `Hello ${order.name},`,
    '',
    `Thank you for your order #${order.id} at ${shopName}. We have received your payment.`,
    '',
    ...lines,
    `Shipping — ${money(order.shippingCents, currency)}`,
    `Total — ${money(order.totalCents, currency)}`,
    '',
    'We will send it to:',
    order.name, order.address, `${order.postcode} ${order.city}`,
    '',
    `We will email you again when it ships. — ${shopName}`,
  ].join('\n');
  return { to: order.email, subject: `${shopName}: your order #${order.id}`, text };
}

export function shippedEmail(order, { shopName }) {
  return {
    to: order.email,
    subject: `${shopName}: your order #${order.id} is on its way`,
    text: `Hello ${order.name},\n\nYour order #${order.id} has been shipped to ${order.address}, ${order.postcode} ${order.city}.\n\n— ${shopName}`,
  };
}

/** Sends through Resend (https://resend.com) when a key is set; otherwise just logs. */
export function makeSender({ resendKey, from, fetch = globalThis.fetch, log = (m) => console.log(`[email → ${m.to}] ${m.subject}\n${m.text}\n`) }) {
  if (!resendKey) return async (m) => { log(m); };
  return async (m) => {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text }),
    });
    if (!res.ok) throw new Error('email provider refused the message');
  };
}
