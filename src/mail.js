// Email. With SMTP_URL set we talk SMTP ourselves (no libraries); otherwise every mail is saved to data/outbox
// so the shop works, and can be checked, before any mail account exists.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import { config } from './config.js';
import { money } from './util.js';

function addr(s) { return (String(s).match(/<([^>]+)>/) || [null, s])[1].trim(); }
function clean(s) { return String(s).replace(/[\r\n]+/g, ' '); }

function encodeHeader(s) {
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
}

export function buildMessage({ from, to, subject, text }) {
  const body = Buffer.from(text.replace(/\r?\n/g, '\r\n')).toString('base64').replace(/(.{76})/g, '$1\r\n');
  return [
    `From: ${clean(from)}`, `To: ${clean(to)}`, `Subject: ${encodeHeader(clean(subject))}`,
    `Date: ${new Date().toUTCString()}`, `Message-ID: <${Date.now()}.${Math.random().toString(36).slice(2)}@kettlebird>`,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', body, '',
  ].join('\r\n');
}

function smtpSend(urlText, from, to, message) {
  const url = new URL(urlText);
  const implicitTls = url.protocol === 'smtps:';
  const port = Number(url.port) || (implicitTls ? 465 : 587);
  return new Promise((resolve, reject) => {
    let socket = implicitTls
      ? tls.connect({ host: url.hostname, port, servername: url.hostname })
      : net.connect({ host: url.hostname, port });
    let buffer = '';
    let waiter = null;
    const fail = (e) => { socket.destroy(); reject(e instanceof Error ? e : new Error(String(e))); };
    const attach = () => {
      socket.setTimeout(20000, () => fail(new Error('SMTP timeout')));
      socket.on('error', fail);
      socket.on('data', (d) => {
        buffer += d.toString('utf8');
        const lines = buffer.split('\r\n');
        const last = lines.filter(Boolean).at(-1);
        if (last && /^\d{3} /.test(last) && buffer.endsWith('\r\n') && waiter) {
          const w = waiter; waiter = null; const text = buffer; buffer = '';
          w(text);
        }
      });
    };
    attach();
    const read = () => new Promise((r) => { waiter = r; });
    const expect = async (codes) => {
      const text = await read();
      if (!codes.includes(text.slice(0, 3))) throw new Error(`SMTP said: ${text.trim()}`);
      return text;
    };
    const cmd = async (line, codes) => { socket.write(line + '\r\n'); return expect(codes); };
    (async () => {
      await expect(['220']);
      let caps = await cmd('EHLO kettlebird', ['250']);
      if (!implicitTls && /STARTTLS/i.test(caps)) {
        await cmd('STARTTLS', ['220']);
        socket.removeAllListeners('data');
        socket = tls.connect({ socket, servername: url.hostname });
        buffer = '';
        attach();
        caps = await cmd('EHLO kettlebird', ['250']);
      }
      if (url.username) {
        const user = decodeURIComponent(url.username);
        const pass = decodeURIComponent(url.password);
        await cmd('AUTH PLAIN ' + Buffer.from(`\0${user}\0${pass}`).toString('base64'), ['235']);
      }
      await cmd(`MAIL FROM:<${addr(from)}>`, ['250']);
      await cmd(`RCPT TO:<${addr(to)}>`, ['250', '251']);
      await cmd('DATA', ['354']);
      await cmd(message.replace(/^\./gm, '..') + '\r\n.', ['250']);
      await cmd('QUIT', ['221']).catch(() => {});
      socket.end();
      resolve();
    })().catch(fail);
  });
}

/** Send one email. Never throws: a failed email must not undo an order. Returns true when delivered or saved. */
export async function sendMail({ to, subject, text }) {
  const from = config.mailFrom;
  const message = buildMessage({ from, to, subject, text });
  try {
    if (config.smtpUrl) {
      await smtpSend(config.smtpUrl, from, to, message);
    } else {
      const dir = path.join(config.dataDir, 'outbox');
      fs.mkdirSync(dir, { recursive: true });
      const safe = addr(to).replace(/[^a-z0-9@._-]/gi, '_');
      fs.writeFileSync(path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}_${safe}.eml`), message);
    }
    return true;
  } catch (e) {
    console.error(`[mail] could not send "${subject}" to ${to}: ${e.message}`);
    return false;
  }
}

export function orderConfirmationText(order) {
  const lines = order.items.map((i) =>
    `  ${i.qty} x ${i.product_name}${i.variant_label ? ' (' + i.variant_label + ')' : ''}  ${money(i.unit_price_cents * i.qty, order.currency)}`);
  return [
    `Hello ${order.name},`, '',
    `Thank you for your order at ${config.shopName}! We have received your payment.`, '',
    `Order ${order.number}`, ...lines, '',
    `Shipping: ${money(order.shipping_cents, order.currency)}`,
    `Total: ${money(order.total_cents, order.currency)}`, '',
    'We will send it to:', `  ${order.name}`, `  ${order.address1}`, ...(order.address2 ? [`  ${order.address2}`] : []),
    `  ${order.postal_code} ${order.city}`, `  ${order.country}`, '',
    `You can look at your order any time: ${config.baseUrl}/order/${order.token}`, '',
    `We will write again when your parcel is on its way.`, '', `${config.shopName}`,
  ].join('\n');
}

export function shippedText(order) {
  return [
    `Hello ${order.name},`, '',
    `Good news: your order ${order.number} is on its way to ${order.postal_code} ${order.city}.`, '',
    `Order details: ${config.baseUrl}/order/${order.token}`, '', `${config.shopName}`,
  ].join('\n');
}

export async function sendOrderConfirmation(order) {
  const ok = await sendMail({ to: order.email, subject: `Your ${config.shopName} order ${order.number}`, text: orderConfirmationText(order) });
  if (config.ownerEmail) {
    await sendMail({ to: config.ownerEmail, subject: `New order ${order.number} (${money(order.total_cents, order.currency)})`,
      text: `New paid order ${order.number} from ${order.name}.\n\n${config.baseUrl}/admin/orders/${order.id}` });
  }
  return ok;
}

export function sendShipped(order) {
  return sendMail({ to: order.email, subject: `Your ${config.shopName} order ${order.number} has shipped`, text: shippedText(order) });
}
