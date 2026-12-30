const Passenger = require('../../models/Passenger');
const WalletTransaction = require('../../models/WalletTransaction');
const { isWalletFeatureEnabled } = require('../../constants/featureFlags');
const { paise } = require('../money');
const { fail } = require('../errors');
const walletEnabled = () => isWalletFeatureEnabled() && String(process.env.RIDE_PLANS_WALLET_READY).toLowerCase() === 'true';
const quoteFunding = async (ownerId, amountPaise, requested = 0) => {
  const walletPaise = Number(requested || 0); paise(walletPaise);
  if (walletPaise > amountPaise) fail('INVALID_AMOUNT', 'Wallet allocation cannot exceed the amount due.', 400);
  if (walletPaise && !walletEnabled()) fail('WALLET_NOT_AVAILABLE', 'Wallet funding is not available for this checkout.');
  const passenger = walletEnabled() ? await Passenger.findById(ownerId).select('walletBalance').lean() : null;
  const walletBalancePaise = Math.round(Number(passenger?.walletBalance || 0) * 100);
  if (walletPaise > walletBalancePaise) fail('INSUFFICIENT_WALLET_BALANCE', 'The selected wallet allocation exceeds your available balance.');
  return { walletPaise, gatewayPaise: amountPaise - walletPaise, walletEligible: walletEnabled(), walletBalancePaise,
    walletConsentRequired: walletPaise > 0, refundDestination: 'ORIGINAL_SOURCES' };
};
const debitWallet = async (purchase, amountPaise, session) => {
  if (!amountPaise) return;
  if (!walletEnabled()) fail('WALLET_NOT_AVAILABLE', 'Wallet funding is no longer available.');
  const rupees = amountPaise / 100;
  const passenger = await Passenger.findOneAndUpdate({ _id: purchase.ownerId, walletBalance: { $gte: rupees } },
    { $inc: { walletBalance: -rupees } }, { session, returnDocument: 'after' }).select('walletBalance');
  if (!passenger) fail('INSUFFICIENT_WALLET_BALANCE', 'Your wallet balance changed. Refresh checkout.');
  await WalletTransaction.create([{ userId: purchase.ownerId, amount: rupees, type: 'DEBIT', reason: 'BOOKING', referenceId: String(purchase._id),
    operationId: `rideplan-debit:${purchase._id}`, balanceBefore: passenger.walletBalance + rupees, balanceAfter: passenger.walletBalance, status: 'SUCCESS' }], { session });
};
const creditWallet = async ({ ownerId, amountPaise, operationId, referenceId, session }) => {
  if (await WalletTransaction.exists({ operationId }).session(session)) return;
  const rupees = amountPaise / 100;
  const passenger = await Passenger.findByIdAndUpdate(ownerId, { $inc: { walletBalance: rupees } }, { session, returnDocument: 'after' }).select('walletBalance');
  if (!passenger) fail('WALLET_ACCOUNT_REVIEW', 'The original wallet owner requires support review.');
  await WalletTransaction.create([{ userId: ownerId, amount: rupees, type: 'CREDIT', reason: 'REFUND', referenceId: String(referenceId), operationId,
    balanceBefore: passenger.walletBalance - rupees, balanceAfter: passenger.walletBalance, status: 'SUCCESS' }], { session });
};
const releaseWallet = async (purchase, session) => {
  const wallet = purchase.allocations.find((source) => source.source === 'WALLET');
  if (!wallet || wallet.releasedPaise) return;
  await creditWallet({ ownerId: purchase.ownerId, amountPaise: wallet.amountPaise, operationId: `rideplan-release:${purchase._id}`, referenceId: purchase._id, session });
  purchase.allocations = purchase.allocations.map((source) => source.source === 'WALLET' ? { ...source, releasedPaise: source.amountPaise } : source);
  await purchase.save({ session });
};
module.exports = { walletEnabled, quoteFunding, debitWallet, creditWallet, releaseWallet };
