const express = require('express');
const xss = require('xss');
const { Campaign, Recipient, Suppression } = require('./models');
const { links, personalize } = require('./content');
const webhook = require('./webhook');
const router = express.Router();
const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const validToken = (token) => /^[a-f\d]{64}$/i.test(String(token || ''));
router.post('/webhooks/resend/:senderId', express.raw({ type: 'application/json', limit: '256kb' }), webhook.receive);
router.use((_req, res, next) => { res.set({ 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Referrer-Policy': 'no-referrer' }); next(); });
router.get('/open/:token.gif', async (req, res) => {
  try {
    if (validToken(req.params.token)) {
      await Recipient.updateOne({ token: req.params.token, openedAt: null, sentAt: { $ne: null } }, { $set: { openedAt: new Date() } });
    }
  } catch { /* Tracking must never prevent an email from loading. */ }
  res.type('gif').send(pixel);
});
router.get('/click/:token/:index', async (req, res) => {
  try {
    if (!validToken(req.params.token) || !/^\d{1,4}$/.test(req.params.index)) return res.sendStatus(404);
    const row = await Recipient.findOne({ token: req.params.token, sentAt: { $ne: null } }).lean();
    const campaign = row && await Campaign.findById(row.campaignId).select('html').lean();
    const target = campaign && links(personalize(campaign.html, row))[Number(req.params.index)];
    if (!target || !/^https?:\/\//i.test(target)) return res.sendStatus(404);
    await Recipient.updateOne({ _id: row._id, clickedAt: null }, { $set: { clickedAt: new Date() } });
    res.redirect(302, target);
  } catch { res.sendStatus(503); }
});
const page = (token, done = false) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QuickShuttle email preferences</title><body style="margin:0;background:#f8fafc;color:#003152;font:16px/1.6 Arial,sans-serif;padding:48px 20px"><main style="box-sizing:border-box;max-width:540px;margin:0 auto;background:white;border:1px solid #e2e8f0;border-radius:24px;padding:32px;box-shadow:0 12px 36px #00315212"><h1 style="font-size:20px;margin:0 0 28px">QuickShuttle</h1><h2>${done ? 'You are unsubscribed' : 'Email preferences'}</h2><p>${done ? 'You will no longer receive campaign emails at this address. Your bookings and tickets are unchanged.' : 'Stop receiving QuickShuttle campaign emails at this address.'}</p>${done ? '' : `<form method="post" action="/api/campaigns/unsubscribe/${xss.escapeHtml(token)}"><button type="submit" style="min-height:48px;margin-top:16px;border:0;border-radius:24px;background:#003152;color:white;padding:12px 28px;font:inherit;cursor:pointer">Unsubscribe</button></form>`}</main></body></html>`;
router.get('/unsubscribe/:token', (req, res) => {
  if (!validToken(req.params.token)) return res.sendStatus(404);
  res.type('html').send(page(req.params.token));
});
router.post('/unsubscribe/:token', express.urlencoded({ extended: false, limit: '2kb' }), async (req, res) => {
  try {
    if (!validToken(req.params.token)) return res.sendStatus(404);
    const row = await Recipient.findOne({ token: req.params.token }).lean();
    if (!row) return res.sendStatus(404);
    await Suppression.updateOne({ email: row.email }, { $setOnInsert: { email: row.email, reason: 'UNSUBSCRIBED', sourceId: row.campaignId } }, { upsert: true });
    await Recipient.updateOne({ _id: row._id, unsubscribedAt: null }, { $set: { unsubscribedAt: new Date() } });
    res.type('html').send(page(req.params.token, true));
  } catch { res.status(503).send('Could not update preferences. Please try again.'); }
});
module.exports = router;
