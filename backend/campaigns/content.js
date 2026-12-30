const xss = require('xss');
const personalize = (value, recipient, escape = true) => String(value || '').replace(/\{\{\s*(name|firstName|email)\s*\}\}/g, (_match, key) => {
  const text = key === 'firstName' ? String(recipient.name || 'Passenger').split(' ')[0] : String(recipient[key] || 'Passenger');
  return escape ? xss.escapeHtml(text) : text;
});
const links = (html) => [...String(html).matchAll(/<a\b[^>]*?href=["'](https?:\/\/[^"']+)["']/gi)].map((match) => match[1].replace(/&amp;/g, '&'));
function message(campaign, recipient, sender) {
  const base = `${sender.publicUrl}/api/campaigns`, unsubscribe = `${base}/unsubscribe/${recipient.token}`;
  const html = personalize(campaign.html, recipient).replace(/(<a\b[^>]*?href=)(["'])(https?:\/\/[^"']+)\2/gi,
    (() => { let index = 0; return (_match, prefix, quote) => `${prefix}${quote}${base}/click/${recipient.token}/${index++}${quote}`; })());
  const prefix = campaign.previewText ? `<div style="display:none;max-height:0;overflow:hidden">${personalize(campaign.previewText, recipient)}</div>` : '';
  const footer = `<hr><p style="font:12px Arial,sans-serif;color:#64748b">Sent by ${xss.escapeHtml(sender.name)} · QuickShuttle<br><a href="${unsubscribe}">Unsubscribe from these emails</a></p>`;
  return { to: recipient.email, subject: personalize(campaign.subject, recipient, false).replace(/[\r\n]/g, ' '),
    ...(campaign._id && recipient._id && { tags: [{ name: 'qs_campaign', value: String(campaign._id) }, { name: 'qs_recipient', value: String(recipient._id) }] }),
    html: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div style="max-width:640px;margin:auto;font:16px/1.6 Arial,sans-serif">${prefix}${html}${footer}<img src="${base}/open/${recipient.token}.gif" width="1" height="1" alt=""></div></body></html>`,
    text: `${personalize(campaign.html, recipient).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()}\n\nUnsubscribe: ${unsubscribe}`,
    headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}
module.exports = { message, personalize, links };
