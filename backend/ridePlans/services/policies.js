const crypto = require('crypto');
const { Policy } = require('../models');
const { fail } = require('../errors');
const normalizeType = (type) => ({ RIDE_PACK_TERMS: 'ride-pack', FLEXI_TERMS: 'flexi', CANCELLATION: 'cancellation',
  PRIVACY: 'privacy', GENERAL_TERMS: 'general-terms', FAQ: 'faq' }[type] || type);
const sanitize = (body) => {
  if (typeof body !== 'string' || !body.trim() || body.length > 150000) fail('INVALID_POLICY', 'Provide policy text below 150,000 characters.', 400);
  return require('xss')(body, { whiteList: {}, stripIgnoreTag: true, stripIgnoreTagBody: ['script', 'style', 'iframe'] }).trim();
};
const publish = async (policy, actor, session) => {
  if (policy.status !== 'DRAFT') fail('IMMUTABLE_VERSION', 'Published policy text cannot be rewritten.');
  const body = sanitize(policy.body);
  if (!policy.legalConfigured || /\{\{[^}]+\}\}/.test(body)) fail('POLICY_NOT_READY', 'Verified legal contacts and complete policy text are required.');
  policy.type = normalizeType(policy.type);
  if (policy.type === 'cancellation' && (policy.rules?.feePaise !== 5900 || policy.rules?.cutoffMinutes !== 30)) fail('POLICY_RULE_MISMATCH', 'Cancellation policy rules must match the quote engine.');
  policy.body = body; policy.contentHash = crypto.createHash('sha256').update(body).digest('hex');
  policy.status = 'PUBLISHED'; policy.publishedBy = actor; policy.publishedAt = new Date();
  policy.effectiveAt = policy.effectiveAt || new Date(); await policy.save({ session }); return policy;
};
const publicPolicy = async (type, { version, locale = 'en' } = {}) => {
  type = normalizeType(type);
  const policy = await Policy.findOne({ type, locale, status: 'PUBLISHED', ...(version ? { $or: [{ version }, ...(require('mongoose').isValidObjectId(version) ? [{ _id: version }] : [])] } : { effectiveAt: { $lte: new Date() } }) })
    .sort({ effectiveAt: -1, publishedAt: -1 }).lean();
  if (!policy) fail('POLICY_NOT_AVAILABLE', 'This policy has not been published yet.', 404);
  return { _id: policy._id, type: policy.type, title: policy.title, version: policy.version, locale: policy.locale,
    body: policy.body, contentHash: policy.contentHash, effectiveAt: policy.effectiveAt, rules: policy.rules };
};
module.exports = { sanitize, publish, publicPolicy, normalizeType };
