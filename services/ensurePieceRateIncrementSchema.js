const { prisma } = require('../db');

let ensurePromise = null;

/**
 * Idempotently ensure `piece_rate_increment_batches` and `piece_rate_increment_items`
 * exist in MySQL so rate increments and rollback history work without manual migrations.
 */
const ensurePieceRateIncrementSchema = () => {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      try {
        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS piece_rate_increment_batches (
            id INT AUTO_INCREMENT PRIMARY KEY,
            section_id INT NULL,
            section_name VARCHAR(100) NOT NULL,
            effective_date DATE NOT NULL,
            total_styles INT NOT NULL DEFAULT 0,
            total_items INT NOT NULL DEFAULT 0,
            remarks VARCHAR(255) NULL,
            processed_by INT NULL,
            processed_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT fk_pr_inc_batch_section FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE SET NULL
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS piece_rate_increment_items (
            id INT AUTO_INCREMENT PRIMARY KEY,
            batch_id INT NOT NULL,
            piece_rate_id INT NOT NULL,
            section_id INT NOT NULL,
            style_id INT NOT NULL,
            process_id INT NOT NULL,
            color_id INT NOT NULL,
            section_name VARCHAR(100) NULL,
            style_no VARCHAR(100) NULL,
            process_name VARCHAR(100) NULL,
            color_name VARCHAR(100) NULL,
            action_type VARCHAR(20) NOT NULL DEFAULT 'UPDATED',
            old_rate DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
            old_effective_date DATE NULL,
            increment_type VARCHAR(20) NOT NULL DEFAULT 'Percent',
            increment_value DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
            increment_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
            new_rate DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
            new_effective_date DATE NOT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_pr_inc_item_batch (batch_id),
            INDEX idx_pr_inc_item_piece_rate (piece_rate_id),
            INDEX idx_pr_inc_item_style (style_id),
            CONSTRAINT fk_pr_inc_item_batch FOREIGN KEY (batch_id) REFERENCES piece_rate_increment_batches(id) ON DELETE CASCADE
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
      } catch (err) {
        ensurePromise = null;
        console.error('[PieceRateIncrementSchema] Ensure schema error:', err.message);
        throw err;
      }
    })();
  }
  return ensurePromise;
};

module.exports = { ensurePieceRateIncrementSchema };
