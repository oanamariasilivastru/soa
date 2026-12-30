import nodemailer, { type SendMailOptions } from 'nodemailer';

// SMTP server of the environment (Mailpit in docker compose: every e-mail is visible at http://localhost:8025).
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST ?? 'mailpit',
  port: Number(process.env.SMTP_PORT ?? 1025),
  secure: false,
  ignoreTLS: true,
});

export const MAIL_FROM = process.env.MAIL_FROM ?? 'ClinicFlow <no-reply@clinicflow.local>';

export function sendMail(message: SendMailOptions) {
  return transporter.sendMail({ from: MAIL_FROM, ...message });
}
