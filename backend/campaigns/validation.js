const mongoose = require('mongoose');
const xss = require('xss');
const { SEGMENTS, EMAIL } = require('./constants');
const fail = (message, status = 400) => { const error = new Error(message); error.status = status; throw error; };
const text = (value, max, label, required = false) => {
  const result = String(value ?? '').trim();
  if (result.length > max || (required && !result)) fail(`${label} ${required && !result ? 'is required' : `must be at most ${max} characters`}.`);
  return result;
};
const objectId = (value) => { if (!/^[a-f\d]{24}$/i.test(String(value))) fail('Invalid record ID.'); return new mongoose.Types.ObjectId(String(value)); };
const email = (value) => { const result = text(value, 254, 'Email', true).toLowerCase(); if (!EMAIL.test(result)) fail('Enter a valid email address.'); return result; };
const dateKey = (value) => {
  if (!value) return '';
  const result = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || !Number.isFinite(Date.parse(result)) || new Date(result).toISOString().slice(0, 10) !== result) fail('Enter a valid date.');
  return result;
};
const ids = (values = []) => {
  if (!Array.isArray(values) || values.length > 20000) fail('Select at most 20,000 individual passengers; use a filter for larger audiences.');
  return [...new Set(values.map((value) => String(objectId(value))))];
};
const audience = (value = {}) => {
  if (!SEGMENTS.some((segment) => segment.key === value.segment)) fail('Select a recipient filter.');
  const result = { segment: value.segment, city: text(value.city, 100, 'City'), joinedFrom: dateKey(value.joinedFrom), joinedTo: dateKey(value.joinedTo), travelDate: dateKey(value.travelDate) };
  if (result.joinedFrom && result.joinedTo && result.joinedFrom > result.joinedTo) fail('Joined date range is invalid.');
  if (result.segment === 'TRIP') result.tripId = String(objectId(value.tripId));
  return result;
};
const html = (value) => {
  const input = text(value, 200000, 'Email content', true);
  const safe = xss(input, {
    whiteList: { ...xss.whiteList, img: ['src', 'alt', 'width', 'height', 'style'], a: ['href', 'title', 'target', 'style'],
      p: ['style'], div: ['style'], span: ['style'], h1: ['style'], h2: ['style'], h3: ['style'], td: ['style', 'colspan'], th: ['style'], table: ['style', 'width', 'cellpadding', 'cellspacing'], ol: ['style'], ul: ['style'], li: ['style'], blockquote: ['style'] },
    stripIgnoreTag: true, stripIgnoreTagBody: ['script', 'style', 'iframe', 'object', 'svg', 'form'],
  });
  if (!safe.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, '').trim()) fail('Add a message to your email.');
  return safe;
};
const content = (body) => ({ name: text(body.name, 140, 'Campaign name', true), subject: text(body.subject, 200, 'Subject', true).replace(/[\r\n]/g, ' '),
  previewText: text(body.previewText, 180, 'Preview text'), html: html(body.html), senderId: objectId(body.senderId),
  audience: audience(body.audience), selectionMode: body.selectionMode === 'MANUAL' ? 'MANUAL' : 'ALL', selectedIds: ids(body.selectedIds), excludedIds: ids(body.excludedIds) });
const pagination = (query) => ({ page: Math.max(1, Math.min(10000, parseInt(query.page, 10) || 1)), limit: Math.max(1, Math.min(100, parseInt(query.limit, 10) || 25)) });
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
module.exports = { fail, text, objectId, email, dateKey, ids, audience, html, content, pagination, escapeRegex };
