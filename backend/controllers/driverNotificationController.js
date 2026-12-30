const DriverNotification = require("../models/DriverNotification");
const SystemSetting = require("../models/SystemSetting");

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 50;
const DEFAULT_RETENTION_DAYS = 30;

const getRetentionQuery = async () => {
  const settings = await SystemSetting.findOne()
    .select("notificationRetentionDays")
    .lean();
  const retentionDaysRaw = Number(settings?.notificationRetentionDays);
  const retentionDays =
    Number.isFinite(retentionDaysRaw) && retentionDaysRaw > 0
      ? Math.min(365, Math.floor(retentionDaysRaw))
      : DEFAULT_RETENTION_DAYS;
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  return { createdAt: { $gte: cutoff } };
};

const listNotifications = async (req, res) => {
  try {
    const driverId = req.user._id;
    const limit = Math.min(
      MAX_LIMIT,
      Math.max(1, parseInt(req.query.limit, 10) || DEFAULT_LIMIT),
    );
    const retentionQuery = await getRetentionQuery();
    const query = { driverId, ...retentionQuery };

    // Cursor-based pagination: `before` = createdAt of the last loaded item.
    // Lets the app fetch recent notifications first and load older ones on scroll.
    const beforeRaw = req.query.before;
    if (beforeRaw) {
      const beforeDate = new Date(beforeRaw);
      if (!Number.isNaN(beforeDate.getTime())) {
        query.createdAt = { ...(query.createdAt || {}), $lt: beforeDate };
      }
    }

    const [items, unreadCount] = await Promise.all([
      DriverNotification.find(query)
        .sort({ createdAt: -1 })
        // Fetch one extra row to know whether more pages exist.
        .limit(limit + 1)
        .lean(),
      DriverNotification.countDocuments({
        driverId,
        ...retentionQuery,
        read: false,
      }),
    ]);

    const hasMore = items.length > limit;
    const pageItems = hasMore ? items.slice(0, limit) : items;

    res.status(200).json({
      success: true,
      data: { items: pageItems, unreadCount, hasMore },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to load notifications.",
      error: error.message,
    });
  }
};

const getUnreadCount = async (req, res) => {
  try {
    const driverId = req.user._id;
    const retentionQuery = await getRetentionQuery();
    const unreadCount = await DriverNotification.countDocuments({
      driverId,
      ...retentionQuery,
      read: false,
    });
    res.status(200).json({ success: true, data: { unreadCount } });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to load unread count.",
      error: error.message,
    });
  }
};

const getNotificationById = async (req, res) => {
  try {
    const driverId = req.user._id;
    const { id } = req.params;
    const retentionQuery = await getRetentionQuery();
    const notification = await DriverNotification.findOne({
      _id: id,
      driverId,
      ...retentionQuery,
    }).lean();

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found.",
      });
    }

    res.status(200).json({
      success: true,
      data: { notification },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to load notification.",
      error: error.message,
    });
  }
};

const markOneRead = async (req, res) => {
  try {
    const driverId = req.user._id;
    const { id } = req.params;
    const read = req.body?.read !== false;
    const updated = await DriverNotification.findOneAndUpdate(
      { _id: id, driverId },
      { read },
      { returnDocument: "after" },
    ).lean();

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: "Notification not found.",
      });
    }

    const retentionQuery = await getRetentionQuery();
    const unreadCount = await DriverNotification.countDocuments({
      driverId,
      ...retentionQuery,
      read: false,
    });

    res.status(200).json({
      success: true,
      data: { notification: updated, unreadCount },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update notification.",
      error: error.message,
    });
  }
};

const markAllRead = async (req, res) => {
  try {
    const driverId = req.user._id;
    await DriverNotification.updateMany({ driverId, read: false }, { read: true });
    res.status(200).json({
      success: true,
      data: { unreadCount: 0 },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to mark all read.",
      error: error.message,
    });
  }
};

module.exports = {
  listNotifications,
  getUnreadCount,
  getNotificationById,
  markOneRead,
  markAllRead,
};
