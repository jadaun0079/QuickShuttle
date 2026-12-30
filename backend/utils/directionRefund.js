const roundMoney = (amount) => Math.round((amount + Number.EPSILON) * 100) / 100;

const calculateDirectionRefund = (booking, direction, fareSnapshot) => {
  const paid = Number(booking.amountPaid || booking.totalAmount || 0);
  if ((booking.cancelledDirections || []).includes(direction)) return 0;
  const other = direction === 'RETURN' ? 'OUTBOUND' : 'RETURN';
  if ((booking.cancelledDirections || []).includes(other)) return paid;
  const plan = Number(fareSnapshot?.planAmount);
  const retained = Number(direction === 'RETURN'
    ? fareSnapshot?.outboundOneWayAmount : fareSnapshot?.returnOneWayAmount);
  if (!(paid > 0 && plan > 0 && retained > 0)) {
    throw new Error('Historical one-way fare is unavailable. Review this direction refund manually.');
  }
  const seats = booking.seatNumbers || [];
  const activeRatio = seats.filter((seat) => seat.status !== 'Cancelled').length / Math.max(1, seats.length);
  return roundMoney(Math.max(0, paid - retained) * activeRatio);
};

const resolveDirectionRefundAmount = async (booking, direction) => {
  if (!booking.fareSnapshot?.planAmount) {
    throw new Error('Historical fare snapshots are unavailable. Review this direction refund manually.');
  }
  return calculateDirectionRefund(booking, direction, booking.fareSnapshot);
};

module.exports = { calculateDirectionRefund, resolveDirectionRefundAmount };
