const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const Refund = require('../models/Refund');
const { runMongoTransaction, withSession, withSessionOptions } = require('../utils/mongoTransaction');

const getPaymentHistory = async (req, res) => {
  try {
    const { status, userId } = req.query;
    const filters = {};
    if (status) filters.status = status;
    if (req.userType === 'admin') {
      if (userId) filters.userId = userId;
    } else {
      filters.userId = req.user._id;
    }
    const transactions = await Transaction.find(filters)
      .populate('userId', 'name phone email gender city')
      .populate({
        path: 'productPurchaseId',
        select: 'kind state amountPaise snapshot paidAt fulfilledAt productVersionId',
      })
      .populate({
        path: 'bookingId',
        populate: [
          { path: 'customerId', select: 'name phone email gender city' },
          {
            path: 'scheduleId',
            populate: [
              { path: 'routeId', select: 'routeName source destination stops baseFare totalTime' },
              { path: 'busId', select: 'busName busNumber busType totalCapacity amenities' },
              { path: 'driverId', select: 'name phone email isOnline' },
            ],
          },
        ],
      })
      .sort({ createdAt: -1 });
    return res.status(200).json({ success: true, count: transactions.length, data: transactions });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch payment history.', error: error.message });
  }
};

const updateTransactionStatus = async (req, res) => {
  try {
    if (req.userType !== 'admin') {
      return res.status(403).json({ success: false, message: 'Admin privileges required.' });
    }
    const { transactionId } = req.params;
    const { status, errorDescription } = req.body;
    if (!transactionId || !['pending', 'failed'].includes(status)) {
      return res.status(400).json({ success: false, message: 'A valid transactionId and status are required.' });
    }
    await runMongoTransaction(async (session) => {
      const transaction = await withSession(Transaction.findById(transactionId), session);
      if (!transaction) throw new Error('Transaction not found.');
      if (transaction.status === 'success') throw new Error('Successful transactions cannot be manually downgraded.');
      transaction.status = status;
      transaction.errorDescription = errorDescription || transaction.errorDescription;
      await transaction.save(withSessionOptions(session));
      const booking = await withSession(Booking.findById(transaction.bookingId), session);
      if (booking?.bookingStatus === 'Pending' && booking.paymentStatus !== 'Completed') {
        booking.paymentStatus = status === 'failed' ? 'Failed' : 'Pending';
        if (status === 'failed') {
          booking.bookingStatus = 'Cancelled';
          booking.lockedUntil = null;
        }
        await booking.save(withSessionOptions(session));
      }
    });
    return res.status(200).json({ success: true, message: 'Transaction status updated.' });
  } catch (error) {
    const statusCode = error.message === 'Transaction not found.' ? 404 : 400;
    return res.status(statusCode).json({ success: false, message: error.message });
  }
};

const getBookingRefundStatus = async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.bookingId).select(
      'customerId pnrNumber paymentMethod paymentStatus refundStatus refundAmount totalAmount',
    );
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
    if (req.userType !== 'admin' && String(booking.customerId) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'You are not authorized to view this refund.' });
    }
    const refunds = await Refund.find({ bookingId: booking._id })
      .select('status source provider amount currency cancelledSeats reason phonePeStatus phonePeRefundTransactionId phonePeRefundProviderTransactionId processedAt createdAt updatedAt')
      .sort({ createdAt: -1 })
      .lean();
    const ledgerAmount = refunds.reduce((sum, refund) => sum + Number(refund.amount || 0), 0);
    const refundStatus = booking.refundStatus && booking.refundStatus !== 'NONE'
      ? booking.refundStatus
      : refunds[0]?.status || 'NONE';
    return res.status(200).json({
      success: true,
      data: {
        bookingId: booking._id,
        pnrNumber: booking.pnrNumber,
        paymentMethod: booking.paymentMethod,
        paymentStatus: booking.paymentStatus,
        refundStatus,
        refundAmount: Number(booking.refundAmount || ledgerAmount || 0),
        totalAmount: booking.totalAmount,
        refunds,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch refund status.', error: error.message });
  }
};

const deleteTransaction = async (_req, res) => res.status(405).json({
  success: false,
  message: 'Payment ledger entries are immutable and cannot be deleted.',
});

module.exports = {
  deleteTransaction,
  getBookingRefundStatus,
  getPaymentHistory,
  updateTransactionStatus,
};
