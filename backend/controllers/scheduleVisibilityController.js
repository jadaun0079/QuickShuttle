const mongoose = require('mongoose');
const Schedule = require('../models/Schedule');
const { runMongoTransaction, withSession } = require('../utils/mongoTransaction');
const { clearJsonResponseCache } = require('../middlewares/jsonResponseCache');
const { getIO } = require('../utils/socket');
const { TRIP_TYPES } = require('../constants/scheduleTrip');

const updateScheduleVisibility = async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id) || typeof req.body?.isEnabled !== 'boolean') {
    return res.status(400).json({ success: false, message: 'A valid schedule and an On/Off value are required.' });
  }
  try {
    const { isEnabled } = req.body;
    const ids = await runMongoTransaction(async (session) => {
      const schedule = await withSession(Schedule.findById(req.params.id)
        .select('_id tripType pairedScheduleId'), session);
      if (!schedule) throw Object.assign(new Error('Schedule not found.'), { status: 404 });
      const scheduleIds = [schedule._id];
      if (schedule.tripType === TRIP_TYPES.ROUND_TRIP && schedule.pairedScheduleId) {
        scheduleIds.push(schedule.pairedScheduleId);
      }
      await Schedule.updateMany({ _id: { $in: scheduleIds } }, { $set: { isEnabled } }, {
        ...(session ? { session } : {}), runValidators: true,
      });
      return scheduleIds.map(String);
    });
    clearJsonResponseCache();
    try {
      const io = getIO();
      ids.forEach((scheduleId) => io?.emit('schedule:data_updated', {
        scheduleId, isEnabled, source: 'admin/visibility', updatedAt: new Date().toISOString(),
      }));
    } catch { /* Clients also refresh when their trip list is opened. */ }
    return res.status(200).json({
      success: true,
      message: `Trip turned ${isEnabled ? 'On' : 'Off'}.`,
      data: { scheduleId: req.params.id, isEnabled, affectedScheduleIds: ids },
    });
  } catch (error) {
    return res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'Unable to update trip visibility.' });
  }
};

module.exports = { updateScheduleVisibility };
