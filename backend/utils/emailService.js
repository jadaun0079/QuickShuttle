const nodemailer = require('nodemailer');
const SystemSetting = require('../models/SystemSetting');
const {
    PUBLIC_BUSINESS_SETTING_DEFAULTS,
    toPublicBusinessSettings,
} = require('../constants/publicBusinessSettings');

const SMTP_TIMEOUT_MS = 10000;
const EMAIL_TIMEOUT_MS = 10000;

const withTimeout = async (promiseFactory, timeoutMs, timeoutMessage) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        return await promiseFactory(controller.signal);
    } catch (error) {
        if (error.name === 'AbortError') {
            const timeoutError = new Error(timeoutMessage);
            timeoutError.code = 'ETIMEDOUT';
            timeoutError.command = 'HTTP';
            throw timeoutError;
        }
        throw error;
    } finally {
        clearTimeout(timer);
    }
};

const normalizeEmailProvider = () => {
    const provider = String(process.env.EMAIL_PROVIDER || 'auto').trim().toLowerCase();
    return ['auto', 'smtp', 'resend', 'brevo'].includes(provider) ? provider : 'auto';
};

const assertSmtpConfig = () => {
    const requiredKeys = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'];
    const missingKeys = requiredKeys.filter((key) => !String(process.env[key] || '').trim());

    if (missingKeys.length > 0) {
        throw new Error(`Missing SMTP configuration: ${missingKeys.join(', ')}`);
    }

    const host = String(process.env.SMTP_HOST || '').trim();
    if (host.includes('@')) {
        throw new Error('SMTP_HOST must be a mail server hostname, for example smtp.gmail.com.');
    }
};

const buildMailMessage = (options) => ({
    from: `${process.env.FROM_NAME || 'QuickShuttle'} <${process.env.FROM_EMAIL || process.env.SMTP_USER}>`,
    to: options.email,
    subject: options.subject,
    text: options.message,
    html: options.html,
});

const sendEmailViaSmtp = async (options) => {
    assertSmtpConfig();

    const port = Number(process.env.SMTP_PORT) || 587;
    const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        connectionTimeout: SMTP_TIMEOUT_MS,
        greetingTimeout: SMTP_TIMEOUT_MS,
        socketTimeout: SMTP_TIMEOUT_MS,
        auth: {
            user: process.env.SMTP_USER,
            pass: String(process.env.SMTP_PASS || '').replace(/\s+/g, ''),
        },
    });

    return transporter.sendMail(buildMailMessage(options));
};

const assertHttpEmailResponse = async (response, provider) => {
    const text = await response.text();
    let data = {};
    try {
        data = text ? JSON.parse(text) : {};
    } catch {
        data = { message: text };
    }

    if (!response.ok) {
        const message =
            data.message ||
            data.error ||
            data?.errors?.[0]?.message ||
            `${provider} email request failed.`;
        const error = new Error(message);
        error.code = `${provider.toUpperCase()}_${response.status}`;
        error.command = 'HTTP';
        throw error;
    }

    return data;
};

const sendEmailViaResend = async (options) => {
    const apiKey = String(process.env.RESEND_API_KEY || '').trim();
    if (!apiKey) {
        throw new Error('Missing RESEND_API_KEY.');
    }

    const message = buildMailMessage(options);
    return withTimeout(
        async (signal) => {
            const response = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                signal,
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    from: message.from,
                    to: [message.to],
                    subject: message.subject,
                    text: message.text,
                    html: message.html,
                }),
            });
            return assertHttpEmailResponse(response, 'resend');
        },
        EMAIL_TIMEOUT_MS,
        'Resend email request timed out.',
    );
};

