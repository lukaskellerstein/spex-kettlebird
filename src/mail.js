// Email: always saved to data/outbox/; also sent when SMTP_URL is set
// (smtp://user:pass@host:587 uses STARTTLS, smtps://user:pass@host:465 uses TLS).
import net from 'node:net';
import tls from 'node:tls';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';

const addr = (s) => /<([^>]+)>/.exec(s)?.[1] ?? s;
const b64 = (s) => Buffer.from(s).toString('base64');

function smtpSend(url, from, to, message) {
  const u = new URL(url);
  const secure = u.protocol === 'smtps:';
  const port = Number(u.port) || (secure ? 465 : 587);
  return new Promise((resolve, reject) => {
    let sock = secure ? tls.connect(port, u.hostname) : net.connect(port, u.hostname);
    let buf = '', waiting = null;
    const onData = (d) => {
      buf += d;
      const lines = buf.split('\r\n');
      if (lines.length < 2) return;
      const last = lines[lines.length - 2];
      if (/^\d{3} /.test(last) && waiting) { const w = waiting; waiting = null; const text = buf; buf = ''; w(text); }
    };
    const attach = () => { sock.setEncoding('utf8'); sock.on('data', onData); sock.on('error', reject); };
    const reply = () => new Promise((r) => { waiting = r; });
    const cmd = async (line, ok) => {
      sock.write(line + '\r\n');
      const r = await reply();
      if (!r.startsWith(ok)) throw new Error(`SMTP error after "${line.split(' ')[0]}": ${r.trim()}`);
      return r;
    };
    attach();
    (async () => {
      let r = await reply(); if (!r.startsWith('220')) throw new Error(r);
      const ehlo = await cmd('EHLO kettlebird', '250');
      if (!secure && /STARTTLS/i.test(ehlo)) {
        await cmd('STARTTLS', '220');
        sock.removeAllListeners('data');
        sock = tls.connect({ socket: sock, servername: u.hostname });
        attach();
        await cmd('EHLO kettlebird', '250');
      }
      if (u.username) {
        await cmd('AUTH LOGIN', '334');
        await cmd(b64(decodeURIComponent(u.username)), '334');
        await cmd(b64(decodeURIComponent(u.password)), '235');
      }
      await cmd(`MAIL FROM:<${addr(from)}>`, '250');
      await cmd(`RCPT TO:<${addr(to)}>`, '250');
      await cmd('DATA', '354');
      await cmd(message.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..') + '\r\n.', '250');
      await cmd('QUIT', '221').catch(() => {});
      sock.end();
    })().then(resolve, (e) => { sock.destroy(); reject(e); });
  });
}

export async function sendMail({ to, subject, text }) {
  const message = [
    `From: ${config.mailFrom}`, `To: ${to}`, `Date: ${new Date().toUTCString()}`,
    `Subject: =?UTF-8?B?${b64(subject)}?=`, 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
    b64(text).replace(/(.{76})/g, '$1\n'),
  ].join('\n');
  const dir = path.join(path.dirname(config.dbFile), 'outbox');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${Date.now()}-${to.replace(/[^\w.@-]/g, '_')}.txt`), `To: ${to}\nSubject: ${subject}\n\n${text}\n`);
  if (!config.smtpUrl) return { sent: false };
  try { await smtpSend(config.smtpUrl, config.mailFrom, to, message); return { sent: true }; }
  catch (err) { console.error('Email could not be sent:', err.message); return { sent: false, error: err.message }; }
}
void ROOT;
