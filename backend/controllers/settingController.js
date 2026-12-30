const SystemSetting = require('../models/SystemSetting');
const {
    toPublicBusinessSettings,
} = require('../constants/publicBusinessSettings');
const {
    DUTY_ESCALATION_CHANNEL,
    isDutyEscalationChannel,
} = require('../constants/dutyEscalation');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9][0-9\s-]{8,18}$/;
const APP_VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

const isValidStoreUrl = (value, allowEmpty = false) => {
    const candidate = String(value || '').trim();
    if (!candidate) return allowEmpty;
    try {
        const url = new URL(candidate);
        return url.protocol === 'https:' || url.protocol === 'http:';
    } catch {
        return false;
    }
};

const logSettingsSecurityAudit = (req, settingsId) => {
    const actorId = req?.user?._id ? String(req.user._id) : 'unknown';
    console.info('[SECURITY_AUDIT]', JSON.stringify({
        actorId,
        action: 'UPDATE_GLOBAL_SETTINGS',
        settingsId: settingsId ? String(settingsId) : null,
        timestamp: new Date().toISOString(),
    }));
};

const getOrCreateSettings = async () => {
    let settings = await SystemSetting.findOne();
    if (!settings) {
        settings = await SystemSetting.create({});
    }
    return settings;
};

// ─── GET /api/settings ───
const getSettings = async (req, res) => {
    try {
        const settings = await getOrCreateSettings();
        res.status(200).json({
            success: true,
            data: {
                ...settings.toObject(),
                ...toPublicBusinessSettings(settings),
            },
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to fetch system settings.',
            error: error.message,
        });
    }
};

// Public, read-only whitelist used by the website and both mobile apps.
const getPublicSettings = async (_req, res) => {
    try {
        const settings = await SystemSetting.findOne();
        return res.status(200).json({
            success: true,
            data: toPublicBusinessSettings(settings),
        });
    } catch (_error) {
        return res.status(500).json({
            success: false,
            message: 'Public business information is temporarily unavailable.',
        });
    }
};

// ─── GET /api/driver/journey-settings ───
// Driver-only trip controls managed from admin System Settings.
const getDriverJourneySettings = async (_req, res) => {
    try {
        const settings = await SystemSetting.findOne()
            .select('allowDriverEndJourneyAnywhere')
            .lean();
        return res.status(200).json({
            success: true,
            data: {
                allowEndJourneyAnywhere: settings?.allowDriverEndJourneyAnywhere === true,
            },
        });
    } catch (_error) {
        return res.status(500).json({
            success: false,
            message: 'Journey settings are temporarily unavailable.',
        });
    }
};

// ─── PUT /api/settings ───
const updateSettings = async (req, res) => {
    try {
        if (!req.user || req.userType !== 'admin' || req.user.adminRole !== 'superadmin') {
            return res.status(403).json({
                success: false,
                message: 'Access denied. Superadmin privileges required.',
            });
        }

        const settings = await getOrCreateSettings();

        const publicFields = toPublicBusinessSettings({
            ...settings.toObject(),
            ...req.body,
        });
        if (!EMAIL_PATTERN.test(publicFields.supportEmail)) {
            return res.status(400).json({
                success: false,
                message: 'Enter a valid support email address.',
            });
        }
        if (!PHONE_PATTERN.test(publicFields.supportPhone)) {
            return res.status(400).json({
                success: false,
                message: 'Enter a valid support phone number with country code.',
            });
        }
        if (!PHONE_PATTERN.test(publicFields.supportWhatsApp)) {
            return res.status(400).json({
                success: false,
                message: 'Enter a valid WhatsApp support number with country code.',
            });
        }
        if (
            !APP_VERSION_PATTERN.test(publicFields.latestPassengerAppVersion) ||
            !APP_VERSION_PATTERN.test(publicFields.latestDriverAppVersion)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Mobile app versions must use x.y.z format.',
            });
        }
        if (
            !isValidStoreUrl(publicFields.passengerAndroidStoreUrl) ||
            !isValidStoreUrl(publicFields.passengerIosStoreUrl) ||
            !isValidStoreUrl(publicFields.driverAndroidStoreUrl) ||
            !isValidStoreUrl(publicFields.driverIosStoreUrl, true)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Enter valid http or https mobile store URLs.',
            });
        }

        const dutyEscalationChannel = String(
            req.body.dutyEscalationChannel || settings.dutyEscalationChannel || '',
        ).trim().toUpperCase();
        if (!isDutyEscalationChannel(dutyEscalationChannel)) {
            return res.status(400).json({
                success: false,
                message: 'Duty escalation channel must be CALL or WHATSAPP.',
            });
        }

        const payload = {
            ...publicFields,
            taxPercentage: typeof req.body.taxPercentage === 'number'
                ? req.body.taxPercentage
                : Number(req.body.taxPercentage) || 0,
            convenienceFee: typeof req.body.convenienceFee === 'number'
                ? req.body.convenienceFee
                : Number(req.body.convenienceFee) || 0,
            isMaintenanceMode: Boolean(req.body.isMaintenanceMode),
            enableSmsNotifications: Boolean(req.body.enableSmsNotifications),
            enableEmailNotifications: Boolean(req.body.enableEmailNotifications),
            enableStaffAdminLogin: Boolean(req.body.enableStaffAdminLogin),
            notificationRetentionDays: Math.min(
                365,
                Math.max(
                    1,
                    Number.isFinite(Number(req.body.notificationRetentionDays))
                        ? Number(req.body.notificationRetentionDays)
                        : settings.notificationRetentionDays || 30,
                ),
            ),
            dutyEscalationChannel:
                dutyEscalationChannel || DUTY_ESCALATION_CHANNEL.CALL,
            allowDriverEndJourneyAnywhere:
                typeof req.body.allowDriverEndJourneyAnywhere === 'boolean'
                    ? req.body.allowDriverEndJourneyAnywhere
                    : Boolean(settings.allowDriverEndJourneyAnywhere),
            updatedBy: req.user ? req.user._id : settings.updatedBy,
        };

        Object.assign(settings, payload);
        await settings.save();
        logSettingsSecurityAudit(req, settings._id);

        res.status(200).json({
            success: true,
            message: 'System settings updated successfully.',
            data: {
                ...settings.toObject(),
                ...toPublicBusinessSettings(settings),
            },
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to update system settings.',
            error: error.message,
        });
    }
};

module.exports = {
    getSettings,
    getPublicSettings,
    getDriverJourneySettings,
    updateSettings,
};
