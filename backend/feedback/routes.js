const express = require('express');
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
const { verifyPassenger, verifyAdmin, verifyAny } = require('../middlewares/authMiddleware');
const { MAX_ATTACHMENT_BYTES } = require('./constants');
const controller = require('./controller');
const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1, fields: 7, fieldSize: 16000 } });
const createLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, keyGenerator: (req) => String(req.user._id),
  standardHeaders: 'draft-7', legacyHeaders: false, message: { success: false, message: 'You have sent several feedback forms. Please try again later.' } });
const replyLimit = rateLimit({ windowMs: 60000, limit: 20, keyGenerator: (req) => String(req.user._id),
  standardHeaders: 'draft-7', legacyHeaders: false, message: { success: false, message: 'Please wait a moment before sending another message.' } });
router.get('/admin', verifyAdmin, controller.list);
router.get('/admin/:id', verifyAdmin, controller.detail);
router.post('/admin/:id/replies', verifyAdmin, replyLimit, controller.reply);
router.patch('/admin/:id/status', verifyAdmin, controller.updateStatus);
router.post('/', verifyPassenger, createLimit, (req, res, next) => upload.single('screenshot')(req, res, (error) => {
  if (error) return res.status(400).json({ success: false, message: error.code === 'LIMIT_FILE_SIZE' ? 'Screenshot must be at most 4 MB.' : 'Could not attach screenshot. Try a smaller image.' });
  next();
}), controller.create);
router.get('/', verifyPassenger, controller.list);
router.get('/unread-count', verifyPassenger, controller.unreadCount);
router.get('/:id/attachment', verifyAny, controller.image);
router.get('/:id', verifyPassenger, controller.detail);
router.post('/:id/messages', verifyPassenger, replyLimit, controller.reply);
router.post('/:id/read', verifyPassenger, controller.markRead);
module.exports = router;
