const crypto = require('node:crypto');
const { Sender, Campaign, Recipient, Suppression } = require('./models');
const { RECIPIENT } = require('./constants');
const { decrypt } = require('./credentials');
function verify(raw, headers, secret, now = Date.now()) {
  const timestamp = String(headers['svix-timestamp'] || ''), id = String(headers['svix-id'] || '');
  if (!id || !/^\d+$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const expected = crypto.createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64')).update(`${id}.${timestamp}.${raw.toString('utf8')}`).digest();
  return String(headers['svix-signature'] || '').split(' ').some((entry) => {
    const [version, signature] = entry.split(','), actual = Buffer.from(signature || '', 'base64');
    return version === 'v1' && actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  });
}
async function apply(event, recipient) {
  const providerId = event.data?.email_id;
  if (!providerId) return true;
  const row = recipient || await Recipient.findOne({ providerId }).lean();
  if (!row) return false;
  const date = new Date(event.created_at || Date.now()), at = Number.isFinite(date.getTime()) ? date : new Date();
  let patch = {}, earliest = {};
  if (event.type === 'email.sent') {
    earliest.sentAt = at;
    if ([RECIPIENT.QUEUED, RECIPIENT.SENDING, RECIPIENT.UNKNOWN].includes(row.status)) patch.status = RECIPIENT.SENT;
  } else if (event.type === 'email.delivered') {
    earliest.deliveredAt = at;
    if (![RECIPIENT.BOUNCED, RECIPIENT.COMPLAINED].includes(row.status)) patch.status = RECIPIENT.DELIVERED;
  } else if (event.type === 'email.opened') earliest.openedAt = at;
  else if (event.type === 'email.clicked') earliest.clickedAt = at;
  else if (['email.bounced', 'email.complained', 'email.failed'].includes(event.type)) {
    patch = { status: event.type === 'email.complained' ? RECIPIENT.COMPLAINED : RECIPIENT.BOUNCED, bouncedAt: at, lastError: 'Delivery failed or recipient reported this email.' };
    await Suppression.updateOne({ email: row.email }, { $setOnInsert: { email: row.email, reason: event.type, sourceId: row.campaignId } }, { upsert: true });
  }
  if (Object.keys(earliest).length) await Recipient.updateOne({ _id: row._id }, { $min: earliest });
  if (Object.keys(patch).length) {
    const filter = { _id: row._id };
    if (patch.status === RECIPIENT.DELIVERED) filter.status = { $nin: [RECIPIENT.BOUNCED, RECIPIENT.COMPLAINED] };
    if (patch.status === RECIPIENT.SENT) filter.status = { $in: [RECIPIENT.QUEUED, RECIPIENT.SENDING, RECIPIENT.UNKNOWN] };
    if (patch.status === RECIPIENT.BOUNCED) filter.status = { $ne: RECIPIENT.COMPLAINED };
    await Recipient.updateOne(filter, { $set: patch });
  }
  return true;
}
async function receive(req, res) {
  try {
    if (!/^[a-f\d]{24}$/i.test(req.params.senderId) || !Buffer.isBuffer(req.body)) return res.sendStatus(400);
    const sender = await Sender.findById(req.params.senderId).select('+webhookSecret').lean();
    if (!sender?.webhookSecret || !verify(req.body, req.headers, decrypt(sender.webhookSecret))) return res.sendStatus(401);
    let event;
    try { event = JSON.parse(req.body.toString('utf8')); } catch { return res.sendStatus(400); }
    const providerId = event?.data?.email_id;
    if (typeof providerId !== 'string') return res.sendStatus(200);
    let row = await Recipient.findOne({ providerId }).lean();
    const tags = Array.isArray(event.data.tags) ? Object.fromEntries(event.data.tags.map((tag) => [tag.name, tag.value])) : event.data.tags || {};
    if (!row && /^[a-f\d]{24}$/i.test(tags.qs_recipient || '')) row = await Recipient.findById(tags.qs_recipient).lean();
    if (!row) return res.sendStatus(tags.qs_recipient ? 503 : 200);
    if (!await Campaign.exists({ _id: row.campaignId, senderId: sender._id })) return res.sendStatus(200);
    if (row.providerId && row.providerId !== providerId) return res.sendStatus(400);
    if (!row.providerId) {
      const sent = new Date(event.data.created_at || Date.now());
      await Recipient.updateOne({ _id: row._id, $or: [{ providerId: null }, { providerId }] },
        { $set: { providerId, sentAt: row.sentAt || (Number.isFinite(sent.getTime()) ? sent : new Date()) } });
    }
    await apply(event, row);
    await Recipient.updateOne({ _id: row._id, status: RECIPIENT.SENDING, providerId }, { $set: { status: RECIPIENT.SENT, leaseToken: null, leaseUntil: null } });
    res.sendStatus(200);
  } catch { res.sendStatus(503); }
}
module.exports = { verify, apply, receive };
