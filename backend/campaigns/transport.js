const nodemailer = require('nodemailer');
const dns = require('node:dns/promises');
const net = require('node:net');
const { decrypt } = require('./credentials');
const { fail } = require('./validation');
const { RECIPIENT } = require('./constants');
const blocked = new net.BlockList();
for (const [network, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) blocked.addSubnet(network, prefix, 'ipv6');
const safeAddress = (address) => {
  if (!net.isIP(address) || address.startsWith('::ffff:')) return false;
  const mapped = address.startsWith('::ffff:') ? address.slice(7) : address;
  return !blocked.check(mapped, net.isIP(mapped) === 6 ? 'ipv6' : 'ipv4');
};
async function smtp(sender) {
  const addresses = await dns.lookup(sender.host, { all: true });
  if (!addresses.length || addresses.some(({ address }) => !safeAddress(address))) fail('SMTP host must resolve to a public mail server.');
  return nodemailer.createTransport({ host: (addresses.find((entry) => entry.family === 4) || addresses[0]).address, port: sender.port, secure: sender.port === 465,
    requireTLS: sender.port !== 465, tls: { servername: sender.host, rejectUnauthorized: true },
    auth: { user: sender.username, pass: decrypt(sender.secret) }, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
    disableFileAccess: true, disableUrlAccess: true });
}
async function resend(sender, path, options = {}) {
  const response = await fetch(`https://api.resend.com${path}`, { ...options, signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${decrypt(sender.secret)}`, 'Content-Type': 'application/json', ...options.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(response.status === 429 ? 'Provider rate limit reached; retrying automatically.' : `Email provider rejected the request (${response.status}). Check the sender settings and verified domain.`);
    error.status = response.status; error.retryAfter = Math.max(10, Math.min(3600, Number(response.headers.get('retry-after')) || 60)); throw error;
  }
  return data;
}
async function verify(sender) {
  if (sender.provider === 'smtp') {
    const transporter = await smtp(sender);
    try { await transporter.verify(); } finally { transporter.close(); }
    return;
  }
  const domain = sender.email.split('@')[1];
  let after;
  for (let page = 0; page < 20; page++) {
    const result = await resend(sender, `/domains?limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`);
    if ((result.data || []).some((entry) => entry.name === domain && entry.status === 'verified')) return;
    if (!result.has_more || !result.data?.length) break;
    after = result.data.at(-1).id;
  }
  fail('Verify the sender domain in Resend first. Use an API key that can read domains and send email.');
}
async function send(sender, message, key) {
  const from = { name: sender.name, address: sender.email };
  if (sender.provider === 'resend') {
    const result = await resend(sender, '/emails', { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify({
      from: `"${sender.name.replace(/["\\]/g, '')}" <${sender.email}>`, to: [message.to], reply_to: sender.replyTo || sender.email,
      subject: message.subject, html: message.html, text: message.text, headers: message.headers, tags: message.tags,
    }) });
    if (!result.id) throw new Error('Email provider did not return a message ID.');
    return result.id;
  }
  const transporter = await smtp(sender);
  try {
    const result = await transporter.sendMail({ ...message, from, replyTo: sender.replyTo || sender.email, messageId: `<${key.replace(/[^a-z\d-]/gi, '-')}@${sender.email.split('@')[1]}>` });
    if (!result.accepted?.some((address) => String(address).toLowerCase() === message.to.toLowerCase())) {
      const error = new Error('Mail server rejected this recipient.'); error.responseCode = 550; throw error;
    }
    return result.messageId;
  } finally { transporter.close(); }
}
function failure(error, provider, attempts) {
  if (provider === 'smtp' && ['ETIMEDOUT', 'ESOCKET', 'ECONNRESET'].includes(error.code) && !['CONN', 'AUTH', 'EHLO', 'STARTTLS'].includes(error.command)) return { status: RECIPIENT.UNKNOWN, message: 'Delivery uncertain after a connection interruption. Review before resending.' };
  const retry = provider === 'resend' ? (!error.status || error.status === 429 || error.status >= 500) : (error.responseCode >= 400 && error.responseCode < 500) || ['ECONNECTION', 'EDNS'].includes(error.code);
  return { status: retry && attempts < 5 ? RECIPIENT.QUEUED : RECIPIENT.FAILED, message: error.status === 429 ? error.message : 'Sending failed. Check the recipient, sender connection or provider activity log.', delay: (error.retryAfter || Math.min(3600, 30 * 2 ** attempts)) * 1000 };
}
module.exports = { send, verify, failure, safeAddress };
