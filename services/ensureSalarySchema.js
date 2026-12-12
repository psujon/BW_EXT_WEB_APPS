const { prisma } = require('../db');

let ensurePromise = null;

/**
 * Idempotently ensure `employees.block`, `salary_processes`, and `salary_details` exist in MySQL.
 * Safe to call multiple times across controllers.
 */
const ensureSalarySchema = () => {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      try {
        const colRows = await prisma.$queryRawUnsafe(`SHOW COLUMNS FROM employees LIKE 'block'`);
        if (!Array.isArray(colRows) || colRows.length === 0) {
          await prisma.$executeRawUnsafe(
            `ALTER TABLE employees ADD COLUMN block VARCHAR(50) NULL DEFAULT 'Nil' AFTER section_id`
          );
        }

        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS salary_processes (
            id INT AUTO_INCREMENT PRIMARY KEY,
            section_id INT NULL,
            section_name VARCHAR(100) NOT NULL,
            block VARCHAR(50) NOT NULL DEFAULT 'All',
            from_date DATE NOT NULL,
            to_date DATE NOT NULL,
            salary_year INT NOT NULL,
            salary_month INT NOT NULL,
            total_workers INT NOT NULL DEFAULT 0,
            total_pcs DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
            total_prod_wage DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
            total_gross_pay DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
            total_net_pay DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
            status VARCHAR(30) NOT NULL DEFAULT 'Processed',
            remarks VARCHAR(255) NULL,
            processed_by INT NULL,
            processed_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT fk_salary_section FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE SET NULL
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS salary_details (
            id INT AUTO_INCREMENT PRIMARY KEY,
            salary_process_id INT NOT NULL,
            employee_id INT NULL,
            card_no VARCHAR(50) NOT NULL,
            employee_name VARCHAR(120) NOT NULL,
            designation VARCHAR(100) NULL,
            section_name VARCHAR(100) NULL,
            block VARCHAR(50) NULL DEFAULT 'Nil',
            join_date DATE NULL,
            total_pcs DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            prod_wage DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            attendance_days INT NOT NULL DEFAULT 0,
            attn_bonus DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            prod_bonus DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            no_work DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            min_wages_adj DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            deduction DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            gross_pay DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            net_pay DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            breakdown_json LONGTEXT NULL,
            CONSTRAINT fk_salary_detail_process FOREIGN KEY (salary_process_id) REFERENCES salary_processes(id) ON DELETE CASCADE
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
      } catch (err) {
        ensurePromise = null;
        console.error('[SalarySchema] Ensure schema error:', err.message);
      }
    })();
  }
  return ensurePromise;
};

module.exports = { ensureSalarySchema };
