const { prisma } = require('../db');

let ensurePromise = null;

/**
 * Idempotently ensure `yarn_challans.quantity` and `buyer_orders.yarn_received`
 * are DECIMAL(12, 2) in MySQL so fractional quantities (e.g. 6.12) work on any PC
 * without manually running `npx prisma db push`.
 */
const ensureYarnChallanSchema = (force = false) => {
  if (force) {
    ensurePromise = null;
  }
  if (!ensurePromise) {
    ensurePromise = (async () => {
      try {
        const ycCols = await prisma.$queryRawUnsafe(
          `SHOW COLUMNS FROM yarn_challans LIKE 'quantity'`
        );
        if (
          Array.isArray(ycCols) &&
          ycCols.length > 0 &&
          !String(ycCols[0].Type || '').toLowerCase().startsWith('decimal')
        ) {
          await prisma.$executeRawUnsafe(
            `ALTER TABLE yarn_challans MODIFY COLUMN quantity DECIMAL(12, 2) NOT NULL`
          );
          console.log('[YarnChallanSchema] Updated yarn_challans.quantity to DECIMAL(12, 2)');
        }

        const boCols = await prisma.$queryRawUnsafe(
          `SHOW COLUMNS FROM buyer_orders LIKE 'yarn_received'`
        );
        if (
          Array.isArray(boCols) &&
          boCols.length > 0 &&
          !String(boCols[0].Type || '').toLowerCase().startsWith('decimal')
        ) {
          await prisma.$executeRawUnsafe(
            `ALTER TABLE buyer_orders MODIFY COLUMN yarn_received DECIMAL(12, 2) NOT NULL DEFAULT 0.00`
          );
          console.log('[YarnChallanSchema] Updated buyer_orders.yarn_received to DECIMAL(12, 2)');
        }
      } catch (err) {
        ensurePromise = null;
        console.error('[YarnChallanSchema] Ensure schema error:', err.message);
      }
    })();
  }
  return ensurePromise;
};

module.exports = { ensureYarnChallanSchema };
