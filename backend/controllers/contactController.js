const ContactInquiry = require('../models/ContactInquiry');
const { sendContactInquiryNotification } = require('../utils/emailService');
const { getIO } = require('../utils/socketService');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[+]?\d[\d\s-]{7,18}$/;

const normalizeText = (value) => String(value || '').trim();

const CONTACT_SOURCES = ['website', 'app'];
const normalizeSource = (value) => {
    const source = normalizeText(value).toLowerCase();
    return CONTACT_SOURCES.includes(source) ? source : 'website';
};

// POST /api/contact
const submitContactInquiry = async (req, res) => {
    try {
        const payload = {
            name: normalizeText(req.body?.name),
            email: normalizeText(req.body?.email).toLowerCase(),
            phone: normalizeText(req.body?.phone),
            subject: normalizeText(req.body?.subject),
            message: normalizeText(req.body?.message),
            source: normalizeSource(req.body?.source),
        };

        if (!payload.name || !payload.email || !payload.phone || !payload.subject || !payload.message) {
            return res.status(400).json({
                success: false,
                message: 'Name, email, phone, subject, and message are required.',
            });
        }

        if (!EMAIL_REGEX.test(payload.email)) {
            return res.status(400).json({
                success: false,
                message: 'Please provide a valid email address.',
            });
        }

        if (!PHONE_REGEX.test(payload.phone)) {
            return res.status(400).json({
                success: false,
                message: 'Please provide a valid phone number.',
            });
        }

        const inquiry = await ContactInquiry.create(payload);

        try {
            getIO().to('admin_room').emit('admin:notification', {
                type: 'CONTACT_INQUIRY',
                data: inquiry.toObject(),
            });
        } catch (_) {
            // The enquiry is persisted even when the live socket is unavailable.
        }

        try {
            await sendContactInquiryNotification(inquiry);
        } catch (emailError) {
            console.error('[contact] Failed to send support email notification:', emailError.message);
        }

        res.status(201).json({
            success: true,
            message: 'Your message has been received. Our team will contact you soon.',
            data: {
                _id: inquiry._id,
                name: inquiry.name,
                email: inquiry.email,
                phone: inquiry.phone,
                subject: inquiry.subject,
                message: inquiry.message,
                source: inquiry.source,
                createdAt: inquiry.createdAt,
            },
        });
    } catch (error) {
        if (error.name === 'ValidationError' || error.name === 'CastError') {
            return res.status(400).json({
                success: false,
                message: error.message,
            });
        }

        res.status(500).json({
            success: false,
            message: 'Failed to submit contact form.',
            error: error.message,
        });
    }
};

// GET /api/contact?page=1&limit=10&search=abc (Admin only)
const getContactInquiries = async (req, res) => {
    try {
        const pageRaw = Number.parseInt(req.query.page, 10);
        const limitRaw = Number.parseInt(req.query.limit, 10);

        const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
        const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 50) : 10;

        const search = normalizeText(req.query.search);
        const query = {};

        // Optional source filter. `app` -> only mobile-app reports.
        // `website` -> website enquiries plus legacy records without a source.
        const sourceFilter = normalizeText(req.query.source).toLowerCase();
        if (sourceFilter === 'app') {
            query.source = 'app';
        } else if (sourceFilter === 'website') {
            query.source = { $ne: 'app' };
        }

        if (search) {
            const regex = new RegExp(search, 'i');
            query.$or = [
                { name: regex },
                { email: regex },
                { phone: regex },
                { subject: regex },
                { message: regex },
            ];
        }

        const total = await ContactInquiry.countDocuments(query);
        const totalPages = Math.max(1, Math.ceil(total / limit));
        const safePage = Math.min(page, totalPages);
        const skip = (safePage - 1) * limit;

        const inquiries = await ContactInquiry.find(query)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean();

        res.status(200).json({
            success: true,
            count: inquiries.length,
            data: inquiries,
            pagination: {
                page: safePage,
                limit,
                total,
                totalPages,
            },
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to fetch contact inquiries.',
            error: error.message,
        });
    }
};

// DELETE /api/contact/:id (Admin only)
const deleteContactInquiry = async (req, res) => {
    try {
        const inquiry = await ContactInquiry.findByIdAndDelete(req.params.id);

        if (!inquiry) {
            return res.status(404).json({
                success: false,
                message: 'Contact inquiry not found.',
            });
        }

        res.status(200).json({
            success: true,
            message: 'Contact inquiry deleted successfully.',
        });
    } catch (error) {
        if (error.name === 'CastError') {
            return res.status(400).json({
                success: false,
                message: 'Invalid inquiry id.',
            });
        }

        res.status(500).json({
            success: false,
            message: 'Failed to delete contact inquiry.',
            error: error.message,
        });
    }
};

module.exports = {
    submitContactInquiry,
    getContactInquiries,
    deleteContactInquiry,
};
