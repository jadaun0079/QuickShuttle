const mongoose = require('mongoose');

const contactInquirySchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, 'Name is required'],
            trim: true,
            maxlength: [120, 'Name cannot exceed 120 characters'],
        },
        email: {
            type: String,
            required: [true, 'Email is required'],
            trim: true,
            lowercase: true,
            maxlength: [180, 'Email cannot exceed 180 characters'],
        },
        phone: {
            type: String,
            required: [true, 'Phone number is required'],
            trim: true,
            maxlength: [20, 'Phone number cannot exceed 20 characters'],
        },
        subject: {
            type: String,
            required: [true, 'Subject is required'],
            trim: true,
            maxlength: [200, 'Subject cannot exceed 200 characters'],
        },
        message: {
            type: String,
            required: [true, 'Message is required'],
            trim: true,
            maxlength: [3000, 'Message cannot exceed 3000 characters'],
        },
        // Origin of the submission: `website` (marketing Contact page) or
        // `app` (passenger mobile app Help & Support form).
        source: {
            type: String,
            enum: ['website', 'app'],
            default: 'website',
            index: true,
        },
    },
    { timestamps: true }
);

contactInquirySchema.index({ createdAt: -1 });
contactInquirySchema.index({ source: 1, createdAt: -1 });
contactInquirySchema.index({ email: 1, phone: 1 });

module.exports = mongoose.model('ContactInquiry', contactInquirySchema);
