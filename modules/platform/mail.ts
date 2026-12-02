// One outbound mail rail (AD-7). Adapter chosen by env: Resend HTTP API when RESEND_API_KEY is set,
// else a console adapter that logs the message (dev) — and records it for tests.

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export const outbox: Mail[] = [];

export async function sendMail(mail: Mail): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    outbox.push(mail);
    if (process.env.NODE_ENV !== "test") {
      console.log(`[mail] to=${mail.to} subject=${mail.subject}\n${mail.text}`);
    }
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.MAIL_FROM ?? "Kettlebird <shop@example.com>",
      to: [mail.to],
      subject: mail.subject,
      text: mail.text,
    }),
  });
  if (!res.ok) throw new Error(`mail service answered ${res.status}`);
}
