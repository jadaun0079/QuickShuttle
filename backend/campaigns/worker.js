const models = require('./models');
const { Campaign } = models;
const { CAMPAIGN } = require('./constants');
const { prepare } = require('./preparation');
const { dispatch } = require('./dispatch');
let interval, busy = false, stopping = false, onIdle = [], idleUntil = 0;
async function tick() {
  if (busy || stopping || Date.now() < idleUntil) return;
  busy = true;
  try {
    let progress = await prepare();
    const campaigns = await Campaign.find({ status: CAMPAIGN.SENDING }).select('_id').sort({ updatedAt: 1 }).limit(10).lean();
    for (const campaign of campaigns) { if (stopping) break; progress = await dispatch(campaign._id) || progress; }
    if (!progress) idleUntil = Date.now() + (campaigns.length ? 1500 : 5000);
  } catch (error) {
    console.error('[CAMPAIGNS] Background processing will retry:', error.code || error.name);
  } finally { busy = false; onIdle.splice(0).forEach((resolve) => resolve()); }
}
const start = async () => {
  if (interval) return;
  stopping = false; idleUntil = 0;
  await Promise.all(Object.values(models).map((model) => model.createIndexes()));
  interval = setInterval(() => void tick(), 500); interval.unref();
};
const stop = async () => { stopping = true; clearInterval(interval); interval = null; if (busy) await new Promise((resolve) => onIdle.push(resolve)); };
const wake = () => { idleUntil = 0; };
module.exports = { start, stop, tick, wake };
