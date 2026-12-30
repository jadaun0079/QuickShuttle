const { getIO } = require('../utils/socketService');
const UPDATED_EVENT = 'feedback:updated';
function publishUpdate(record) {
  try {
    getIO().to('admin_room').to(`passenger_${record.passengerId}`).emit(UPDATED_EVENT, {
      feedbackId: String(record._id), status: record.status,
    });
  } catch { /* HTTP remains available when the socket server is restarting. */ }
}
module.exports = { publishUpdate, UPDATED_EVENT };
