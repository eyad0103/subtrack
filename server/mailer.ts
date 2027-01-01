import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  description: string;
  send: (mail: OutgoingMail) => Promise<void>;
}

export interface MailerOptions {
  env?: Record<string, string | undefined>;
  rootDir?: string;
}

export function createMailer(options: MailerOptions = {}): Mailer {
  const env = options.env ?? process.env;
  const rootDir = options.rootDir ?? process.cwd();
  const apiKey = (env.SUBTRACK_RESEND_API_KEY ?? '').trim();
  const from = (env.SUBTRACK_MAIL_FROM ?? '').trim();

  if (apiKey && from) {
    return {
      description: `Resend (from ${from})`,
      async send(mail) {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from,
            to: [mail.to],
            subject: mail.subject,
            text: mail.text,
          }),
        });
        if (!response.ok) {
          throw new Error(`Email provider responded with status ${response.status}`);
        }
      },
    };
  }

  if ((env.NODE_ENV ?? '').toLowerCase() === 'production') {
    return {
      description: 'not configured (set SUBTRACK_RESEND_API_KEY and SUBTRACK_MAIL_FROM to deliver password reset emails)',
      async send() {
        throw new Error('Email delivery is not configured on this server.');
      },
    };
  }

  const outboxDir = resolve(rootDir, env.SUBTRACK_OUTBOX_DIR ?? 'data/outbox');
  return {
    description: `local outbox (${outboxDir})`,
    async send(mail) {
      await mkdir(outboxDir, { recursive: true });
      const file = resolve(outboxDir, `${Date.now()}-${randomBytes(4).toString('hex')}.eml`);
      const content = [
        `To: ${mail.to}`,
        `Subject: ${mail.subject}`,
        'Content-Type: text/plain; charset=utf-8',
        '',
        mail.text,
        '',
      ].join('\r\n');
      await writeFile(file, content, { encoding: 'utf8', mode: 0o600 });
    },
  };
}
