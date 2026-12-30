const crypto = require('node:crypto');
const { fail } = require('./validation');
const key = () => {
  const configured = String(process.env.CAMPAIGN_ENCRYPTION_KEY || '');
  if (!/^[a-f\d]{64}$/i.test(configured)) fail('Configure CAMPAIGN_ENCRYPTION_KEY on the server before connecting a sender.', 503);
  return Buffer.from(configured, 'hex');
};
const encrypt = (value) => {
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  return [iv.toString('base64'), cipher.update(String(value), 'utf8', 'base64') + cipher.final('base64'), cipher.getAuthTag().toString('base64')].join('.');
};
const decrypt = (value) => {
  try {
    const [iv, body, tag] = String(value || '').split('.');
    if (!iv || !body || !tag) fail('Sender credentials need to be reconnected.', 503);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return decipher.update(body, 'base64', 'utf8') + decipher.final('utf8');
  } catch (error) {
    error.campaignCredentialFailure = true;
    throw error;
  }
};
const configured = () => /^[a-f\d]{64}$/i.test(String(process.env.CAMPAIGN_ENCRYPTION_KEY || ''));
module.exports = { encrypt, decrypt, configured };
