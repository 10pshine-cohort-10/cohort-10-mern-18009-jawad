import nodemailer, { type Transporter } from "nodemailer";

import { env } from "../config/env.js";

type MailerConfiguration = Pick<
  typeof env,
  "SMTP_HOST" | "SMTP_PORT" | "SMTP_SECURE" | "SMTP_USER" | "SMTP_PASS"
>;

export const createMailerOptions = (
  configuration: MailerConfiguration = env,
) => ({
  host: configuration.SMTP_HOST,
  port: configuration.SMTP_PORT,
  secure: configuration.SMTP_SECURE,
  ...(!configuration.SMTP_SECURE ? { requireTLS: true } : {}),
  auth: {
    user: configuration.SMTP_USER,
    pass: configuration.SMTP_PASS,
  },
});

const createMailer = (): Transporter | null => {
  if (!env.MAIL_ENABLED) {
    return null;
  }

  return nodemailer.createTransport(createMailerOptions());
};

export const mailer = createMailer();
