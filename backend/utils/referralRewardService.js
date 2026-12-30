const Booking = require('../models/Booking');
const Passenger = require('../models/Passenger');
const WalletTransaction = require('../models/WalletTransaction');
const { isWalletFeatureEnabled } = require('../constants/featureFlags');
const { runMongoTransaction, withSession, withSessionOptions } = require('./mongoTransaction');

async function processReferralReward(passengerId, bookingId) {
  if (!isWalletFeatureEnabled()) return;
  try {
    await runMongoTransaction(async (session) => {
      const passenger = await withSession(
        Passenger.findById(passengerId).select('referredBy'),
        session,
      );
      if (!passenger?.referredBy) return;
      const confirmedCount = await withSession(
        Booking.countDocuments({
          customerId: passengerId,
          bookingStatus: { $in: ['Confirmed', 'Boarded'] },
        }),
        session,
      );
      if (confirmedCount > 1) return;

      const rewards = [
        {
          userId: passenger.referredBy,
          amount: Number(process.env.REFERRAL_REWARD_REFERRER) || 50,
          role: 'referrer',
        },
        {
          userId: passengerId,
          amount: Number(process.env.REFERRAL_REWARD_REFEREE) || 25,
          role: 'referee',
        },
      ];

      for (const reward of rewards) {
        const operationId = `referral:${bookingId}:${reward.role}`;
        const existing = await withSession(
          WalletTransaction.findOne({ operationId }),
          session,
        );
        if (existing) continue;
        const user = await withSession(
          Passenger.findById(reward.userId).select('walletBalance referralCount'),
          session,
        );
        if (!user) continue;
        const balanceBefore = Number(user.walletBalance || 0);
        user.walletBalance = balanceBefore + reward.amount;
        if (reward.role === 'referrer') {
          user.referralCount = Number(user.referralCount || 0) + 1;
        }
        await user.save(withSessionOptions(session));
        await WalletTransaction.create([{
          userId: user._id,
          amount: reward.amount,
          type: 'CREDIT',
          reason: 'REFERRAL_REWARD',
          referenceId: String(bookingId),
          operationId,
          balanceBefore,
          balanceAfter: user.walletBalance,
          status: 'SUCCESS',
        }], withSessionOptions(session));
      }
    });
  } catch (error) {
    console.error('[REFERRAL] Reward processing failed:', error.message);
  }
}

module.exports = { processReferralReward };
