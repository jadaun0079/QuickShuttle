const express = require('express');
const router = express.Router();
const { asyncHandler } = require('../middlewares/asyncHandler');
const { verifyAdmin } = require('../middlewares/authMiddleware');
const {
    submitContactInquiry,
    getContactInquiries,
    deleteContactInquiry,
} = require('../controllers/contactController');

router.post('/', asyncHandler(submitContactInquiry));
router.get('/', verifyAdmin, asyncHandler(getContactInquiries));
router.delete('/:id', verifyAdmin, asyncHandler(deleteContactInquiry));

module.exports = router;
