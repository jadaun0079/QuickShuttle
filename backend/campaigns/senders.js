const crypto = require('node:crypto');
const { Sender } = require('./models');
const { encrypt, configured } = require('./credentials');
const transport = require('./transport');
const { PROVIDERS } = require('./constants');
const v = require('./validation');
const publicSender = (sender) => ({ _id: sender._id, name: sender.name, email: sender.email, replyTo: sender.replyTo, provider: sender.provider,
  host: sender.host, port: sender.port, username: sender.username, publicUrl: sender.publicUrl, verifiedAt: sender.verifiedAt,
  active: sender.active, perMinute: sender.perMinute, perDay: sender.perDay, quotaUsed: sender.quotaUsed, quotaDay: sender.quotaDay,
  hasSecret: Boolean(sender.secret), hasWebhookSecret: Boolean(sender.webhookSecret) });
const number = (value, min, max, label) => { const result = Number(value); if (!Number.isInteger(result) || result < min || result > max) v.fail(`${label} must be between ${min} and ${max}.`); return result; };
async function save(body, actor, id) {
  if (!PROVIDERS.includes(body.provider)) v.fail('Choose a supported email provider.');
  let publicUrl;
  try { publicUrl = new URL(body.publicUrl); } catch { v.fail('Enter the public API URL used by tracking and unsubscribe links.'); }
  if (publicUrl.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && publicUrl.protocol === 'http:')) v.fail('Public API URL must use HTTPS.');
  if (publicUrl.username || publicUrl.password || publicUrl.search || publicUrl.hash) v.fail('Public API URL must not contain credentials, a query or a fragment.');
  if (publicUrl.pathname !== '/') v.fail('Enter only the public API origin, without /api or another path.');
  const record = id ? await Sender.findById(v.objectId(id)).select('+secret +webhookSecret') : new Sender();
  if (!record) v.fail('Sender not found.', 404);
  const input = { name: v.text(body.name, 80, 'Sender name', true).replace(/[\r\n]/g, ''), email: v.email(body.email), replyTo: body.replyTo ? v.email(body.replyTo) : '',
    provider: body.provider, publicUrl: publicUrl.toString().replace(/\/+$/, ''), active: body.active !== false,
    perMinute: number(body.perMinute, 1, 120, 'Emails per minute'), perDay: number(body.perDay, 1, 1000000, 'Emails per day'),
    host: '', username: '', port: 587 };
  if (input.provider === 'smtp') {
    input.host = v.text(body.host, 253, 'SMTP host', true).toLowerCase();
    if (!/^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}$/i.test(input.host)) v.fail('Enter a public SMTP hostname.');
    input.username = v.text(body.username || input.email, 254, 'SMTP username', true);
    if (/[\r\n]/.test(input.username)) v.fail('Enter a valid SMTP username.');
    input.port = number(body.port, 465, 587, 'SMTP port');
    if (![465, 587].includes(input.port)) v.fail('Use SMTP port 465 (TLS) or 587 (STARTTLS).');
  }
  const changed = ['name', 'email', 'provider', 'host', 'username', 'port'].some((field) => record[field] !== input[field]);
  if (body.secret) input.secret = encrypt(v.text(body.secret, 4000, 'Sender password / API key', true));
  else if (!record.secret || record.provider !== input.provider) v.fail('Enter the sender password / API key.');
  if (body.webhookSecret) input.webhookSecret = encrypt(v.text(body.webhookSecret, 1000, 'Webhook signing secret', true));
  if (changed || input.secret) input.verifiedAt = null;
  Object.assign(record, input, { createdBy: record.createdBy || actor });
  await record.save();
  return publicSender(record);
}
async function verify(id) {
  const sender = await Sender.findById(v.objectId(id)).select('+secret +webhookSecret');
  if (!sender) v.fail('Sender not found.', 404);
  try { await transport.verify(sender); }
  catch (error) {
    if (error.campaignCredentialFailure) v.fail(configured()
      ? 'This backend cannot decrypt the saved sender credentials. Restore the original CAMPAIGN_ENCRYPTION_KEY on every PM2 instance, or edit this sender and re-enter its API key/password.'
      : 'Configure a valid CAMPAIGN_ENCRYPTION_KEY on the backend and restart its PM2 processes before verifying the sender.', 400);
    if ([401, 403].includes(error.status)) v.fail('Email provider rejected the credential or its permissions. Update the sender connection.', 400);
    if (error.status && error.status < 500) throw error;
    if (sender.provider === 'resend') {
      if (error.status >= 500) v.fail(`Resend returned HTTP ${error.status}. Try verifying again shortly.`, 400);
      const code = error.cause?.code || error.code || '';
      if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) v.fail('The backend cannot resolve api.resend.com. Check DNS on the server running PM2.', 400);
      if (['CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'ERR_TLS_CERT_ALTNAME_INVALID'].includes(code))
        v.fail('The backend cannot verify the Resend HTTPS certificate. Check the server clock and trusted CA certificates.', 400);
      if (['TimeoutError', 'AbortError'].includes(error.name) || ['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'].includes(code))
        v.fail('The backend HTTPS connection to Resend timed out. Check outbound port 443 on the server running PM2, then retry.', 400);
      v.fail('The backend could not connect to Resend over HTTPS. Check its Node.js runtime (22 or newer) and outbound HTTPS connectivity on the server running PM2.', 400);
    }
    v.fail('Could not connect. Check the email credentials, SMTP access and server outbound connectivity.', 400);
  }
  sender.verifiedAt = new Date(); await sender.save(); return publicSender(sender);
}
async function testEmail(id, email) {
  const sender = await Sender.findById(v.objectId(id)).select('+secret');
  if (!sender?.verifiedAt || !sender.active) v.fail('Connect and verify an active sender first.');
  try {
    return await transport.send(sender, { to: v.email(email), subject: 'QuickShuttle campaign connection test',
      text: 'Your QuickShuttle campaign sender is connected. This is a test email.',
      html: '<h2>QuickShuttle</h2><p>Your campaign sender is connected. This is a test email.</p>' }, `qs-test-${crypto.randomUUID()}`);
  } catch { v.fail('Test email could not be sent. Check sender credentials and provider activity, then try again.', 400); }
}
module.exports = { save, verify, testEmail, publicSender, configured };
