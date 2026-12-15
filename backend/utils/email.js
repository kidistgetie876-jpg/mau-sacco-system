const fs = require('node:fs');
const tls = require('node:tls');
const nodemailer = require('nodemailer');

function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.replace(/\s+/g, '');
  const from = process.env.SMTP_FROM?.trim();

  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !pass || !from) {
    return null;
  }
  return { host, port, user, pass, from };
}

async function sendSmtpMail({ to, subject, text, html }) {
  const config = getSmtpConfig();
  if (!config) {
    const error = new Error('SMTP settings are incomplete or invalid.');
    error.statusCode = 503;
    error.code = 'SMTP_NOT_CONFIGURED';
    throw error;
  }

  const tlsOptions = { rejectUnauthorized: true };
  const caFile = process.env.SMTP_CA_CERT?.trim();
  if (caFile) tlsOptions.ca = [...tls.rootCertificates, fs.readFileSync(caFile)];

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    auth: { user: config.user, pass: config.pass },
    tls: tlsOptions,
  });

  try {
    await transporter.sendMail({
      from: config.from,
      to,
      subject,
      text,
      html,
    });
  } finally {
    transporter.close();
  }
}

module.exports = { sendSmtpMail };