const sendEmailViaBrevo = async (options) => {
    const apiKey = String(process.env.BREVO_API_KEY || '').trim();
    if (!apiKey) {
        throw new Error('Missing BREVO_API_KEY.');
    }

    const message = buildMailMessage(options);
    const fromEmail = String(process.env.FROM_EMAIL || process.env.SMTP_USER || '').trim();
    const fromName = String(process.env.FROM_NAME || 'QuickShuttle').trim();

    return withTimeout(
        async (signal) => {
            const response = await fetch('https://api.brevo.com/v3/smtp/email', {
                method: 'POST',
                signal,
                headers: {
                    'api-key': apiKey,
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                body: JSON.stringify({
                    sender: { email: fromEmail, name: fromName },
                    to: [{ email: message.to }],
                    subject: message.subject,
                    textContent: message.text,
                    htmlContent: message.html,
                }),
            });
            return assertHttpEmailResponse(response, 'brevo');
        },
        EMAIL_TIMEOUT_MS,
        'Brevo email request timed out.',
    );
};

const getAvailableEmailProvider = () => {
    const provider = normalizeEmailProvider();
    if (provider !== 'auto') return provider;
    if (String(process.env.RESEND_API_KEY || '').trim()) return 'resend';
    if (String(process.env.BREVO_API_KEY || '').trim()) return 'brevo';
    return 'smtp';
};

const sendEmail = async (options) => {
    const provider = getAvailableEmailProvider();

    if (provider === 'resend') return sendEmailViaResend(options);
    if (provider === 'brevo') return sendEmailViaBrevo(options);
    return sendEmailViaSmtp(options);
};

const sendOTP = async (email, otp) => {
    const subject = 'Password Reset OTP - QuickShuttle';
    const message = `Your password reset OTP is ${otp}. It will expire in 10 minutes.`;
    const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
            <h2 style="color: #003152; text-align: center;">QuickShuttle</h2>
            <hr style="border: 0; border-top: 1px solid #eee;" />
            <p style="font-size: 16px; color: #333;">Hello,</p>
            <p style="font-size: 16px; color: #333;">You requested a password reset. Please use the following One-Time Password (OTP) to reset your password:</p>
            <div style="background-color: #f4f4f4; padding: 15px; text-align: center; border-radius: 5px; margin: 20px 0;">
                <span style="font-size: 30px; font-weight: bold; color: #003152; letter-spacing: 5px;">${otp}</span>
            </div>
            <p style="font-size: 14px; color: #666;">This OTP is valid for 10 minutes. If you did not request this, please ignore this email.</p>
            <hr style="border: 0; border-top: 1px solid #eee;" />
            <p style="font-size: 12px; color: #999; text-align: center;">&copy; 2026 QuickShuttle Inc. All rights reserved.</p>
        </div>
    `;

    await sendEmail({
        email,
        subject,
        message,
        html,
    });
};

const sendEmailVerificationOTP = async (email, otp) => {
    const subject = 'Verify your QuickShuttle email';
    const message = `Your QuickShuttle email verification OTP is ${otp}. It will expire in 5 minutes.`;
    const html = `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 14px;">
            <h2 style="color: #003152; margin: 0 0 12px;">QuickShuttle</h2>
            <p style="font-size: 15px; color: #334155;">Use this OTP to verify your email address:</p>
            <div style="margin: 18px 0; padding: 16px; border-radius: 10px; background: #eef8fc; text-align: center;">
                <span style="font-size: 30px; font-weight: 800; color: #003152; letter-spacing: 6px;">${otp}</span>
            </div>
            <p style="font-size: 13px; color: #64748b;">This OTP is valid for 5 minutes. Do not share it with anyone.</p>
        </div>
    `;

    await sendEmail({
        email,
        subject,
        message,
        html,
    });
};

const escapeHtml = (value) =>
    String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

const resolveSupportEmail = async () => {
    try {
        const settings = await SystemSetting.findOne().lean();
        return toPublicBusinessSettings({
            supportEmail: settings?.supportEmail || process.env.SUPPORT_EMAIL,
        }).supportEmail;
    } catch (_error) {
        return String(
            process.env.SUPPORT_EMAIL || PUBLIC_BUSINESS_SETTING_DEFAULTS.supportEmail,
        ).trim().toLowerCase();
    }
};

const sendContactInquiryNotification = async (inquiry) => {
    const supportEmail = await resolveSupportEmail();
    const { name, email, phone, subject, message, _id, createdAt } = inquiry || {};

    const submittedAt = createdAt
        ? new Date(createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
        : new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(email);
    const safePhone = escapeHtml(phone);
    const safeSubject = escapeHtml(subject);
    const safeMessage = escapeHtml(message).replace(/\n/g, '<br/>');
    const inquiryId = _id ? String(_id) : '—';

    const mailSubject = `[QuickShuttle Support] ${subject}`;
    const text = [
        'New contact inquiry from QuickShuttle passenger app',
        '',
        `Inquiry ID: ${inquiryId}`,
        `Submitted: ${submittedAt}`,
        `Name: ${name}`,
        `Email: ${email}`,
        `Phone: ${phone}`,
        `Subject: ${subject}`,
        '',
        'Message:',
        message,
    ].join('\n');

    const html = `
        <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 14px;">
            <h2 style="color: #003152; margin: 0 0 8px;">New support inquiry</h2>
            <p style="margin: 0 0 18px; color: #64748b; font-size: 13px;">Submitted via passenger app contact form</p>
            <table style="width: 100%; border-collapse: collapse; font-size: 14px; color: #334155;">
                <tr><td style="padding: 8px 0; color: #64748b; width: 110px;">Inquiry ID</td><td style="padding: 8px 0; font-weight: 600;">${escapeHtml(inquiryId)}</td></tr>
                <tr><td style="padding: 8px 0; color: #64748b;">Submitted</td><td style="padding: 8px 0;">${escapeHtml(submittedAt)}</td></tr>
                <tr><td style="padding: 8px 0; color: #64748b;">Name</td><td style="padding: 8px 0; font-weight: 600;">${safeName}</td></tr>
                <tr><td style="padding: 8px 0; color: #64748b;">Email</td><td style="padding: 8px 0;"><a href="mailto:${safeEmail}">${safeEmail}</a></td></tr>
                <tr><td style="padding: 8px 0; color: #64748b;">Phone</td><td style="padding: 8px 0;"><a href="tel:${safePhone}">${safePhone}</a></td></tr>
                <tr><td style="padding: 8px 0; color: #64748b;">Subject</td><td style="padding: 8px 0; font-weight: 600;">${safeSubject}</td></tr>
            </table>
            <div style="margin-top: 18px; padding: 16px; background: #f8fafc; border-radius: 10px; border: 1px solid #e2e8f0;">
                <p style="margin: 0 0 8px; font-size: 12px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.04em;">Message</p>
                <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #0f172a; white-space: pre-wrap;">${safeMessage}</p>
            </div>
            <p style="margin: 18px 0 0; font-size: 12px; color: #94a3b8;">This inquiry is also saved in the admin contact inbox.</p>
        </div>
    `;

    await sendEmail({
        email: supportEmail,
        subject: mailSubject,
        message: text,
        html,
    });
};

const normalizeRecipientEmail = (email) => {
    const value = String(email || '').trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : '';
};

const buildOperationalEmailHtml = ({
    title,
    message,
    rows = [],
    action,
    pnrNumber,
    statusType = 'info',
    noticeText,
}) => {
    const isSuccess = statusType === 'success' || /confirmed/i.test(title);
    const isDanger = statusType === 'danger' || /cancelled/i.test(title);
    const isWarning = statusType === 'warning' || /alert|delayed|update/i.test(title);

    const badgeBg = isSuccess ? '#ecfdf5' : isDanger ? '#fff1f2' : isWarning ? '#fffbeb' : '#f0f9ff';
    const badgeBorder = isSuccess ? '#a7f3d0' : isDanger ? '#fecdd3' : isWarning ? '#fde68a' : '#bae6fd';
    const badgeText = isSuccess ? '#047857' : isDanger ? '#be123c' : isWarning ? '#b45309' : '#0369a1';
    const pnrTagBg = isSuccess ? '#059669' : isDanger ? '#e11d48' : '#003152';

    const pnr = pnrNumber || rows.find((r) => /^pnr/i.test(r?.label))?.value || '';

    const detailRows = rows
        .filter((row) => row?.value !== undefined && row?.value !== null && String(row.value).trim())
        .map((row) => `
            <tr>
                <td style="padding: 10px 0; color: #64748b; font-size: 13px; font-weight: 500; border-bottom: 1px solid #f1f5f9; width: 38%;">${escapeHtml(row.label)}</td>
                <td style="padding: 10px 0; color: #0f172a; font-size: 14px; font-weight: 700; border-bottom: 1px solid #f1f5f9; text-align: right;">${escapeHtml(row.value)}</td>
            </tr>
        `)
        .join('');

    const actionHtml = action?.url
        ? `<div style="text-align: center; margin-top: 24px;">
            <a href="${escapeHtml(action.url)}" style="display: inline-block; background: linear-gradient(135deg, #003152 0%, #0c5a77 100%); color: #ffffff; padding: 13px 28px; font-size: 14px; font-weight: 800; border-radius: 30px; text-decoration: none; letter-spacing: 0.3px; box-shadow: 0 4px 12px rgba(0,49,82,0.25);">${escapeHtml(action.label || 'View details')}</a>
           </div>`
        : '';

    const noticeHtml = noticeText
        ? `<div style="margin-top: 20px; padding: 14px 16px; background-color: #f8fafc; border-left: 4px solid #003152; border-radius: 6px;">
            <p style="margin: 0; font-size: 13px; line-height: 1.6; color: #334155;">${noticeText}</p>
           </div>`
        : '';

    return `
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
<table border="0" cellpadding="0" cellspacing="0" width="100%" style="table-layout: fixed;">
    <tr>
        <td align="center" style="padding: 24px 12px;">
            <table border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 18px; overflow: hidden; box-shadow: 0 10px 25px rgba(0, 49, 82, 0.08); border: 1px solid #e2e8f0;">
                <!-- Header Gradient Bar -->
                <tr>
                    <td style="background: linear-gradient(135deg, #003152 0%, #0c5a77 50%, #2aa6cf 100%); padding: 26px 28px 24px; text-align: left;">
                        <table border="0" cellpadding="0" cellspacing="0" width="100%">
                            <tr>
                                <td>
                                    <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 900; letter-spacing: -0.5px;">⚡ QuickShuttle</h1>
                                    <p style="margin: 4px 0 0; color: rgba(255, 255, 255, 0.85); font-size: 12px; font-weight: 500; letter-spacing: 0.2px;">Smart Daily & Intercity Commute</p>
                                </td>
                                <td align="right" valign="middle">
                                    <span style="display: inline-block; background-color: ${badgeBg}; border: 1px solid ${badgeBorder}; color: ${badgeText}; font-size: 11px; font-weight: 800; padding: 6px 12px; border-radius: 20px; text-transform: uppercase; letter-spacing: 0.5px;">${escapeHtml(isSuccess ? 'CONFIRMED' : isDanger ? 'CANCELLED' : 'UPDATE')}</span>
                                </td>
                            </tr>
                        </table>
                    </td>
                </tr>

                <!-- Content Body -->
                <tr>
                    <td style="padding: 28px 28px 24px;">
                        <h2 style="margin: 0 0 8px; color: #003152; font-size: 20px; font-weight: 800; line-height: 1.3;">${escapeHtml(title)}</h2>
                        <p style="margin: 0 0 20px; color: #475569; font-size: 14px; line-height: 1.6;">${escapeHtml(message)}</p>

                        ${pnr ? `
                        <!-- PNR & Ticket Card (BookMyShow / RedBus style) -->
                        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 18px 20px; margin-bottom: 22px;">
                            <table border="0" cellpadding="0" cellspacing="0" width="100%">
                                <tr>
                                    <td>
                                        <span style="font-size: 10px; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 1px; display: block;">BOOKING PNR</span>
                                        <span style="font-size: 20px; font-weight: 900; color: #003152; letter-spacing: 1.5px; font-family: 'Courier New', Courier, monospace;">${escapeHtml(pnr)}</span>
                                    </td>
                                    <td align="right">
                                        <span style="background-color: ${pnrTagBg}; color: #ffffff; font-size: 11px; font-weight: 800; padding: 4px 10px; border-radius: 6px; letter-spacing: 0.5px; text-transform: uppercase;">${isSuccess ? 'CONFIRMED' : isDanger ? 'CANCELLED' : 'ACTIVE'}</span>
                                    </td>
                                </tr>
                            </table>
                        </div>
                        ` : ''}

                        <!-- Details Table -->
                        ${detailRows ? `
                        <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 8px;">
                            ${detailRows}
                        </table>
                        ` : ''}

                        <!-- Callout Notice -->
                        ${noticeHtml}

                        <!-- Action Button -->
                        ${actionHtml}
                    </td>
                </tr>

                <!-- Footer -->
                <tr>
                    <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 20px 28px; text-align: center;">
                        <p style="margin: 0 0 6px; color: #64748b; font-size: 12px; font-weight: 600;">
                            Need help? Contact support at <a href="mailto:support@quickshuttle.in" style="color: #003152; font-weight: 700; text-decoration: underline;">support@quickshuttle.in</a>
                        </p>
                        <p style="margin: 0; color: #94a3b8; font-size: 11px;">
                            © 2026 QuickShuttle Inc. All rights reserved. • Automated travel notification.
                        </p>
                    </td>
                </tr>
            </table>
        </td>
    </tr>
</table>
</body>
</html>
    `;
};

const sendOperationalEmail = async ({ email, subject, message, html, operation }) => {
    const recipient = normalizeRecipientEmail(email);
    if (!recipient) return { success: false, error: 'A valid recipient email is required.' };

    try {
        const info = await sendEmailViaSmtp({ email: recipient, subject, message, html });
        return { success: true, messageId: info?.messageId || null };
    } catch (error) {
        console.error(`[Email] ${operation} failed: ${error.message}`);
        return { success: false, error: error.message };
    }
};

const sendBookingConfirmation = async (email, bookingDetails = {}) => {
    const pnrNumber = String(bookingDetails.pnrNumber || '').trim();
    const route = String(bookingDetails.route || 'your trip').trim();
    const date = String(bookingDetails.date || '').trim();
    const seats = String(bookingDetails.seats || '').trim();
    const amount = String(bookingDetails.amount || '').trim();
    const subject = `Booking confirmed${pnrNumber ? ` - PNR ${pnrNumber}` : ''}`;
    const message = `Your QuickShuttle booking for ${route} is confirmed.${pnrNumber ? ` PNR: ${pnrNumber}.` : ''}`;

    return sendOperationalEmail({
        email,
        subject,
        message,
        operation: 'Booking confirmation',
        html: buildOperationalEmailHtml({
            title: 'Booking Confirmed',
            message: 'Your payment was successful and your seat reservation is confirmed. Present your digital pass or PNR while boarding.',
            pnrNumber,
            statusType: 'success',
            noticeText: '📱 <strong>Boarding Pass:</strong> Please arrive 5 minutes before scheduled departure. Show this PNR or the digital QR ticket from the QuickShuttle app to the bus captain. Track your bus live in the app.',
            rows: [
                { label: 'PNR', value: pnrNumber },
                { label: 'Route', value: route },
                { label: 'Departure', value: date },
                { label: 'Seat(s)', value: seats },
                { label: 'Amount Paid', value: amount ? `₹${amount}` : '' },
                { label: 'Booking Status', value: 'Confirmed' },
            ],
        }),
    });
};

const sendCancellationAlert = async (email, pnrOrDetails) => {
    const details = typeof pnrOrDetails === 'object' && pnrOrDetails !== null
        ? pnrOrDetails
        : { pnrNumber: pnrOrDetails };

    const pnr = String(details.pnrNumber || '').trim();
    const route = String(details.route || '').trim();
    const seats = String(details.seats || '').trim();
    const refundAmount = details.refundAmount !== undefined ? String(details.refundAmount) : '';
    const fee = details.cancellationFee !== undefined ? String(details.cancellationFee) : '';

    const subject = `Booking cancelled${pnr ? ` - PNR ${pnr}` : ''}`;
    const message = `Your cancellation request${pnr ? ` for PNR ${pnr}` : ''} has been processed. Refund has been credited to your QuickShuttle Wallet.`;

    const rows = [
        { label: 'PNR', value: pnr },
        ...(route ? [{ label: 'Route', value: route }] : []),
        ...(seats ? [{ label: 'Cancelled Seat(s)', value: seats }] : []),
        ...(fee && fee !== '0' ? [{ label: 'Cancellation Fee', value: `₹${fee}` }] : []),
        ...(refundAmount ? [{ label: 'Net Refund Credited', value: `₹${refundAmount}` }] : []),
        { label: 'Refund Mode', value: 'QuickShuttle Wallet (Instant)' },
    ];

    return sendOperationalEmail({
        email,
        subject,
        message,
        operation: 'Cancellation notification',
        html: buildOperationalEmailHtml({
            title: 'Cancellation Confirmed',
            message: 'Your ticket cancellation has been successfully processed. Eligible refunds are credited directly to your QuickShuttle Wallet.',
            pnrNumber: pnr,
            statusType: 'danger',
            noticeText: '💼 <strong>QuickShuttle Wallet:</strong> Your refund balance is credited instantly to your QuickShuttle Wallet. You can use it anytime for 1-Tap checkout on future bookings or commute passes.',
            rows,
        }),
    });
};

const sendTripStatusAlert = async (email, statusDetails = {}) => {
    const pnrNumber = String(statusDetails.pnrNumber || '').trim();
    const status = String(statusDetails.status || 'Updated').trim();
    const extraInfo = String(statusDetails.extraInfo || '').trim();
    const isCancelled = /cancelled/i.test(status);
    const isRestarted = /restarted/i.test(status);

    const subject = isCancelled
        ? `Trip cancelled by operator${pnrNumber ? ` - PNR ${pnrNumber}` : ''}`
        : `Bus status update${pnrNumber ? ` - PNR ${pnrNumber}` : ''}`;
    const message = `Your QuickShuttle trip status is ${status}.${extraInfo ? ` ${extraInfo}` : ''}`;

    const rows = [
        { label: 'PNR', value: pnrNumber },
        { label: 'Trip Status', value: status },
        { label: 'Details', value: extraInfo },
    ];

    const noticeText = isCancelled
        ? '⚠️ <strong>Under 24 Hours Schedule Hold:</strong> Your ticket remains on hold under 24 hours in case the operator restarts the trip. If not restarted, a 100% full refund (₹0 fee) will be credited automatically to your QuickShuttle Wallet within 24 hours.'
        : isRestarted
        ? '✅ <strong>Trip Restarted:</strong> Good news! The operator has restarted your scheduled trip. Your ticket and QR code remain fully valid.'
        : undefined;

    return sendOperationalEmail({
        email,
        subject,
        message,
        operation: 'Trip status notification',
        html: buildOperationalEmailHtml({
            title: isCancelled ? 'Trip Cancelled by Operator' : isRestarted ? 'Trip Restarted' : 'Bus Status Update',
            message: isCancelled
                ? 'Your scheduled QuickShuttle trip was cancelled by the operator.'
                : 'There is an update to your scheduled QuickShuttle trip.',
            pnrNumber,
            statusType: isCancelled ? 'warning' : isRestarted ? 'success' : 'info',
            noticeText,
            rows,
        }),
    });
};

const sendEmergencyAlert = async (email, emergencyDetails = {}) => {
    const passengerName = String(emergencyDetails.passengerName || 'A passenger').trim();
    const routeName = String(emergencyDetails.routeName || 'their QuickShuttle trip').trim();
    const shareUrl = String(emergencyDetails.shareUrl || '').trim();
    const subject = `Emergency alert - ${routeName}`;
    const message = `${passengerName} triggered an SOS alert for ${routeName}.${shareUrl ? ` Live trip link: ${shareUrl}` : ''}`;

    return sendOperationalEmail({
        email,
        subject,
        message,
        operation: 'Emergency notification',
        html: buildOperationalEmailHtml({
            title: 'Emergency Alert',
            message: `${passengerName} triggered an SOS alert for ${routeName}.`,
            rows: [{ label: 'Route', value: routeName }],
            action: shareUrl ? { label: 'Open live trip', url: shareUrl } : null,
        }),
    });
};

module.exports = {
    sendEmail,
    sendOTP,
    sendEmailVerificationOTP,
    sendContactInquiryNotification,
    sendBookingConfirmation,
    sendCancellationAlert,
    sendTripStatusAlert,
    sendEmergencyAlert,
};
