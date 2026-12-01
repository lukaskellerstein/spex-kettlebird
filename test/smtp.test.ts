import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { FallbackMailer, OutboxMailer } from '../src/mail/mailer.ts';
import { SmtpMailer } from '../src/mail/smtp.ts';

/** A tiny SMTP server on 127.0.0.1. It records what it gets, and can refuse one command. */
function fakeSmtp(refuse?: string) {
  const seen = { commands: [] as string[], data: '' };
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    socket.write('220 fake ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let end: number;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            socket.write('250 queued\r\n');
          } else seen.data += `${line}\n`;
          continue;
        }
        seen.commands.push(line);
        const verb = line.split(/[ :]/)[0]!;
        if (verb === refuse) socket.write('550 no such user\r\n');
        else if (verb === 'EHLO') socket.write('250-fake\r\n250-8BITMIME\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (verb === 'AUTH') socket.write('235 ok\r\n');
        else if (verb === 'DATA') {
          inData = true;
          socket.write('354 go on\r\n');
        } else if (verb === 'QUIT') socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  const ready = new Promise<number>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port)),
  );
  return { seen, ready, close: () => server.close() };
}

const email = {
  to: 'jana@example.cz',
  subject: 'Potvrzení objednávky',
  text: 'Dobrý den,\n.tečka na začátku řádku\nDěkujeme.',
  tag: 'confirmation',
};

function mailer(port: number) {
  return new SmtpMailer({
    host: '127.0.0.1',
    port,
    security: 'none',
    user: 'shop',
    password: 'secret-pass',
    helloName: 'kettlebird.example',
    from: 'obchod@kettlebird.example',
    fromName: 'Kettlebird',
    timeoutMs: 2000,
  });
}

describe('SMTP mailer', () => {
  const servers: { close(): void }[] = [];
  after(() => servers.forEach((s) => s.close()));

  it('signs in and delivers the message, with dot-stuffing', async () => {
    const server = fakeSmtp();
    servers.push(server);
    await mailer(await server.ready).send(email);

    const [hello, auth, from, to, data] = server.seen.commands;
    assert.equal(hello, 'EHLO kettlebird.example');
    const token = auth!.replace('AUTH PLAIN ', '');
    assert.equal(Buffer.from(token, 'base64').toString('utf8'), '\0shop\0secret-pass');
    assert.equal(from, 'MAIL FROM:<obchod@kettlebird.example> BODY=8BITMIME');
    assert.equal(to, 'RCPT TO:<jana@example.cz>');
    assert.equal(data, 'DATA');
    assert.match(server.seen.data, /^To: jana@example\.cz$/m);
    assert.match(server.seen.data, /^Subject: =\?UTF-8\?B\?/m);
    assert.match(server.seen.data, /^\.\.tečka na začátku řádku$/m);
    assert.equal(server.seen.commands.at(-1), 'QUIT');
  });

  it('keeps a refused email in the outbox and reports the error', async () => {
    const server = fakeSmtp('RCPT');
    servers.push(server);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-smtp-'));
    const outbox = new OutboxMailer({ dir, from: 'obchod@kettlebird.example', fromName: 'Kettlebird' });
    const fallback = new FallbackMailer(mailer(await server.ready), outbox);

    await assert.rejects(fallback.send(email), /SMTP RCPT TO:<jana@example\.cz>: 550/);
    const files = fs.readdirSync(dir);
    assert.equal(files.length, 1);
    assert.match(files[0]!, /_unsent-confirmation_/);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('does not show the password in an error', async () => {
    const server = fakeSmtp('AUTH');
    servers.push(server);
    await assert.rejects(mailer(await server.ready).send(email), (err: Error) => {
      assert.match(err.message, /^SMTP AUTH PLAIN: 550/);
      assert.doesNotMatch(err.message, /c2hvcA|secret/);
      return true;
    });
  });
});

describe('SMTP config', () => {
  it('is off without SMTP_HOST', () => {
    assert.equal(loadConfig({}).smtp, null);
  });

  it('uses STARTTLS on port 587 by default', () => {
    const smtp = loadConfig({ SMTP_HOST: 'smtp.example.cz', BASE_URL: 'https://kettlebird.cz' }).smtp;
    assert.deepEqual(smtp, {
      host: 'smtp.example.cz',
      port: 587,
      security: 'starttls',
      user: undefined,
      password: undefined,
      helloName: 'kettlebird.cz',
    });
  });

  it('refuses unencrypted SMTP to another machine, and a user without a password', () => {
    assert.throws(() => loadConfig({ SMTP_HOST: 'smtp.example.cz', SMTP_SECURITY: 'none' }), /only with SMTP_HOST=localhost/);
    assert.throws(() => loadConfig({ SMTP_HOST: 'smtp.example.cz', SMTP_USER: 'shop' }), /both SMTP_USER/);
    assert.equal(loadConfig({ SMTP_HOST: 'smtp.example.cz', SMTP_SECURITY: 'tls' }).smtp?.port, 465);
  });
});
