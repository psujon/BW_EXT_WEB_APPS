const { prisma } = require('../db');
const { ensureSalarySchema } = require('../services/ensureSalarySchema');
const { buildSingleSheetXlsx } = require('../utils/xlsxGenerator');
const { renderPdfOrHtmlFallback } = require('../utils/pdfRenderer');

const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const normalizeBlock = (val) => {
  const s = val !== undefined && val !== null ? String(val).trim() : '';
  return s || 'Nil';
};

const toYmd = (val) => {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString().split('T')[0];
  const s = String(val);
  return s.includes('T') ? s.split('T')[0] : s.slice(0, 10);
};

const parseYearMonthFromDateStr = (dateStr) => {
  if (dateStr && /^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
    const [y, m] = dateStr.split('-').map(Number);
    return { year: y, month: m }; // 1-12
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
};

/**
 * Fetch active blocks from employees table for a given section (or all sections).
 */
exports.getBlocks = async (req, res) => {
  try {
    await ensureSalarySchema();
    const { section_id } = req.query;

    let rows;
    if (section_id && section_id !== 'All') {
      const secId = parseInt(section_id);
      rows = await prisma.$queryRaw`
        SELECT DISTINCT COALESCE(NULLIF(TRIM(block), ''), 'Nil') AS block_name
        FROM employees
        WHERE status = 'Active' AND section_id = ${secId}
        ORDER BY block_name ASC
      `;
    } else {
      rows = await prisma.$queryRaw`
        SELECT DISTINCT COALESCE(NULLIF(TRIM(block), ''), 'Nil') AS block_name
        FROM employees
        WHERE status = 'Active'
        ORDER BY block_name ASC
      `;
    }

    const blocksSet = new Set(['Nil']);
    if (Array.isArray(rows)) {
      rows.forEach(r => {
        if (r.block_name) blocksSet.add(String(r.block_name).trim());
      });
    }

    res.json({ blocks: Array.from(blocksSet) });
  } catch (err) {
    console.error('Error fetching blocks:', err);
    res.status(500).json({ message: err.message });
  }
};

/**
 * Preview salary calculation from production entries + piece rates filtered by Section, Block & Date range.
 */
exports.previewSalary = async (req, res) => {
  try {
    await ensureSalarySchema();
    const { section_id, block = 'All', from_date, to_date } = req.body;

    if (!from_date || !to_date) {
      return res.status(400).json({ message: 'দয়া করে শুরুর তারিখ ও শেষ তারিখ নির্বাচন করুন!' });
    }

    const whereProd = {
      production_date: {
        gte: new Date(`${from_date}T00:00:00.000Z`),
        lte: new Date(`${to_date}T23:59:59.999Z`)
      }
    };

    if (section_id && section_id !== 'All') {
      whereProd.section_id = parseInt(section_id);
    }

    const { year: targetYear, month: targetMonth } = parseYearMonthFromDateStr(from_date);
    const endOfRangeDate = new Date(`${to_date}T23:59:59.999Z`);

    const [prodList, allEmployees, empBlockRows, pieceRates, sections] = await Promise.all([
      prisma.production.findMany({
        where: whereProd,
        include: {
          section: { select: { id: true, name: true } },
          style: { select: { style_no: true } },
          process: { select: { process_name: true } },
          color: { select: { color_name: true } }
        },
        orderBy: [
          { production_date: 'asc' },
          { id: 'asc' }
        ]
      }),
      prisma.employee.findMany({
        include: { section: { select: { name: true } } }
      }),
      prisma.$queryRawUnsafe(`SELECT id, block FROM employees`),
      prisma.pieceRate.findMany({
        where: {
          effective_date: { lte: endOfRangeDate },
          ...(section_id && section_id !== 'All' ? { section_id: parseInt(section_id) } : {})
        },
        orderBy: [
          { effective_date: 'desc' },
          { id: 'desc' }
        ]
      }),
      prisma.section.findMany()
    ]);

    const blockMap = new Map(
      (Array.isArray(empBlockRows) ? empBlockRows : []).map(r => [Number(r.id), normalizeBlock(r.block)])
    );

    const empById = new Map();
    const empByCard = new Map();
    allEmployees.forEach(e => {
      const enriched = {
        ...e,
        block: blockMap.get(e.id) || normalizeBlock(e.block),
        section_name: e.section?.name || '—'
      };
      empById.set(e.id, enriched);
      empByCard.set(String(e.card_no).toLowerCase(), enriched);
    });

    const resolveEmp = (cardNoVal) => {
      let matched = null;
      const parsedId = parseInt(cardNoVal);
      if (!isNaN(parsedId) && empById.has(parsedId)) {
        matched = empById.get(parsedId);
      } else if (empByCard.has(String(cardNoVal).toLowerCase())) {
        matched = empByCard.get(String(cardNoVal).toLowerCase());
      }
      return {
        employee_id: matched ? matched.id : null,
        card_no: matched ? matched.card_no : String(cardNoVal || '—'),
        employee_name: matched ? (matched.name || 'Worker') : 'Worker',
        designation: matched ? (matched.designation || '—') : '—',
        section_name: matched ? matched.section_name : '—',
        block: matched ? matched.block : 'Nil',
        join_date: matched?.join_date ? toYmd(matched.join_date) : null
      };
    };

    // Group production entries by worker and filter by Block
    const normalizedFilterBlock = block && block !== 'All' ? String(block).trim().toLowerCase() : null;
    const workerMap = new Map();

    prodList.forEach(item => {
      const qty = Number(item.quantity) || 0;
      if (qty <= 0) return;

      const emp = resolveEmp(item.card_no);
      if (normalizedFilterBlock && emp.block.toLowerCase() !== normalizedFilterBlock) {
        return;
      }

      const workerKey = emp.employee_id ? `id_${emp.employee_id}` : `card_${emp.card_no}`;
      if (!workerMap.has(workerKey)) {
        workerMap.set(workerKey, {
          ...emp,
          section_name: emp.section_name !== '—' ? emp.section_name : (item.section?.name || '—'),
          items: []
        });
      }
      workerMap.get(workerKey).items.push(item);
    });

    const missingRatesSet = new Set();
    const missingRateDetails = [];

    const sortedWorkers = Array.from(workerMap.values()).sort((a, b) =>
      a.card_no.localeCompare(b.card_no, undefined, { numeric: true, sensitivity: 'base' })
    );

    const workers = sortedWorkers.map(worker => {
      const groupedMap = new Map();

      worker.items.forEach(item => {
        const key = `${item.section_id}-${item.style_id}-${item.process_id}-${item.color_id}`;
        const pr = pieceRates.find(r =>
          r.section_id === item.section_id &&
          r.style_id === item.style_id &&
          r.process_id === item.process_id &&
          r.color_id === item.color_id
        );
        const rate = (pr && pr.rate !== null && pr.rate !== undefined && !isNaN(Number(pr.rate)))
          ? Number(pr.rate)
          : 0;

        if (!pr || rate === 0) {
          if (!missingRatesSet.has(key)) {
            missingRatesSet.add(key);
            missingRateDetails.push({
              style_no: item.style?.style_no || '—',
              process_name: item.process?.process_name || '—',
              color_name: item.color?.color_name || '—'
            });
          }
        }

        if (!groupedMap.has(key)) {
          groupedMap.set(key, {
            styleNo: item.style?.style_no || '—',
            processName: item.process?.process_name || '—',
            colorName: item.color?.color_name || '—',
            rate,
            totalPcs: 0
          });
        }
        groupedMap.get(key).totalPcs += Number(item.quantity) || 0;
      });

      let totalPcs = 0;
      let prodWage = 0;
      const breakdown = Array.from(groupedMap.values()).map(g => {
        const totalPcsRounded = Number(g.totalPcs.toFixed(2));
        const amount = Number((totalPcsRounded * g.rate).toFixed(2));
        totalPcs += totalPcsRounded;
        prodWage += amount;
        return {
          ...g,
          totalPcs: totalPcsRounded,
          amount
        };
      });

      totalPcs = Number(totalPcs.toFixed(2));
      prodWage = Math.round(prodWage);

      return {
        employee_id: worker.employee_id,
        card_no: worker.card_no,
        employee_name: worker.employee_name,
        designation: worker.designation,
        section_name: worker.section_name,
        block: worker.block,
        join_date: worker.join_date,
        total_pcs: totalPcs,
        prod_wage: prodWage,
        attendance_days: 0,
        attn_bonus: 0,
        prod_bonus: 0,
        no_work: 0,
        min_wages_adj: 0,
        deduction: 0,
        gross_pay: prodWage,
        net_pay: prodWage,
        breakdown
      };
    });

    // Check if an identical batch was already processed
    const secIdNum = (section_id && section_id !== 'All') ? parseInt(section_id) : null;
    const blockVal = block && block !== 'All' ? String(block).trim() : 'All';
    const existingRows = secIdNum
      ? await prisma.$queryRaw`
          SELECT id, processed_date, status, total_workers, total_net_pay
          FROM salary_processes
          WHERE section_id = ${secIdNum} AND block = ${blockVal}
            AND from_date = ${from_date} AND to_date = ${to_date}
          ORDER BY id DESC LIMIT 1
        `
      : await prisma.$queryRaw`
          SELECT id, processed_date, status, total_workers, total_net_pay
          FROM salary_processes
          WHERE section_id IS NULL AND block = ${blockVal}
            AND from_date = ${from_date} AND to_date = ${to_date}
          ORDER BY id DESC LIMIT 1
        `;

    const existingBatch = Array.isArray(existingRows) && existingRows.length > 0
      ? {
          id: Number(existingRows[0].id),
          status: existingRows[0].status,
          total_workers: Number(existingRows[0].total_workers),
          total_net_pay: Number(existingRows[0].total_net_pay),
          processed_date: existingRows[0].processed_date
        }
      : null;

    const selectedSecObj = secIdNum ? sections.find(s => s.id === secIdNum) : null;
    const sectionName = selectedSecObj ? selectedSecObj.name : 'All Sections';

    const totals = workers.reduce((acc, w) => {
      acc.total_pcs += w.total_pcs;
      acc.total_prod_wage += w.prod_wage;
      acc.total_gross_pay += w.gross_pay;
      acc.total_net_pay += w.net_pay;
      return acc;
    }, { total_pcs: 0, total_prod_wage: 0, total_gross_pay: 0, total_net_pay: 0 });

    res.json({
      section_id: secIdNum,
      section_name: sectionName,
      block: blockVal,
      from_date,
      to_date,
      salary_year: targetYear,
      salary_month: targetMonth,
      total_workers: workers.length,
      total_pcs: Number(totals.total_pcs.toFixed(2)),
      total_prod_wage: Math.round(totals.total_prod_wage),
      total_gross_pay: Number(totals.total_gross_pay.toFixed(2)),
      total_net_pay: Number(totals.total_net_pay.toFixed(2)),
      missing_rate_count: missingRateDetails.length,
      missing_rate_details: missingRateDetails,
      existing_batch: existingBatch,
      workers
    });
  } catch (err) {
    console.error('Error previewing salary:', err);
    res.status(500).json({ message: 'স্যালারী প্রিভিউ করতে সমস্যা হয়েছে: ' + err.message });
  }
};

/**
 * Process and permanently save a Salary Batch + Worker Salary Details to MySQL.
 */
exports.processAndSaveSalary = async (req, res) => {
  try {
    await ensureSalarySchema();
    const {
      section_id,
      section_name,
      block = 'All',
      from_date,
      to_date,
      salary_year,
      salary_month,
      remarks,
      replace_batch_id,
      workers
    } = req.body;
    const userId = req.user ? req.user.id : null;

    if (!from_date || !to_date || !Array.isArray(workers) || workers.length === 0) {
      return res.status(400).json({ message: 'প্রসেস করার জন্য কমপক্ষে ১ জন ওয়ার্কারের ডাটা ও তারিখ প্রয়োজন!' });
    }

    const secIdNum = (section_id && section_id !== 'All') ? parseInt(section_id) : null;
    let resolvedSecName = section_name || 'All Sections';
    if (secIdNum && !section_name) {
      const sec = await prisma.section.findUnique({ where: { id: secIdNum } });
      if (sec) resolvedSecName = sec.name;
    }

    const parsedYear = parseInt(salary_year) || parseYearMonthFromDateStr(from_date).year;
    const parsedMonth = parseInt(salary_month) || parseYearMonthFromDateStr(from_date).month;
    const blockVal = block && block !== 'All' ? String(block).trim() : 'All';

    // Recompute server-side totals cleanly
    let totalPcs = 0;
    let totalProdWage = 0;
    let totalGrossPay = 0;
    let totalNetPay = 0;

    const preparedWorkers = workers.map(w => {
      const wTotalPcs = Number(Number(w.total_pcs || 0).toFixed(2));
      const wProdWage = Math.round(Number(w.prod_wage || 0));
      const wAttDays = parseInt(w.attendance_days) || 0;
      const wAttnBonus = Number(Number(w.attn_bonus || 0).toFixed(2));
      const wProdBonus = Number(Number(w.prod_bonus || 0).toFixed(2));
      const wNoWork = Number(Number(w.no_work || 0).toFixed(2));
      const wMinAdj = Number(Number(w.min_wages_adj || 0).toFixed(2));
      const wDeduction = Number(Number(w.deduction || 0).toFixed(2));
      const wGross = Number((wProdWage + wAttnBonus + wProdBonus + wNoWork + wMinAdj).toFixed(2));
      const wNet = Number(Math.max(0, wGross - wDeduction).toFixed(2));

      totalPcs += wTotalPcs;
      totalProdWage += wProdWage;
      totalGrossPay += wGross;
      totalNetPay += wNet;

      return {
        employee_id: w.employee_id ? parseInt(w.employee_id) : null,
        card_no: String(w.card_no || '—').trim(),
        employee_name: String(w.employee_name || 'Worker').trim(),
        designation: w.designation ? String(w.designation).trim() : '—',
        section_name: w.section_name ? String(w.section_name).trim() : resolvedSecName,
        block: normalizeBlock(w.block),
        join_date: w.join_date ? toYmd(w.join_date) : null,
        total_pcs: wTotalPcs,
        prod_wage: wProdWage,
        attendance_days: wAttDays,
        attn_bonus: wAttnBonus,
        prod_bonus: wProdBonus,
        no_work: wNoWork,
        min_wages_adj: wMinAdj,
        deduction: wDeduction,
        gross_pay: wGross,
        net_pay: wNet,
        breakdown_json: JSON.stringify(Array.isArray(w.breakdown) ? w.breakdown : [])
      };
    });

    totalPcs = Number(totalPcs.toFixed(2));
    totalProdWage = Math.round(totalProdWage);
    totalGrossPay = Number(totalGrossPay.toFixed(2));
    totalNetPay = Number(totalNetPay.toFixed(2));

    const monthEn = MONTH_NAMES_EN[parsedMonth - 1] || String(parsedMonth);
    const defaultRemarks = `Production-${monthEn}-${String(parsedYear).slice(-2)}`;
    const finalRemarks = (remarks && String(remarks).trim()) ? String(remarks).trim() : defaultRemarks;

    if (replace_batch_id) {
      await prisma.$executeRaw`DELETE FROM salary_processes WHERE id = ${parseInt(replace_batch_id)}`;
    }

    await prisma.$executeRaw`
      INSERT INTO salary_processes (
        section_id, section_name, block, from_date, to_date,
        salary_year, salary_month, total_workers, total_pcs,
        total_prod_wage, total_gross_pay, total_net_pay,
        status, remarks, processed_by, processed_date
      ) VALUES (
        ${secIdNum}, ${resolvedSecName}, ${blockVal}, ${from_date}, ${to_date},
        ${parsedYear}, ${parsedMonth}, ${preparedWorkers.length}, ${totalPcs},
        ${totalProdWage}, ${totalGrossPay}, ${totalNetPay},
        'Processed', ${finalRemarks}, ${userId}, NOW()
      )
    `;

    const idRows = await prisma.$queryRawUnsafe(`SELECT LAST_INSERT_ID() AS id`);
    const batchId = Number(idRows[0].id);

    for (const w of preparedWorkers) {
      await prisma.$executeRaw`
        INSERT INTO salary_details (
          salary_process_id, employee_id, card_no, employee_name, designation,
          section_name, block, join_date, total_pcs, prod_wage,
          attendance_days, attn_bonus, prod_bonus, no_work, min_wages_adj,
          deduction, gross_pay, net_pay, breakdown_json
        ) VALUES (
          ${batchId}, ${w.employee_id}, ${w.card_no}, ${w.employee_name}, ${w.designation},
          ${w.section_name}, ${w.block}, ${w.join_date}, ${w.total_pcs}, ${w.prod_wage},
          ${w.attendance_days}, ${w.attn_bonus}, ${w.prod_bonus}, ${w.no_work}, ${w.min_wages_adj},
          ${w.deduction}, ${w.gross_pay}, ${w.net_pay}, ${w.breakdown_json}
        )
      `;
    }

    res.status(201).json({
      id: batchId,
      message: `${resolvedSecName} (${blockVal}) এর ${preparedWorkers.length} জন ওয়ার্কারের স্যালারী সফলভাবে প্রসেস ও সংরক্ষণ করা হয়েছে!`
    });
  } catch (err) {
    console.error('Error saving processed salary:', err);
    res.status(500).json({ message: 'স্যালারী সংরক্ষণ করতে সমস্যা হয়েছে: ' + err.message });
  }
};

/**
 * List all processed salary batches.
 */
exports.getBatches = async (req, res) => {
  try {
    await ensureSalarySchema();
    const [batches, users] = await Promise.all([
      prisma.$queryRawUnsafe(`SELECT * FROM salary_processes ORDER BY id DESC`),
      prisma.user.findMany({ select: { id: true, name: true, username: true } })
    ]);

    const userMap = new Map(users.map(u => [u.id, u.name || u.username]));

    const formatted = (Array.isArray(batches) ? batches : []).map(b => ({
      id: Number(b.id),
      section_id: b.section_id !== null ? Number(b.section_id) : null,
      section_name: b.section_name,
      block: b.block || 'All',
      from_date: toYmd(b.from_date),
      to_date: toYmd(b.to_date),
      salary_year: Number(b.salary_year),
      salary_month: Number(b.salary_month),
      total_workers: Number(b.total_workers),
      total_pcs: Number(b.total_pcs),
      total_prod_wage: Number(b.total_prod_wage),
      total_gross_pay: Number(b.total_gross_pay),
      total_net_pay: Number(b.total_net_pay),
      status: b.status || 'Processed',
      remarks: b.remarks || '',
      processed_by: b.processed_by !== null ? Number(b.processed_by) : null,
      processed_by_name: b.processed_by ? (userMap.get(Number(b.processed_by)) || `User #${b.processed_by}`) : '—',
      processed_date: b.processed_date
    }));

    res.json(formatted);
  } catch (err) {
    console.error('Error listing salary batches:', err);
    res.status(500).json({ message: err.message });
  }
};

const fetchBatchWithDetails = async (batchId) => {
  await ensureSalarySchema();
  const id = parseInt(batchId);
  const batches = await prisma.$queryRaw`SELECT * FROM salary_processes WHERE id = ${id} LIMIT 1`;
  if (!Array.isArray(batches) || batches.length === 0) return null;

  const b = batches[0];
  const detailRows = await prisma.$queryRaw`
    SELECT * FROM salary_details WHERE salary_process_id = ${id} ORDER BY id ASC
  `;

  const details = (Array.isArray(detailRows) ? detailRows : []).map(d => {
    let breakdown = [];
    try {
      breakdown = d.breakdown_json ? JSON.parse(d.breakdown_json) : [];
    } catch (_) {
      breakdown = [];
    }
    return {
      id: Number(d.id),
      salary_process_id: Number(d.salary_process_id),
      employee_id: d.employee_id !== null ? Number(d.employee_id) : null,
      card_no: d.card_no,
      employee_name: d.employee_name,
      designation: d.designation || '—',
      section_name: d.section_name || b.section_name,
      block: d.block || 'Nil',
      join_date: d.join_date ? toYmd(d.join_date) : null,
      total_pcs: Number(d.total_pcs),
      prod_wage: Number(d.prod_wage),
      attendance_days: Number(d.attendance_days),
      attn_bonus: Number(d.attn_bonus),
      prod_bonus: Number(d.prod_bonus),
      no_work: Number(d.no_work),
      min_wages_adj: Number(d.min_wages_adj),
      deduction: Number(d.deduction),
      gross_pay: Number(d.gross_pay),
      net_pay: Number(d.net_pay),
      breakdown
    };
  });

  return {
    id: Number(b.id),
    section_id: b.section_id !== null ? Number(b.section_id) : null,
    section_name: b.section_name,
    block: b.block || 'All',
    from_date: toYmd(b.from_date),
    to_date: toYmd(b.to_date),
    salary_year: Number(b.salary_year),
    salary_month: Number(b.salary_month),
    total_workers: Number(b.total_workers),
    total_pcs: Number(b.total_pcs),
    total_prod_wage: Number(b.total_prod_wage),
    total_gross_pay: Number(b.total_gross_pay),
    total_net_pay: Number(b.total_net_pay),
    status: b.status || 'Processed',
    remarks: b.remarks || '',
    processed_by: b.processed_by !== null ? Number(b.processed_by) : null,
    processed_date: b.processed_date,
    details
  };
};

exports.getBatchById = async (req, res) => {
  try {
    const batch = await fetchBatchWithDetails(req.params.id);
    if (!batch) {
      return res.status(404).json({ message: 'স্যালারী শিট পাওয়া যায়নি!' });
    }
    res.json(batch);
  } catch (err) {
    console.error('Error fetching salary batch details:', err);
    res.status(500).json({ message: err.message });
  }
};

exports.updateBatch = async (req, res) => {
  try {
    await ensureSalarySchema();
    const id = parseInt(req.params.id);
    const { status, remarks, details } = req.body;

    const existing = await fetchBatchWithDetails(id);
    if (!existing) {
      return res.status(404).json({ message: 'স্যালারী শিট পাওয়া যায়নি!' });
    }

    if (Array.isArray(details) && details.length > 0) {
      let totalProdWage = 0;
      let totalGross = 0;
      let totalNet = 0;

      for (const d of details) {
        const current = existing.details.find(item => item.id === parseInt(d.id));
        if (!current) continue;

        const attDays = parseInt(d.attendance_days) || 0;
        const attnBonus = Number(Number(d.attn_bonus || 0).toFixed(2));
        const prodBonus = Number(Number(d.prod_bonus || 0).toFixed(2));
        const noWork = Number(Number(d.no_work || 0).toFixed(2));
        const minAdj = Number(Number(d.min_wages_adj || 0).toFixed(2));
        const deduction = Number(Number(d.deduction || 0).toFixed(2));
        const roundedProdWage = Math.round(Number(current.prod_wage || 0));
        const gross = Number((roundedProdWage + attnBonus + prodBonus + noWork + minAdj).toFixed(2));
        const net = Number(Math.max(0, gross - deduction).toFixed(2));

        totalProdWage += roundedProdWage;
        totalGross += gross;
        totalNet += net;

        await prisma.$executeRaw`
          UPDATE salary_details
          SET prod_wage = ${roundedProdWage},
              attendance_days = ${attDays},
              attn_bonus = ${attnBonus},
              prod_bonus = ${prodBonus},
              no_work = ${noWork},
              min_wages_adj = ${minAdj},
              deduction = ${deduction},
              gross_pay = ${gross},
              net_pay = ${net}
          WHERE id = ${current.id} AND salary_process_id = ${id}
        `;
      }

      await prisma.$executeRaw`
        UPDATE salary_processes
        SET total_prod_wage = ${Math.round(totalProdWage)},
            total_gross_pay = ${Number(totalGross.toFixed(2))},
            total_net_pay = ${Number(totalNet.toFixed(2))},
            status = ${status || existing.status},
            remarks = ${remarks !== undefined ? remarks : existing.remarks}
        WHERE id = ${id}
      `;
    } else if (status || remarks !== undefined) {
      await prisma.$executeRaw`
        UPDATE salary_processes
        SET status = ${status || existing.status},
            remarks = ${remarks !== undefined ? remarks : existing.remarks}
        WHERE id = ${id}
      `;
    }

    const updated = await fetchBatchWithDetails(id);
    res.json({ message: 'স্যালারী শিট সফলভাবে আপডেট হয়েছে!', batch: updated });
  } catch (err) {
    console.error('Error updating salary batch:', err);
    res.status(500).json({ message: err.message });
  }
};

exports.deleteBatch = async (req, res) => {
  try {
    await ensureSalarySchema();
    const id = parseInt(req.params.id);
    await prisma.$executeRaw`DELETE FROM salary_processes WHERE id = ${id}`;
    res.json({ message: 'স্যালারী শিট ডিলিট করা হয়েছে!' });
  } catch (err) {
    console.error('Error deleting salary batch:', err);
    res.status(500).json({ message: err.message });
  }
};

/**
 * Printable / PDF Official Landscape Section & Block Salary Sheet
 */
exports.generateBatchSalarySheetPdf = async (req, res) => {
  try {
    const batch = await fetchBatchWithDetails(req.params.id);
    if (!batch) {
      return res.status(404).send('<h3>Salary Sheet not found</h3>');
    }

    const companyProfile = await prisma.companyProfile.findFirst();
    const companyName = companyProfile?.company_name || 'Best Wool Sweaters Ltd. (Ext. & Warehouse)';
    const companyAddress = companyProfile?.address || 'Surabari, Kashimpur, Gazipur.';
    const monthName = MONTH_NAMES_EN[batch.salary_month - 1] || batch.salary_month;

    const sumTotals = batch.details.reduce((acc, d) => {
      acc.pcs += d.total_pcs;
      acc.prodWage += d.prod_wage;
      acc.attnBonus += d.attn_bonus;
      acc.prodBonus += d.prod_bonus;
      acc.noWork += d.no_work;
      acc.minAdj += d.min_wages_adj;
      acc.gross += d.gross_pay;
      acc.deduction += d.deduction;
      acc.net += d.net_pay;
      return acc;
    }, { pcs: 0, prodWage: 0, attnBonus: 0, prodBonus: 0, noWork: 0, minAdj: 0, gross: 0, deduction: 0, net: 0 });

    const rowsHtml = batch.details.map((d, idx) => `
      <tr>
        <td class="c">${idx + 1}</td>
        <td class="c bold">${d.card_no}</td>
        <td class="l bold">${d.employee_name}</td>
        <td class="l">${d.designation || '—'}</td>
        <td class="c">${d.block || 'Nil'}</td>
        <td class="c">${d.join_date ? new Date(d.join_date).toLocaleDateString('en-GB') : '—'}</td>
        <td class="c">${d.attendance_days}</td>
        <td class="r">${d.total_pcs.toFixed(2)}</td>
        <td class="r bold">${Math.round(d.prod_wage)}</td>
        <td class="r">${d.attn_bonus.toFixed(2)}</td>
        <td class="r">${d.prod_bonus.toFixed(2)}</td>
        <td class="r">${d.no_work.toFixed(2)}</td>
        <td class="r">${d.min_wages_adj.toFixed(2)}</td>
        <td class="r bold">${d.gross_pay.toFixed(2)}</td>
        <td class="r">${d.deduction.toFixed(2)}</td>
        <td class="r bold">${d.net_pay.toFixed(0)}</td>
        <td class="c" style="min-width: 70px;"></td>
      </tr>
    `).join('');

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>SALARY SHEET - ${batch.section_name} (${batch.block})</title>
        <style>
          @page { size: A4 landscape; margin: 10mm; }
          * { box-sizing: border-box; }
          body { font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; margin: 0; padding: 8px; }
          .header { text-align: center; margin-bottom: 8px; }
          .company-name { font-size: 15pt; font-weight: bold; }
          .company-address { font-size: 8.5pt; margin-bottom: 6px; }
          .title-box { display: inline-block; border: 1.5px solid #000; padding: 4px 18px; font-size: 11pt; font-weight: bold; letter-spacing: 0.5px; margin-bottom: 6px; }
          .meta-bar { display: flex; justify-content: space-between; font-size: 8.5pt; font-weight: bold; border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 5px 4px; margin-bottom: 8px; background: #f8fafc; }
          table { width: 100%; border-collapse: collapse; font-size: 7.5pt; }
          th, td { border: 1px solid #000; padding: 4px 5px; }
          th { background: #e2e8f0; text-align: center; font-weight: bold; text-transform: uppercase; font-size: 7pt; }
          .c { text-align: center; }
          .l { text-align: left; }
          .r { text-align: right; }
          .bold { font-weight: bold; }
          .total-row td { background: #f1f5f9; font-weight: bold; font-size: 8pt; }
          .signatures { display: flex; justify-content: space-between; margin-top: 42px; padding: 0 12px; }
          .sig-box { border-top: 1px solid #000; width: 130px; text-align: center; font-size: 8pt; font-weight: bold; padding-top: 4px; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="company-name">${companyName}</div>
          <div class="company-address">${companyAddress}</div>
          <div class="title-box">WORKER PRODUCTION SALARY SHEET</div>
        </div>

        <div class="meta-bar">
          <span>SECTION: ${batch.section_name}</span>
          <span>BLOCK: ${batch.block}</span>
          <span>PERIOD: ${new Date(batch.from_date).toLocaleDateString('en-GB')} TO ${new Date(batch.to_date).toLocaleDateString('en-GB')}</span>
          <span>MONTH: ${monthName} ${batch.salary_year}</span>
          <span>STATUS: ${batch.status.toUpperCase()}</span>
        </div>

        <table>
          <thead>
            <tr>
              <th>SL</th>
              <th>CARD NO</th>
              <th>WORKER NAME</th>
              <th>DESIGNATION</th>
              <th>BLOCK</th>
              <th>JOIN DATE</th>
              <th>ATT.</th>
              <th>TOTAL PCS</th>
              <th>PROD. WAGE</th>
              <th>ATTN. BONUS</th>
              <th>PROD. BONUS</th>
              <th>NO WORK</th>
              <th>MIN. ADJ</th>
              <th>GROSS PAY</th>
              <th>DEDUCT</th>
              <th>NET PAY (BDT)</th>
              <th>SIGNATURE</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            <tr class="total-row">
              <td colspan="7" class="r">GRAND TOTAL (${batch.details.length} WORKERS) :</td>
              <td class="r">${sumTotals.pcs.toFixed(2)}</td>
              <td class="r">${Math.round(sumTotals.prodWage)}</td>
              <td class="r">${sumTotals.attnBonus.toFixed(2)}</td>
              <td class="r">${sumTotals.prodBonus.toFixed(2)}</td>
              <td class="r">${sumTotals.noWork.toFixed(2)}</td>
              <td class="r">${sumTotals.minAdj.toFixed(2)}</td>
              <td class="r">${sumTotals.gross.toFixed(2)}</td>
              <td class="r">${sumTotals.deduction.toFixed(2)}</td>
              <td class="r">${sumTotals.net.toFixed(0)}</td>
              <td></td>
            </tr>
          </tbody>
        </table>

        <div class="signatures">
          <div class="sig-box">Prepared By</div>
          <div class="sig-box">Checked By</div>
          <div class="sig-box">Prod. Manager</div>
          <div class="sig-box">Accounts</div>
          <div class="sig-box">Authorized By</div>
        </div>
      </body>
      </html>
    `;

    return renderPdfOrHtmlFallback(req, res, htmlContent, `salary_sheet_${batch.id}.pdf`, { landscape: true });
  } catch (err) {
    console.error('Error generating batch salary sheet PDF:', err);
    res.status(500).send('Failed to generate salary sheet: ' + err.message);
  }
};

/**
 * Printable / PDF Individual Worker Production Wages Slips (with Block & Bonuses from processed batch)
 */
exports.generateBatchPayslipsPdf = async (req, res) => {
  try {
    const batch = await fetchBatchWithDetails(req.params.id);
    if (!batch) {
      return res.status(404).send('<h3>Salary Sheet not found</h3>');
    }

    const companyProfile = await prisma.companyProfile.findFirst();
    const companyName = companyProfile?.company_name || 'Best Wool Sweaters Ltd. (Ext. & Warehouse)';
    const companyAddress = companyProfile?.address || 'Surabari, Kashimpur, Gazipur.';
    const monthStr = `${MONTH_NAMES_EN[batch.salary_month - 1] || batch.salary_month} ${batch.salary_year}`;

    const sheetsHtml = batch.details.map((worker, pageIdx) => {
      const rowsHtml = (worker.breakdown && worker.breakdown.length > 0)
        ? worker.breakdown.map(item => `
            <tr>
              <td style="border: 1px solid #000; padding: 3px 5px; font-weight: bold; font-size: 7pt;">${item.styleNo}</td>
              <td style="border: 1px solid #000; padding: 3px 5px; font-size: 7pt;">${item.processName}</td>
              <td style="border: 1px solid #000; padding: 3px 5px; font-size: 7pt;">${item.colorName}</td>
              <td style="border: 1px solid #000; padding: 3px 5px; text-align: right; font-size: 7pt;">${Number(item.totalPcs).toFixed(2)}</td>
              <td style="border: 1px solid #000; padding: 3px 5px; text-align: right; font-size: 7pt;">${Number(item.rate).toFixed(2)}</td>
              <td style="border: 1px solid #000; padding: 3px 5px; text-align: right; font-size: 7pt; font-weight: bold;">${Number(item.amount).toFixed(2)}</td>
            </tr>
          `).join('')
        : `<tr><td colspan="6" style="border: 1px solid #000; padding: 10px; text-align: center; font-size: 8pt;">No breakdown items</td></tr>`;

      return `
        <div class="sheet-page">
          <div class="sheet-main">
            <div class="header">
              <div class="company-name">${companyName}</div>
              <div class="company-address">${companyAddress}</div>
              <div class="sheet-title-box">PRODUCTION WAGES SHEET</div>
            </div>
            <div class="double-divider"></div>
            <table class="meta-table">
              <tr>
                <td style="width: 50%;"><span class="field-label">CARD NO. :</span> <span class="field-value">${worker.card_no}</span></td>
                <td style="width: 50%;"><span class="field-label">DESIGNATION :</span> <span class="field-value">${worker.designation || '—'}</span></td>
              </tr>
              <tr>
                <td><span class="field-label">NAME :</span> <span class="field-value">${worker.employee_name}</span></td>
                <td><span class="field-label">MONTH :</span> <span class="field-value">${monthStr}</span></td>
              </tr>
              <tr>
                <td><span class="field-label">SECTION :</span> <span class="field-value">${worker.section_name || batch.section_name}</span> &nbsp; <span class="field-label">BLOCK :</span> <span class="field-value">${worker.block || batch.block}</span></td>
                <td><span class="field-label">ATTENDANCE :</span> <span class="field-value">${worker.attendance_days || 0} Days</span></td>
              </tr>
            </table>

            <table class="data-table">
              <thead>
                <tr>
                  <th style="width: 27%; text-align: left;">STYLE</th>
                  <th style="width: 28%; text-align: left;">TYPE</th>
                  <th style="width: 20%; text-align: left;">COLOR</th>
                  <th style="width: 8%; text-align: right;">NO. OF PCS</th>
                  <th style="width: 7%; text-align: right;">RATE</th>
                  <th style="width: 10%; text-align: right;">AMOUNT</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
                <tr class="total-row">
                  <td colspan="3" style="text-align: right; padding: 4px;">Total :</td>
                  <td style="text-align: right; padding: 4px;">${worker.total_pcs.toFixed(2)} pcs</td>
                  <td></td>
                  <td style="text-align: right; padding: 4px;">${Math.round(worker.prod_wage)}</td>
                </tr>
              </tbody>
            </table>

            <table class="summary-calc-table">
              <tr>
                <td style="width: 15%;">PROD. WAGE</td>
                <td style="width: 18%; text-align: center;">${Math.round(worker.prod_wage)}</td>
                <td style="width: 17%;">ATTN. BONUS</td>
                <td style="width: 17%; text-align: center;">${worker.attn_bonus.toFixed(2)}</td>
                <td style="width: 16%;">PRODN. BONUS</td>
                <td style="width: 17%; text-align: center;">${worker.prod_bonus.toFixed(2)}</td>
              </tr>
              <tr>
                <td>NO. WORK</td>
                <td style="text-align: center;">${worker.no_work.toFixed(2)}</td>
                <td>MIN. WAGES ADJ.</td>
                <td style="text-align: center;">${worker.min_wages_adj.toFixed(2)}</td>
                <td>GROSS / NET PAY</td>
                <td style="text-align: center; font-weight: bold;">${worker.net_pay.toFixed(0)}</td>
              </tr>
            </table>

            <div class="worker-sign-box">
              <div class="worker-sign">Worker Signature</div>
            </div>
          </div>

          <div class="footer-wrapper">
            <div class="footer-signs">
              <div class="sign-line">Checked By</div>
              <div class="sign-line">Prod. Manager</div>
              <div class="page-num">Page ${pageIdx + 1} of ${batch.details.length}</div>
              <div class="sign-line">AC Signature</div>
              <div class="sign-line">Authorized By</div>
            </div>
          </div>
        </div>
      `;
    }).join('\n');

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>WORKER PAYSLIPS - ${batch.section_name} (${batch.block})</title>
        <style>
          @page { size: A4 portrait; margin: 12mm; }
          * { box-sizing: border-box; }
          body { font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; margin: 0; padding: 0; }
          .sheet-page { page-break-after: always; break-after: page; display: flex; flex-direction: column; justify-content: space-between; min-height: 265mm; }
          .sheet-page:last-child { page-break-after: avoid; break-after: avoid; }
          .sheet-main { flex: 1 0 auto; }
          .header { text-align: center; margin-bottom: 6px; }
          .company-name { font-size: 13pt; font-weight: bold; }
          .company-address { font-size: 8.5pt; margin-bottom: 8px; }
          .sheet-title-box { display: inline-block; border: 1.5px solid #000; padding: 3px 16px; font-size: 10pt; font-weight: bold; }
          .double-divider { border-top: 2px solid #000; border-bottom: 1px solid #000; height: 4px; margin: 6px 0 8px; }
          .meta-table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 8pt; }
          .meta-table td { padding: 2px 4px; }
          .field-label { font-weight: bold; }
          .data-table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
          .data-table th { border: 1px solid #000; padding: 4px 5px; font-size: 7.5pt; background: #f1f5f9; }
          .total-row td { border: 1px solid #000; font-weight: bold; font-size: 7.5pt; background: #f8fafc; }
          .summary-calc-table { width: 100%; border-collapse: collapse; font-size: 7.5pt; margin-top: 8px; }
          .summary-calc-table td { border: 1px solid #000; padding: 4px 6px; font-weight: bold; }
          .worker-sign-box { width: 100%; display: flex; justify-content: flex-end; margin-top: 55px; margin-bottom: 12px; }
          .worker-sign { text-align: center; font-size: 8.5pt; border-top: 1px solid #000; width: 150px; padding-top: 4px; }
          .footer-wrapper { margin-top: auto; padding-top: 12px; width: 100%; }
          .footer-signs { display: flex; justify-content: space-between; align-items: flex-end; font-size: 8pt; font-weight: bold; }
          .sign-line { border-top: 1px solid #000; width: 105px; text-align: center; padding-top: 3px; }
        </style>
      </head>
      <body>${sheetsHtml}</body>
      </html>
    `;

    return renderPdfOrHtmlFallback(req, res, htmlContent, `payslips_${batch.id}.pdf`, { landscape: false });
  } catch (err) {
    console.error('Error generating batch payslips PDF:', err);
    res.status(500).send('Failed to generate payslips: ' + err.message);
  }
};

/**
 * Export processed Salary Batch as Excel (.xlsx)
 */
exports.exportBatchExcel = async (req, res) => {
  try {
    const batch = await fetchBatchWithDetails(req.params.id);
    if (!batch) {
      return res.status(404).json({ message: 'স্যালারী শিট পাওয়া যায়নি!' });
    }

    const format = req.query.format || 'sheet';
    const monthPadded = String(batch.salary_month).padStart(2, '0');
    const safeSec = batch.section_name.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Section';
    const safeBlk = batch.block.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'All';

    let xlsxBuffer;
    let filename;

    if (format === 'payroll') {
      const monthEn = MONTH_NAMES_EN[batch.salary_month - 1] || String(batch.salary_month);
      const remarks = batch.remarks || `Production-${monthEn}-${String(batch.salary_year).slice(-2)}`;
      xlsxBuffer = buildSingleSheetXlsx({
        sheetName: 'Payroll Import',
        headers: ['Card No', 'Name', 'Amount', 'Salary Year', 'Salary Month', 'Remarks'],
        rows: batch.details.map(d => [
          String(d.card_no),
          String(d.employee_name),
          Number(d.net_pay.toFixed(2)),
          batch.salary_year,
          batch.salary_month,
          remarks
        ]),
        colWidths: [16, 30, 16, 14, 14, 28],
        cellStyles: [0, 0, 2, 3, 3, 0]
      });
      filename = `Payroll_Salary_${safeSec}_${safeBlk}_${batch.salary_year}_${monthPadded}.xlsx`;
    } else {
      xlsxBuffer = buildSingleSheetXlsx({
        sheetName: 'Salary Sheet',
        headers: [
          'SL', 'Card No', 'Name', 'Designation', 'Section', 'Block',
          'Attendance', 'Total Pcs', 'Prod Wage', 'Attn Bonus', 'Prod Bonus',
          'No Work', 'Min Adj', 'Gross Pay', 'Deduction', 'Net Pay'
        ],
        rows: batch.details.map((d, idx) => [
          idx + 1,
          String(d.card_no),
          String(d.employee_name),
          String(d.designation || '—'),
          String(d.section_name || batch.section_name),
          String(d.block || batch.block),
          d.attendance_days,
          d.total_pcs,
          Math.round(d.prod_wage),
          d.attn_bonus,
          d.prod_bonus,
          d.no_work,
          d.min_wages_adj,
          d.gross_pay,
          d.deduction,
          d.net_pay
        ]),
        colWidths: [8, 14, 26, 18, 22, 12, 12, 14, 14, 14, 14, 12, 12, 14, 12, 14],
        cellStyles: [3, 0, 0, 0, 0, 0, 3, 2, 3, 2, 2, 2, 2, 2, 2, 2]
      });
      filename = `Salary_Sheet_${safeSec}_${safeBlk}_${batch.salary_year}_${monthPadded}.xlsx`;
    }

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', xlsxBuffer.length);
    return res.end(xlsxBuffer);
  } catch (err) {
    console.error('Error exporting batch Excel:', err);
    return res.status(500).json({ message: err.message });
  }
};

/**
 * Compute Section-wise Salary Summary for a date range.
 * Uses processed salary batches within [startDate, endDate] when available,
 * and fills in any unprocessed sections directly from live Production × PieceRate.
 */
const computeSectionSalarySummary = async ({ startDate, endDate, section_id }) => {
  await ensureSalarySchema();

  const today = new Date();
  const defStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
  const defEnd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const fromStr = startDate || defStart;
  const toStr = endDate || defEnd;

  const filterSecId = (section_id && section_id !== 'All') ? parseInt(section_id) : null;
  const allSections = await prisma.section.findMany();
  const targetSecObj = filterSecId ? allSections.find(s => s.id === filterSecId) : null;

  // 1. Fetch processed salary details within date range
  const processedRows = await prisma.$queryRaw`
    SELECT sd.*, sp.section_id AS sp_section_id, sp.section_name AS sp_section_name, sp.block AS sp_block
    FROM salary_details sd
    INNER JOIN salary_processes sp ON sp.id = sd.salary_process_id
    WHERE sp.from_date >= ${fromStr} AND sp.to_date <= ${toStr}
    ORDER BY sd.id ASC
  `;

  const sectionMap = new Map();
  const processedSecNames = new Set();

  (Array.isArray(processedRows) ? processedRows : []).forEach(d => {
    const secName = (d.section_name && String(d.section_name).trim())
      ? String(d.section_name).trim()
      : String(d.sp_section_name || 'General').trim();

    if (targetSecObj && secName.toLowerCase() !== targetSecObj.name.toLowerCase()) {
      return;
    }

    processedSecNames.add(secName.toLowerCase());
    if (!sectionMap.has(secName)) {
      sectionMap.set(secName, {
        section_name: secName,
        source: 'Processed',
        cards: new Set(),
        blocks: new Set(),
        total_pcs: 0,
        prod_wage: 0,
        attn_bonus: 0,
        prod_bonus: 0,
        no_work: 0,
        min_wages_adj: 0,
        gross_pay: 0,
        deduction: 0,
        net_pay: 0
      });
    }

    const entry = sectionMap.get(secName);
    if (d.card_no) entry.cards.add(String(d.card_no));
    const blk = normalizeBlock(d.block || d.sp_block);
    if (blk && blk !== 'All') entry.blocks.add(blk);
    entry.total_pcs += Number(d.total_pcs) || 0;
    entry.prod_wage += Number(d.prod_wage) || 0;
    entry.attn_bonus += Number(d.attn_bonus) || 0;
    entry.prod_bonus += Number(d.prod_bonus) || 0;
    entry.no_work += Number(d.no_work) || 0;
    entry.min_wages_adj += Number(d.min_wages_adj) || 0;
    entry.gross_pay += Number(d.gross_pay) || 0;
    entry.deduction += Number(d.deduction) || 0;
    entry.net_pay += Number(d.net_pay) || 0;
  });

  // 2. Fallback / supplement with live Production × PieceRate for sections without processed batches
  const endOfRangeDate = new Date(`${toStr}T23:59:59.999Z`);
  const whereProd = {
    production_date: {
      gte: new Date(`${fromStr}T00:00:00.000Z`),
      lte: endOfRangeDate
    }
  };
  if (filterSecId) whereProd.section_id = filterSecId;

  const [prodList, allEmployees, empBlockRows, pieceRates] = await Promise.all([
    prisma.production.findMany({
      where: whereProd,
      include: { section: { select: { id: true, name: true } } }
    }),
    prisma.employee.findMany(),
    prisma.$queryRawUnsafe(`SELECT id, block FROM employees`),
    prisma.pieceRate.findMany({
      where: {
        effective_date: { lte: endOfRangeDate },
        ...(filterSecId ? { section_id: filterSecId } : {})
      },
      orderBy: [{ effective_date: 'desc' }, { id: 'desc' }]
    })
  ]);

  const blockMap = new Map(
    (Array.isArray(empBlockRows) ? empBlockRows : []).map(r => [Number(r.id), normalizeBlock(r.block)])
  );
  const empById = new Map();
  const empByCard = new Map();
  allEmployees.forEach(e => {
    const blk = blockMap.get(e.id) || normalizeBlock(e.block);
    empById.set(e.id, { ...e, block: blk });
    empByCard.set(String(e.card_no).toLowerCase(), { ...e, block: blk });
  });

  const liveGroupedBySec = new Map();
  prodList.forEach(item => {
    const qty = Number(item.quantity) || 0;
    if (qty <= 0) return;

    const secName = item.section?.name || 'General';
    if (processedSecNames.has(secName.toLowerCase())) return;

    const parsedId = parseInt(item.card_no);
    const matched = (!isNaN(parsedId) && empById.has(parsedId))
      ? empById.get(parsedId)
      : empByCard.get(String(item.card_no).toLowerCase());
    const cardKey = matched ? matched.card_no : String(item.card_no || '—');
    const empBlk = matched ? matched.block : 'Nil';

    if (!liveGroupedBySec.has(secName)) {
      liveGroupedBySec.set(secName, {
        cards: new Set(),
        blocks: new Set(),
        rateGroups: new Map()
      });
    }
    const secData = liveGroupedBySec.get(secName);
    secData.cards.add(cardKey);
    secData.blocks.add(empBlk);

    const rateKey = `${item.section_id}-${item.style_id}-${item.process_id}-${item.color_id}`;
    if (!secData.rateGroups.has(rateKey)) {
      const pr = pieceRates.find(r =>
        r.section_id === item.section_id &&
        r.style_id === item.style_id &&
        r.process_id === item.process_id &&
        r.color_id === item.color_id
      );
      const rate = (pr && pr.rate !== null && pr.rate !== undefined && !isNaN(Number(pr.rate)))
        ? Number(pr.rate)
        : 0;
      secData.rateGroups.set(rateKey, { totalPcs: 0, rate });
    }
    secData.rateGroups.get(rateKey).totalPcs += qty;
  });

  liveGroupedBySec.forEach((secData, secName) => {
    let totalPcs = 0;
    let totalWage = 0;
    secData.rateGroups.forEach(g => {
      totalPcs += g.totalPcs;
      totalWage += g.totalPcs * g.rate;
    });
    totalWage = Math.round(totalWage);
    sectionMap.set(secName, {
      section_name: secName,
      source: 'Live Production',
      cards: secData.cards,
      blocks: secData.blocks,
      total_pcs: totalPcs,
      prod_wage: totalWage,
      attn_bonus: 0,
      prod_bonus: 0,
      no_work: 0,
      min_wages_adj: 0,
      gross_pay: totalWage,
      deduction: 0,
      net_pay: totalWage
    });
  });

  const sections = Array.from(sectionMap.values())
    .map(s => ({
      section_name: s.section_name,
      source: s.source,
      total_workers: s.cards.size,
      blocks: Array.from(s.blocks).join(', ') || 'Nil',
      total_pcs: Number(s.total_pcs.toFixed(2)),
      prod_wage: Math.round(s.prod_wage),
      attn_bonus: Number(s.attn_bonus.toFixed(2)),
      prod_bonus: Number(s.prod_bonus.toFixed(2)),
      no_work: Number(s.no_work.toFixed(2)),
      min_wages_adj: Number(s.min_wages_adj.toFixed(2)),
      gross_pay: Number(s.gross_pay.toFixed(2)),
      deduction: Number(s.deduction.toFixed(2)),
      net_pay: Number(s.net_pay.toFixed(2))
    }))
    .sort((a, b) => a.section_name.localeCompare(b.section_name));

  const totals = sections.reduce((acc, s) => {
    acc.total_workers += s.total_workers;
    acc.total_pcs += s.total_pcs;
    acc.prod_wage += s.prod_wage;
    acc.attn_bonus += s.attn_bonus;
    acc.prod_bonus += s.prod_bonus;
    acc.no_work += s.no_work;
    acc.min_wages_adj += s.min_wages_adj;
    acc.gross_pay += s.gross_pay;
    acc.deduction += s.deduction;
    acc.net_pay += s.net_pay;
    return acc;
  }, {
    total_workers: 0,
    total_pcs: 0,
    prod_wage: 0,
    attn_bonus: 0,
    prod_bonus: 0,
    no_work: 0,
    min_wages_adj: 0,
    gross_pay: 0,
    deduction: 0,
    net_pay: 0
  });

  Object.keys(totals).forEach(k => {
    if (k !== 'total_workers') totals[k] = Number(totals[k].toFixed(2));
  });

  return {
    from_date: fromStr,
    to_date: toStr,
    section_filter: targetSecObj ? targetSecObj.name : 'All Sections',
    sections,
    totals
  };
};

exports.getSectionSalarySummary = async (req, res) => {
  try {
    const { startDate, endDate, from_date, to_date, section_id } = req.query;
    const summary = await computeSectionSalarySummary({
      startDate: startDate || from_date,
      endDate: endDate || to_date,
      section_id
    });
    res.json(summary);
  } catch (err) {
    console.error('Error computing section salary summary:', err);
    res.status(500).json({ message: err.message });
  }
};

exports.generateSectionSalarySummaryPdf = async (req, res) => {
  try {
    const { startDate, endDate, from_date, to_date, section_id } = req.query;
    const summary = await computeSectionSalarySummary({
      startDate: startDate || from_date,
      endDate: endDate || to_date,
      section_id
    });

    const companyProfile = await prisma.companyProfile.findFirst();
    const companyName = companyProfile?.company_name || 'Best Wool Sweaters Ltd. (Ext. & Warehouse)';
    const companyAddress = companyProfile?.address || 'Surabari, Kashimpur, Gazipur.';

    const rowsHtml = summary.sections.length > 0
      ? summary.sections.map((s, idx) => `
          <tr>
            <td class="c">${idx + 1}</td>
            <td class="l bold">${s.section_name}</td>
            <td class="c">${s.blocks}</td>
            <td class="c">${s.source === 'Processed' ? 'Processed' : 'Live Prod.'}</td>
            <td class="c bold">${s.total_workers}</td>
            <td class="r">${s.total_pcs.toFixed(2)}</td>
            <td class="r bold">${Math.round(s.prod_wage)}</td>
            <td class="r">${s.attn_bonus.toFixed(2)}</td>
            <td class="r">${s.prod_bonus.toFixed(2)}</td>
            <td class="r">${s.no_work.toFixed(2)}</td>
            <td class="r">${s.min_wages_adj.toFixed(2)}</td>
            <td class="r bold">${s.gross_pay.toFixed(2)}</td>
            <td class="r">${s.deduction.toFixed(2)}</td>
            <td class="r bold">${s.net_pay.toFixed(2)}</td>
          </tr>
        `).join('')
      : `<tr><td colspan="14" class="c" style="padding: 18px; color: #64748b;">নির্বাচিত তারিখে কোনো সেকশনের স্যালারী বা প্রোডাকশন ডাটা পাওয়া যায়নি</td></tr>`;

    const t = summary.totals;
    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>SECTION-WISE SALARY SUMMARY - ${summary.from_date} to ${summary.to_date}</title>
        <style>
          @page { size: A4 landscape; margin: 12mm; }
          * { box-sizing: border-box; }
          body { font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; margin: 0; padding: 10px; }
          .header { text-align: center; margin-bottom: 10px; }
          .company-name { font-size: 16pt; font-weight: bold; }
          .company-address { font-size: 9pt; margin-bottom: 8px; }
          .title-box { display: inline-block; border: 1.5px solid #000; padding: 4px 20px; font-size: 11.5pt; font-weight: bold; letter-spacing: 0.5px; }
          .meta-bar { display: flex; justify-content: space-between; font-size: 8.5pt; font-weight: bold; border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 5px 6px; margin: 8px 0 10px; background: #f8fafc; }
          table { width: 100%; border-collapse: collapse; font-size: 8pt; }
          th, td { border: 1px solid #000; padding: 5px 6px; }
          th { background: #e2e8f0; text-align: center; font-weight: bold; text-transform: uppercase; font-size: 7.5pt; }
          .c { text-align: center; }
          .l { text-align: left; }
          .r { text-align: right; }
          .bold { font-weight: bold; }
          .total-row td { background: #f1f5f9; font-weight: bold; font-size: 8.5pt; }
          .signatures { display: flex; justify-content: space-between; margin-top: 55px; padding: 0 14px; }
          .sig-box { border-top: 1px solid #000; width: 135px; text-align: center; font-size: 8.5pt; font-weight: bold; padding-top: 4px; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="company-name">${companyName}</div>
          <div class="company-address">${companyAddress}</div>
          <div class="title-box">SECTION-WISE SALARY SUMMARY REPORT</div>
        </div>

        <div class="meta-bar">
          <span>SECTION: ${summary.section_filter}</span>
          <span>PERIOD: ${new Date(summary.from_date).toLocaleDateString('en-GB')} TO ${new Date(summary.to_date).toLocaleDateString('en-GB')}</span>
          <span>TOTAL SECTIONS: ${summary.sections.length}</span>
          <span>PRINT DATE: ${new Date().toLocaleDateString('en-GB')}</span>
        </div>

        <table>
          <thead>
            <tr>
              <th>SL</th>
              <th>SECTION NAME</th>
              <th>BLOCKS</th>
              <th>DATA SOURCE</th>
              <th>WORKERS</th>
              <th>TOTAL PCS</th>
              <th>PROD. WAGE</th>
              <th>ATTN. BONUS</th>
              <th>PROD. BONUS</th>
              <th>NO WORK</th>
              <th>MIN. ADJ</th>
              <th>GROSS PAY</th>
              <th>DEDUCT</th>
              <th>NET SALARY (BDT)</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            <tr class="total-row">
              <td colspan="4" class="r">GRAND TOTAL (${summary.sections.length} SECTIONS) :</td>
              <td class="c">${t.total_workers}</td>
              <td class="r">${t.total_pcs.toFixed(2)}</td>
              <td class="r">${Math.round(t.prod_wage)}</td>
              <td class="r">${t.attn_bonus.toFixed(2)}</td>
              <td class="r">${t.prod_bonus.toFixed(2)}</td>
              <td class="r">${t.no_work.toFixed(2)}</td>
              <td class="r">${t.min_wages_adj.toFixed(2)}</td>
              <td class="r">${t.gross_pay.toFixed(2)}</td>
              <td class="r">${t.deduction.toFixed(2)}</td>
              <td class="r">${t.net_pay.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>

        <div class="signatures">
          <div class="sig-box">Prepared By</div>
          <div class="sig-box">Checked By</div>
          <div class="sig-box">Accounts</div>
          <div class="sig-box">Prod. Manager</div>
          <div class="sig-box">Authorized By</div>
        </div>
      </body>
      </html>
    `;

    return renderPdfOrHtmlFallback(req, res, htmlContent, `section_salary_summary_${summary.from_date}_to_${summary.to_date}.pdf`, { landscape: true });
  } catch (err) {
    console.error('Error generating section salary summary PDF:', err);
    res.status(500).send('Failed to generate section salary summary: ' + err.message);
  }
};

exports.exportSectionSalarySummaryExcel = async (req, res) => {
  try {
    const { startDate, endDate, from_date, to_date, section_id } = req.query;
    const summary = await computeSectionSalarySummary({
      startDate: startDate || from_date,
      endDate: endDate || to_date,
      section_id
    });

    if (summary.sections.length === 0) {
      return res.status(404).json({ message: 'নির্বাচিত তারিখে কোনো সেকশনের স্যালারী বা প্রোডাকশন ডাটা পাওয়া যায়নি!' });
    }

    const t = summary.totals;
    const rows = [
      ...summary.sections.map((s, idx) => [
        idx + 1,
        s.section_name,
        s.blocks,
        s.source,
        s.total_workers,
        s.total_pcs,
        s.prod_wage,
        s.attn_bonus,
        s.prod_bonus,
        s.no_work,
        s.min_wages_adj,
        s.gross_pay,
        s.deduction,
        s.net_pay
      ]),
      [
        '',
        'GRAND TOTAL',
        '',
        '',
        t.total_workers,
        t.total_pcs,
        t.prod_wage,
        t.attn_bonus,
        t.prod_bonus,
        t.no_work,
        t.min_wages_adj,
        t.gross_pay,
        t.deduction,
        t.net_pay
      ]
    ];

    const xlsxBuffer = buildSingleSheetXlsx({
      sheetName: 'Section Salary Summary',
      headers: [
        'SL', 'Section Name', 'Blocks', 'Source', 'Workers', 'Total Pcs',
        'Prod Wage', 'Attn Bonus', 'Prod Bonus', 'No Work', 'Min Adj',
        'Gross Pay', 'Deduction', 'Net Salary'
      ],
      rows,
      colWidths: [8, 26, 16, 16, 12, 14, 15, 14, 14, 12, 12, 15, 12, 16],
      cellStyles: [3, 0, 0, 0, 3, 2, 3, 2, 2, 2, 2, 2, 2, 2]
    });

    const filename = `Section_Salary_Summary_${summary.from_date}_to_${summary.to_date}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', xlsxBuffer.length);
    return res.end(xlsxBuffer);
  } catch (err) {
    console.error('Error exporting section salary summary Excel:', err);
    return res.status(500).json({ message: err.message });
  }
};
