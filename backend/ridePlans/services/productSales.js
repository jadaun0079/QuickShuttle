const { ProductVersion } = require('../models');
const { PRODUCT } = require('../constants');
const { fail } = require('../errors');

const isOnSale = (product) => Boolean(product && !product.deletedAt && product.status === PRODUCT.PUBLISHED);
const lockProductSale = async (id, session) => {
  const product = await ProductVersion.findOneAndUpdate({ _id: id, status: PRODUCT.PUBLISHED, deletedAt: null },
    { $inc: { __v: 1 } }, { session, returnDocument: 'after' });
  if (!product) fail('PRODUCT_PAUSED', 'This product is no longer on sale.');
  return product;
};
module.exports = { isOnSale, lockProductSale };
