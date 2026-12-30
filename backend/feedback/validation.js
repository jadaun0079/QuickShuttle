const xss = require('xss');
const { CATEGORIES, MAX_ATTACHMENT_BYTES } = require('./constants');
const invalid = (message) => { const error = new Error(message); error.status = 400; throw error; };
const text = (value, label, min, max) => {
  if (typeof value !== 'string') invalid(`${label} is required.`);
  const clean = xss(value.trim());
  if (clean.length < min || clean.length > max) invalid(`${label} must be ${min}–${max} characters.`);
  return clean;
};
const key = (value) => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(value)) invalid('A valid request identifier is required.');
  return value;
};
const attachment = (file) => {
  if (!file) return {};
  const b = file.buffer;
  if (!b?.length || b.length > MAX_ATTACHMENT_BYTES) invalid('Screenshot must be at most 4 MB.');
  const mime = b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'image/png'
    : b[0] === 255 && b[1] === 216 && b[2] === 255 ? 'image/jpeg'
      : b.subarray(0,4).toString() === 'RIFF' && b.subarray(8,12).toString() === 'WEBP' ? 'image/webp' : null;
  if (!mime) invalid('Choose a JPG, PNG or WebP screenshot.');
  return { hasAttachment: true, attachmentMime: mime, attachmentData: b };
};
function submission(body) {
  if (!CATEGORIES.includes(body.category)) invalid('Choose a feedback category.');
  const rating = body.rating == null || body.rating === '' ? undefined : Number(body.rating);
  if (rating !== undefined && (!Number.isInteger(rating) || rating < 1 || rating > 5)) invalid('Rating must be between 1 and 5.');
  return { category: body.category, subject: text(body.subject, 'Subject', 3, 120), message: text(body.message, 'Message', 10, 3000),
    submissionKey: key(body.submissionKey), rating, allowContact: body.allowContact === true || body.allowContact === 'true' };
}
module.exports = { text, key, attachment, submission };
