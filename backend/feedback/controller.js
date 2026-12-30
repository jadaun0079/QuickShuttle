const mongoose = require('mongoose');
const Feedback = require('./model');
const { STATUSES, SENDERS, MAX_MESSAGES } = require('./constants');
const { submission, attachment, text, key } = require('./validation');
const { deliverReplies } = require('./notifications');
const readState = require('./readState');
const { publishUpdate } = require('./events');
const fail = (message, status = 400) => { const error = new Error(message); error.status = status; throw error; };
const validId = (id) => { if (!mongoose.isValidObjectId(id)) fail('Feedback not found.', 404); return id; };
const ownedFilter = (req) => ({ _id: validId(req.params.id), ...(req.userType === 'admin' ? {} : { passengerId: req.user._id }) });
const detailDto = (record, admin = false) => {
  const plain = record.toObject ? record.toObject() : record;
  const messages = (plain.messages || []).map((item) => ({
    _id: item._id, sender: item.sender, body: item.body, createdAt: item.createdAt, passengerReadAt: item.passengerReadAt,
    ...(admin ? { notificationPending: item.notificationPending } : {})
  }));
  const messageCount = messages.length;
  const lastMessage = messageCount > 0 ? messages[messageCount - 1] : null;
  const passengerReplied = Boolean(lastMessage && lastMessage.sender === SENDERS.PASSENGER && plain.status !== STATUSES.RESOLVED);
  const lastRepliedAt = lastMessage ? lastMessage.createdAt : plain.createdAt;
  return {
    _id: plain._id, category: plain.category, subject: plain.subject, message: plain.message, rating: plain.rating,
    status: plain.status, allowContact: plain.allowContact, hasAttachment: plain.hasAttachment,
    createdAt: plain.createdAt, updatedAt: plain.updatedAt,
    messageCount,
    lastMessage,
    passengerReplied,
    hasPassengerReply: Boolean(lastMessage && lastMessage.sender === SENDERS.PASSENGER),
    lastRepliedAt,
    ...(admin ? { passenger: plain.passenger, passengerId: plain.passengerId } : {}),
    messages,
  };
};
const handle = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (error) {
    const status = error.status || (error.name === 'ValidationError' ? 400 : 500);
    res.status(status).json({ success: false, message: status < 500 ? error.message : 'Feedback could not be processed. Please try again.' });
  }
};
const create = handle(async (req, res) => {
  const input = submission(req.body || {});
  await Feedback.init();
  const identity = { passengerId: req.user._id, submissionKey: input.submissionKey };
  let record = await Feedback.findOne(identity);
  if (!record) {
    const passenger = req.user;
    try {
      record = await Feedback.create({ ...input, ...attachment(req.file), passengerId: passenger._id,
        passenger: { name: passenger.name || '', phone: passenger.phone || '', email: passenger.email || '', city: passenger.city || '' } });
    } catch (error) {
      if (error.code !== 11000) throw error;
      record = await Feedback.findOne(identity);
    }
  }
  publishUpdate(record);
  res.status(201).json({ success: true, data: detailDto(record) });
});
const list = handle(async (req, res) => {
  const admin = req.userType === 'admin';
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const page = Math.min(1000, Math.max(1, parseInt(req.query.page, 10) || 1));
  const base = admin ? {} : { passengerId: req.user._id };
  const filter = { ...base };
  if (req.query.status) {
    if (req.query.status === 'PASSENGER_REPLIED') {
      filter.status = { $ne: STATUSES.RESOLVED };
      filter.$expr = { $eq: [{ $arrayElemAt: ['$messages.sender', -1] }, SENDERS.PASSENGER] };
    } else {
      if (!Object.values(STATUSES).includes(req.query.status)) fail('Choose a valid feedback status.');
      filter.status = req.query.status;
    }
  }
  if (req.query.category) {
    const { CATEGORIES } = require('./constants');
    if (!CATEGORIES.includes(req.query.category)) fail('Choose a valid category.');
    filter.category = req.query.category;
  }
  if (admin && req.query.q) {
    const q = String(req.query.q).trim().slice(0, 120).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = ['subject', 'message', 'passenger.name', 'passenger.phone', 'passenger.email'].map((field) => ({ [field]: { $regex: q, $options: 'i' } }));
  }
  const [records, total, counts, passengerReplies] = await Promise.all([
    Feedback.find(filter).sort({ updatedAt: -1, createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Feedback.countDocuments(filter),
    Feedback.aggregate([{ $match: base }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Feedback.countDocuments({ ...base, status: { $ne: STATUSES.RESOLVED }, $expr: { $eq: [{ $arrayElemAt: ['$messages.sender', -1] }, SENDERS.PASSENGER] } }),
  ]);
  const countsObj = {
    ...Object.fromEntries(counts.map((entry) => [entry._id, entry.count])),
    PASSENGER_REPLIED: passengerReplies,
  };
  res.json({ success: true, data: { items: records.map((record) => detailDto(record, admin)),
    pagination: { page, limit, total, hasMore: page * limit < total },
    counts: countsObj } });
});
const detail = handle(async (req, res) => {
  const record = await Feedback.findOne(ownedFilter(req));
  if (!record) fail('Feedback not found.', 404);
  res.json({ success: true, data: detailDto(record, req.userType === 'admin') });
});
const image = handle(async (req, res) => {
  if (!['admin', 'passenger'].includes(req.userType)) fail('Access denied.', 403);
  const record = await Feedback.findOne(ownedFilter(req)).select('+attachmentData +attachmentMime');
  if (!record?.attachmentData) fail('Screenshot not found.', 404);
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { dataUrl: `data:${record.attachmentMime};base64,${record.attachmentData.toString('base64')}` } });
});
const reply = handle(async (req, res) => {
  const body = text(req.body?.message, 'Reply', 2, 3000), clientId = key(req.body?.clientId);
  const admin = req.userType === 'admin';
  const status = admin ? req.body.status || STATUSES.IN_PROGRESS : STATUSES.NEW;
  if (!Object.values(STATUSES).includes(status)) fail('Choose a valid feedback status.');
  const filter = ownedFilter(req);
  const sender = admin ? SENDERS.ADMIN : SENDERS.PASSENGER;
  const newStatus = admin ? status : STATUSES.IN_PROGRESS;
  const record = await Feedback.findOneAndUpdate({ ...filter,
    messages: { $not: { $elemMatch: { clientId, sender, authorId: req.user._id } } },
    [`messages.${MAX_MESSAGES - 1}`]: { $exists: false }, ...(admin ? {} : { status: { $ne: STATUSES.RESOLVED } }) }, {
    $push: { messages: { sender, authorId: req.user._id, body, clientId, notificationPending: admin } },
    $set: { status: newStatus },
  }, { returnDocument: 'after', runValidators: true });
  const saved = record || await Feedback.findOne(filter);
  if (!saved) fail('Feedback not found.', 404);
  if (!record && !saved.messages.some((item) => item.clientId === clientId && item.sender === sender && String(item.authorId) === String(req.user._id))) {
    if (!admin && saved.status === STATUSES.RESOLVED) fail('This chat has ended. Please send a new feedback form if you need help.', 409);
    fail('This conversation is full. Please submit a new feedback form.', 409);
  }
  if (record) publishUpdate(saved);
  if (admin) void deliverReplies(saved);
  res.json({ success: true, data: detailDto(saved, admin) });
});
const updateStatus = handle(async (req, res) => {
  if (!Object.values(STATUSES).includes(req.body?.status)) fail('Choose a valid feedback status.');
  const record = await Feedback.findByIdAndUpdate(validId(req.params.id), { $set: { status: req.body.status } }, { returnDocument: 'after', runValidators: true });
  if (!record) fail('Feedback not found.', 404);
  publishUpdate(record);
  res.json({ success: true, data: detailDto(record, true) });
});
const unreadCount = handle(async (req, res) => {
  res.json({ success: true, data: { unreadCount: await readState.unreadCount(req.user._id) } });
});
const markRead = handle(async (req, res) => {
  const ids = req.body?.messageIds;
  if (!Array.isArray(ids) || ids.length > MAX_MESSAGES || ids.some((id) => typeof id !== 'string' || !mongoose.isValidObjectId(id))) fail('Choose valid messages to mark as read.');
  const record = await Feedback.findOne(ownedFilter(req));
  if (!record) fail('Feedback not found.', 404);
  await readState.markRead(record, ids);
  res.json({ success: true });
});
module.exports = { create, list, detail, image, reply, updateStatus, detailDto, unreadCount, markRead };
