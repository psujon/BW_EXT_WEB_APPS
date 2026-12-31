const { prisma } = require('../db');
const { ensurePieceRateIncrementSchema } = require('../services/ensurePieceRateIncrementSchema');

const toYmd = (val) => {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString().split('T')[0];
  const s = String(val);
  return s.includes('T') ? s.split('T')[0] : s.slice(0, 10);
};

const getMonthBoundsFromYmd = (dateStr) => {
  const clean = toYmd(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const [y, m] = clean.split('-').map(Number);
  return {
    year: y,
    month: m - 1,
    dateObj: new Date(`${clean}T00:00:00.000Z`),
    startOfMonth: new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0)),
    endOfMonth: new Date(Date.UTC(y, m, 0, 23, 59, 59, 999)),
    ymd: clean
  };
};

exports.getAll = async (req, res) => {
  const { from_date, to_date, date } = req.query;

  try {
    const where = {};

    if (from_date || to_date) {
      where.effective_date = {};
      if (from_date) {
        where.effective_date.gte = new Date(`${from_date}T00:00:00.000Z`);
      }
      if (to_date) {
        where.effective_date.lte = new Date(`${to_date}T23:59:59.999Z`);
      }
    } else if (date) {
      where.effective_date = {
        gte: new Date(`${date}T00:00:00.000Z`),
        lte: new Date(`${date}T23:59:59.999Z`)
      };
    }

    const list = await prisma.pieceRate.findMany({
      where,
      include: {
        section: { select: { name: true } },
        style: { select: { style_no: true } },
        process: { select: { process_name: true } },
        color: { select: { color_name: true } }
      },
      orderBy: { id: 'desc' }
    });
    const result = list.map(pr => ({
      ...pr,
      section_name: pr.section?.name || null,
      style_no: pr.style?.style_no || null,
      process_name: pr.process?.process_name || null,
      color_name: pr.color?.color_name || null,
      section: undefined,
      style: undefined,
      process: undefined,
      color: undefined
    }));
    res.json(result);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.create = async (req, res) => {
  const { section_id, style_id, process_id, color_id, rate, effective_date } = req.body;
  const userId = req.user ? req.user.id : null;
  try {
    const sId = parseInt(section_id);
    const stId = parseInt(style_id);
    const pId = parseInt(process_id);
    const cId = parseInt(color_id);

    const effDate = new Date(effective_date);
    const year = effDate.getFullYear();
    const month = effDate.getMonth();
    const startOfMonth = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
    const endOfMonth = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999));

    // Check duplicate piece rate in the same effective month
    const existing = await prisma.pieceRate.findFirst({
      where: {
        section_id: sId,
        style_id: stId,
        process_id: pId,
        color_id: cId,
        effective_date: {
          gte: startOfMonth,
          lte: endOfMonth
        }
      }
    });

    if (existing) {
      const monthNames = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
      return res.status(400).json({ 
        message: `ডুপ্লিকেট এন্ট্রি সম্ভব নয়! এই সেকশন, স্টাইল, প্রসেস এবং কালারের জন্য ${monthNames[month]} ${year} মাসে ইতোমধ্যে একটি পিস রেট এন্ট্রি বিদ্যমান রয়েছে।` 
      });
    }

    const pieceRate = await prisma.pieceRate.create({
      data: {
        section_id: sId,
        style_id: stId,
        process_id: pId,
        color_id: cId,
        rate: parseFloat(rate),
        effective_date: new Date(effective_date),
        processed_by: userId,
        processed_date: new Date()
      }
    });
    res.status(201).json(pieceRate);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.update = async (req, res) => {
  const { id } = req.params;
  const { section_id, style_id, process_id, color_id, rate, effective_date } = req.body;
  const userId = req.user ? req.user.id : null;
  try {
    const prId = parseInt(id);
    const sId = parseInt(section_id);
    const stId = parseInt(style_id);
    const pId = parseInt(process_id);
    const cId = parseInt(color_id);

    const effDate = new Date(effective_date);
    const year = effDate.getFullYear();
    const month = effDate.getMonth();
    const startOfMonth = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
    const endOfMonth = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999));

    // Check duplicate piece rate excluding current record in the same effective month
    const existing = await prisma.pieceRate.findFirst({
      where: {
        section_id: sId,
        style_id: stId,
        process_id: pId,
        color_id: cId,
        effective_date: {
          gte: startOfMonth,
          lte: endOfMonth
        },
        NOT: { id: prId }
      }
    });

    if (existing) {
      const monthNames = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
      return res.status(400).json({ 
        message: `ডুপ্লিকেট এন্ট্রি সম্ভব নয়! এই সেকশন, স্টাইল, প্রসেস এবং কালারের জন্য ${monthNames[month]} ${year} মাসে ইতোমধ্যে একটি পিস রেট এন্ট্রি বিদ্যমান রয়েছে।` 
      });
    }

    const pieceRate = await prisma.pieceRate.update({
      where: { id: prId },
      data: {
        section_id: sId,
        style_id: stId,
        process_id: pId,
        color_id: cId,
        rate: parseFloat(rate),
        effective_date: new Date(effective_date),
        processed_by: userId,
        processed_date: new Date()
      }
    });
    res.json(pieceRate);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.delete = async (req, res) => {
  const { id } = req.params;
  try {
    await prisma.pieceRate.delete({
      where: { id: parseInt(id) }
    });
    res.json({ message: 'Piece rate deleted successfully' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.bulkImportFromProduction = async (req, res) => {
  const { section_id, start_date, end_date, effective_date } = req.body;
  const userId = req.user ? req.user.id : null;

  if (!section_id || !start_date || !end_date) {
    return res.status(400).json({ 
      message: 'সেকশন, শুরুর তারিখ এবং শেষের তারিখ প্রদান করা বাধ্যতামূলক!' 
    });
  }

  const sId = parseInt(section_id);
  const start = new Date(`${start_date}T00:00:00.000Z`);
  const end = new Date(`${end_date}T23:59:59.999Z`);
  const effBounds = getMonthBoundsFromYmd(effective_date || end_date);
  if (!effBounds) {
    return res.status(400).json({ message: 'সঠিক কার্যকর তারিখ (Effective Date) প্রদান করুন!' });
  }
  const targetEffectiveDate = effBounds.dateObj;
  const startOfEffMonth = effBounds.startOfMonth;
  const endOfEffMonth = effBounds.endOfMonth;

  try {
    // 1. Fetch production records for the given section and date range
    const productions = await prisma.production.findMany({
      where: {
        section_id: sId,
        production_date: {
          gte: start,
          lte: end
        }
      },
      select: {
        section_id: true,
        style_id: true,
        process_id: true,
        color_id: true
      }
    });

    if (productions.length === 0) {
      return res.status(404).json({ 
        message: 'নির্বাচিত সেকশন ও তারিখ রেঞ্জের মধ্যে কোনো প্রোডাকশন রেকর্ড পাওয়া যায়নি!' 
      });
    }

    // 2. Extract distinct combinations of (style_id, process_id, color_id)
    const uniqueMap = new Map();
    for (const p of productions) {
      const key = `${p.style_id}-${p.process_id}-${p.color_id}`;
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, {
          section_id: sId,
          style_id: p.style_id,
          process_id: p.process_id,
          color_id: p.color_id
        });
      }
    }

    const uniqueItems = Array.from(uniqueMap.values());

    // 3. For each combination, find latest effective piece rate with rate > 0 (on or before target month) or set 0
    let importedCount = 0;
    let updatedCount = 0;
    let withPrevRateCount = 0;
    let zeroRateCount = 0;

    for (const item of uniqueItems) {
      // Find latest non-zero piece rate for this combination ordered by effective_date desc, id desc
      const lastRate = await prisma.pieceRate.findFirst({
        where: {
          section_id: item.section_id,
          style_id: item.style_id,
          process_id: item.process_id,
          color_id: item.color_id,
          rate: { gt: 0 },
          effective_date: { lte: endOfEffMonth }
        },
        orderBy: [
          { effective_date: 'desc' },
          { id: 'desc' }
        ]
      });

      let rateValue = 0.00;
      if (lastRate && lastRate.rate !== null && lastRate.rate !== undefined && Number(lastRate.rate) > 0) {
        rateValue = parseFloat(lastRate.rate);
        withPrevRateCount++;
      } else {
        rateValue = 0.00;
        zeroRateCount++;
      }

      // Check if an entry already exists for this exact combination in the target effective month
      const existingInTargetMonth = await prisma.pieceRate.findFirst({
        where: {
          section_id: item.section_id,
          style_id: item.style_id,
          process_id: item.process_id,
          color_id: item.color_id,
          effective_date: {
            gte: startOfEffMonth,
            lte: endOfEffMonth
          }
        }
      });

      if (existingInTargetMonth) {
        // If already exists in target month, update with rateValue
        await prisma.pieceRate.update({
          where: { id: existingInTargetMonth.id },
          data: {
            rate: rateValue,
            effective_date: targetEffectiveDate,
            processed_by: userId,
            processed_date: new Date()
          }
        });
        updatedCount++;
      } else {
        await prisma.pieceRate.create({
          data: {
            section_id: item.section_id,
            style_id: item.style_id,
            process_id: item.process_id,
            color_id: item.color_id,
            rate: rateValue,
            effective_date: targetEffectiveDate,
            processed_by: userId,
            processed_date: new Date()
          }
        });
        importedCount++;
      }
    }

    return res.status(200).json({
      message: `মোট ${uniqueItems.length} টি আইটেম পাওয়া গেছে। ${importedCount} টি নতুন যুক্ত এবং ${updatedCount} টি হালনাগাদ করা হয়েছে (${withPrevRateCount} টি পূর্বের রেট সহ, ${zeroRateCount} টি ০ রেট সহ)।`,
      totalFound: uniqueItems.length,
      importedCount,
      updatedCount,
      withPrevRateCount,
      zeroRateCount,
      targetEffectiveDate: targetEffectiveDate.toISOString().split('T')[0]
    });

  } catch (err) {
    console.error('Error bulk importing piece rates from production:', err);
    return res.status(500).json({ message: err.message });
  }
};

/**
 * Load style-grouped latest candidate piece rates for applying increments.
 */
exports.getIncrementCandidates = async (req, res) => {
  try {
    await ensurePieceRateIncrementSchema();
    const { section_id, effective_date, from_date, to_date } = req.query;

    const where = {};
    if (section_id && section_id !== 'All') {
      where.section_id = parseInt(section_id);
    }

    const effBounds = effective_date ? getMonthBoundsFromYmd(effective_date) : null;

    if (from_date || to_date) {
      where.effective_date = {};
      if (from_date) where.effective_date.gte = new Date(`${from_date}T00:00:00.000Z`);
      if (to_date) where.effective_date.lte = new Date(`${to_date}T23:59:59.999Z`);
    } else if (effBounds) {
      where.effective_date = { lte: effBounds.endOfMonth };
    }

    const list = await prisma.pieceRate.findMany({
      where,
      include: {
        section: { select: { name: true } },
        style: { select: { style_no: true } },
        process: { select: { process_name: true } },
        color: { select: { color_name: true } }
      },
      orderBy: [
        { effective_date: 'desc' },
        { id: 'desc' }
      ]
    });

    // Keep latest rate per (section_id, style_id, process_id, color_id)
    const uniqueComboMap = new Map();
    for (const pr of list) {
      const key = `${pr.section_id}-${pr.style_id}-${pr.process_id}-${pr.color_id}`;
      if (!uniqueComboMap.has(key)) {
        uniqueComboMap.set(key, pr);
      }
    }

    // Check which combinations already exist in the target effective month
    let targetMonthKeySet = new Set();
    if (effBounds) {
      const targetMonthRows = await prisma.pieceRate.findMany({
        where: {
          ...(section_id && section_id !== 'All' ? { section_id: parseInt(section_id) } : {}),
          effective_date: {
            gte: effBounds.startOfMonth,
            lte: effBounds.endOfMonth
          }
        },
        select: {
          section_id: true,
          style_id: true,
          process_id: true,
          color_id: true,
          id: true,
          rate: true,
          effective_date: true
        }
      });
      targetMonthRows.forEach(r => {
        targetMonthKeySet.add(`${r.section_id}-${r.style_id}-${r.process_id}-${r.color_id}`);
      });
    }

    // Group by (section_id, style_id)
    const styleGroupMap = new Map();
    for (const [comboKey, pr] of uniqueComboMap.entries()) {
      const groupKey = `${pr.section_id}-${pr.style_id}`;
      if (!styleGroupMap.has(groupKey)) {
        styleGroupMap.set(groupKey, {
          group_key: groupKey,
          section_id: pr.section_id,
          section_name: pr.section?.name || '—',
          style_id: pr.style_id,
          style_no: pr.style?.style_no || '—',
          items: []
        });
      }
      styleGroupMap.get(groupKey).items.push({
        source_piece_rate_id: pr.id,
        section_id: pr.section_id,
        section_name: pr.section?.name || '—',
        style_id: pr.style_id,
        style_no: pr.style?.style_no || '—',
        process_id: pr.process_id,
        process_name: pr.process?.process_name || '—',
        color_id: pr.color_id,
        color_name: pr.color?.color_name || '—',
        current_rate: Number(pr.rate) || 0,
        current_effective_date: toYmd(pr.effective_date),
        will_action: targetMonthKeySet.has(comboKey) ? 'UPDATED' : 'CREATED'
      });
    }

    const styles = Array.from(styleGroupMap.values())
      .map(group => {
        group.items.sort((a, b) => {
          const pCmp = (a.process_name || '').localeCompare(b.process_name || '', undefined, { numeric: true });
          if (pCmp !== 0) return pCmp;
          return (a.color_name || '').localeCompare(b.color_name || '', undefined, { numeric: true });
        });
        const rates = group.items.map(i => i.current_rate);
        return {
          ...group,
          item_count: group.items.length,
          min_rate: rates.length > 0 ? Math.min(...rates) : 0,
          max_rate: rates.length > 0 ? Math.max(...rates) : 0
        };
      })
      .sort((a, b) => {
        const sCmp = (a.section_name || '').localeCompare(b.section_name || '');
        if (sCmp !== 0) return sCmp;
        return (a.style_no || '').localeCompare(b.style_no || '', undefined, { numeric: true });
      });

    res.json({
      totalStyles: styles.length,
      totalItems: uniqueComboMap.size,
      styles
    });
  } catch (err) {
    console.error('Error loading increment candidates:', err);
    res.status(500).json({ message: 'ইনক্রিমেন্টের জন্য স্টাইল লোড করতে ব্যর্থ হয়েছে: ' + err.message });
  }
};

/**
 * Apply style-wise / item-wise piece rate increments atomically and log history for rollback.
 */
exports.applyIncrement = async (req, res) => {
  try {
    await ensurePieceRateIncrementSchema();
    const { section_id = 'All', effective_date, remarks = '', items } = req.body;
    const userId = req.user ? req.user.id : null;

    const effBounds = getMonthBoundsFromYmd(effective_date);
    if (!effBounds) {
      return res.status(400).json({ message: 'অনুগ্রহ করে সঠিক কার্যকর তারিখ (Effective Date) নির্বাচন করুন!' });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'ইনক্রিমেন্ট প্রয়োগ করার জন্য কমপক্ষে ১টি স্টাইল/আইটেম নির্বাচন করুন!' });
    }

    const sanitizedItems = [];
    const seenKeys = new Set();
    for (const raw of items) {
      const sId = parseInt(raw.section_id);
      const stId = parseInt(raw.style_id);
      const pId = parseInt(raw.process_id);
      const cId = parseInt(raw.color_id);
      const incType = raw.increment_type === 'Fixed' ? 'Fixed' : 'Percent';
      const incVal = parseFloat(raw.increment_value);

      if ([sId, stId, pId, cId].some(isNaN)) {
        return res.status(400).json({ message: 'অবৈধ সেকশন, স্টাইল, প্রসেস বা কালার তথ্য!' });
      }
      if (isNaN(incVal) || incVal <= 0) {
        continue;
      }

      const key = `${sId}-${stId}-${pId}-${cId}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      sanitizedItems.push({
        section_id: sId,
        style_id: stId,
        process_id: pId,
        color_id: cId,
        source_piece_rate_id: raw.source_piece_rate_id ? parseInt(raw.source_piece_rate_id) : null,
        increment_type: incType,
        increment_value: Number(incVal.toFixed(2))
      });
    }

    if (sanitizedItems.length === 0) {
      return res.status(400).json({ message: 'ইনক্রিমেন্টের পরিমাণ ০ এর চেয়ে বড় হতে হবে!' });
    }

    // Preload lookup names for clean snapshot in history
    const [allSections, allStyles, allProcesses, allColors] = await Promise.all([
      prisma.section.findMany({ select: { id: true, name: true } }),
      prisma.style.findMany({ select: { id: true, style_no: true } }),
      prisma.process.findMany({ select: { id: true, process_name: true } }),
      prisma.color.findMany({ select: { id: true, color_name: true } })
    ]);

    const secMap = new Map(allSections.map(s => [s.id, s.name]));
    const styleMap = new Map(allStyles.map(s => [s.id, s.style_no]));
    const procMap = new Map(allProcesses.map(p => [p.id, p.process_name]));
    const colorMap = new Map(allColors.map(c => [c.id, c.color_name]));

    const batchSectionId = (section_id && section_id !== 'All') ? parseInt(section_id) : null;
    const batchSectionName = batchSectionId ? (secMap.get(batchSectionId) || 'Section') : 'All Sections';
    const cleanRemarks = remarks ? String(remarks).trim().slice(0, 255) : null;

    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO piece_rate_increment_batches (
          section_id, section_name, effective_date, total_styles, total_items,
          remarks, processed_by, processed_date
        ) VALUES (
          ${batchSectionId}, ${batchSectionName}, ${effBounds.ymd}, 0, 0,
          ${cleanRemarks}, ${userId}, NOW()
        )
      `;

      const idRows = await tx.$queryRawUnsafe(`SELECT LAST_INSERT_ID() AS id`);
      const batchId = Number(idRows[0].id);

      let createdCount = 0;
      let updatedCount = 0;
      const affectedStyleKeys = new Set();

      for (const item of sanitizedItems) {
        const existingInTargetMonth = await tx.pieceRate.findFirst({
          where: {
            section_id: item.section_id,
            style_id: item.style_id,
            process_id: item.process_id,
            color_id: item.color_id,
            effective_date: {
              gte: effBounds.startOfMonth,
              lte: effBounds.endOfMonth
            }
          },
          orderBy: [{ effective_date: 'desc' }, { id: 'desc' }]
        });

        let baseRecord = existingInTargetMonth;
        if (!baseRecord && item.source_piece_rate_id) {
          baseRecord = await tx.pieceRate.findUnique({ where: { id: item.source_piece_rate_id } });
        }
        if (!baseRecord) {
          baseRecord = await tx.pieceRate.findFirst({
            where: {
              section_id: item.section_id,
              style_id: item.style_id,
              process_id: item.process_id,
              color_id: item.color_id,
              effective_date: { lte: effBounds.endOfMonth }
            },
            orderBy: [{ effective_date: 'desc' }, { id: 'desc' }]
          });
        }

        const oldRate = baseRecord ? Number(Number(baseRecord.rate).toFixed(2)) : 0;
        const rawNewRate = item.increment_type === 'Percent'
          ? oldRate + (oldRate * item.increment_value) / 100
          : oldRate + item.increment_value;
        const newRate = Number(Math.max(0, rawNewRate).toFixed(2));
        const incAmount = Number((newRate - oldRate).toFixed(2));

        let targetPieceRateId;
        let actionType;
        let oldEffectiveDateYmd = null;

        if (existingInTargetMonth) {
          actionType = 'UPDATED';
          oldEffectiveDateYmd = toYmd(existingInTargetMonth.effective_date) || null;
          await tx.pieceRate.update({
            where: { id: existingInTargetMonth.id },
            data: {
              rate: newRate,
              effective_date: effBounds.dateObj,
              processed_by: userId,
              processed_date: new Date()
            }
          });
          targetPieceRateId = existingInTargetMonth.id;
          updatedCount++;
        } else {
          actionType = 'CREATED';
          oldEffectiveDateYmd = baseRecord?.effective_date ? toYmd(baseRecord.effective_date) : null;
          const created = await tx.pieceRate.create({
            data: {
              section_id: item.section_id,
              style_id: item.style_id,
              process_id: item.process_id,
              color_id: item.color_id,
              rate: newRate,
              effective_date: effBounds.dateObj,
              processed_by: userId,
              processed_date: new Date()
            }
          });
          targetPieceRateId = created.id;
          createdCount++;
        }

        affectedStyleKeys.add(`${item.section_id}-${item.style_id}`);

        await tx.$executeRaw`
          INSERT INTO piece_rate_increment_items (
            batch_id, piece_rate_id, section_id, style_id, process_id, color_id,
            section_name, style_no, process_name, color_name,
            action_type, old_rate, old_effective_date,
            increment_type, increment_value, increment_amount,
            new_rate, new_effective_date, created_at
          ) VALUES (
            ${batchId}, ${targetPieceRateId}, ${item.section_id}, ${item.style_id}, ${item.process_id}, ${item.color_id},
            ${secMap.get(item.section_id) || '—'}, ${styleMap.get(item.style_id) || '—'}, ${procMap.get(item.process_id) || '—'}, ${colorMap.get(item.color_id) || '—'},
            ${actionType}, ${oldRate}, ${oldEffectiveDateYmd},
            ${item.increment_type}, ${item.increment_value}, ${incAmount},
            ${newRate}, ${effBounds.ymd}, NOW()
          )
        `;
      }

      const totalStyles = affectedStyleKeys.size;
      const totalItems = sanitizedItems.length;

      await tx.$executeRaw`
        UPDATE piece_rate_increment_batches
        SET total_styles = ${totalStyles}, total_items = ${totalItems}
        WHERE id = ${batchId}
      `;

      return { batchId, totalStyles, totalItems, createdCount, updatedCount };
    });

    res.status(201).json({
      message: `${result.totalStyles} টি স্টাইলের মোট ${result.totalItems} টি পিস রেটে ইনক্রিমেন্ট সফলভাবে প্রয়োগ হয়েছে (${result.createdCount} টি নতুন তৈরি, ${result.updatedCount} টি হালনাগাদ)।`,
      ...result,
      targetEffectiveDate: effBounds.ymd
    });
  } catch (err) {
    console.error('Error applying piece rate increment:', err);
    res.status(500).json({ message: 'ইনক্রিমেন্ট সংরক্ষণ করতে সমস্যা হয়েছে: ' + err.message });
  }
};

/**
 * List all increment history batches with nested items and revertability flags.
 */
exports.getIncrementHistory = async (req, res) => {
  try {
    await ensurePieceRateIncrementSchema();
    const [batches, items, users] = await Promise.all([
      prisma.$queryRawUnsafe(`SELECT * FROM piece_rate_increment_batches ORDER BY id DESC`),
      prisma.$queryRawUnsafe(`SELECT * FROM piece_rate_increment_items ORDER BY id ASC`),
      prisma.user.findMany({ select: { id: true, name: true, username: true } })
    ]);

    const userMap = new Map(users.map(u => [u.id, u.name || u.username]));

    // Track the latest history item ID per piece_rate_id so only the latest increment can be reverted
    const latestItemIdByPieceRate = new Map();
    const itemList = Array.isArray(items) ? items : [];
    for (const it of itemList) {
      const prId = Number(it.piece_rate_id);
      const itId = Number(it.id);
      const prevMax = latestItemIdByPieceRate.get(prId) || 0;
      if (itId > prevMax) {
        latestItemIdByPieceRate.set(prId, itId);
      }
    }

    const itemsByBatch = new Map();
    for (const it of itemList) {
      const bId = Number(it.batch_id);
      const itId = Number(it.id);
      const prId = Number(it.piece_rate_id);
      const formatted = {
        id: itId,
        batch_id: bId,
        piece_rate_id: prId,
        section_id: Number(it.section_id),
        style_id: Number(it.style_id),
        process_id: Number(it.process_id),
        color_id: Number(it.color_id),
        section_name: it.section_name || '—',
        style_no: it.style_no || '—',
        process_name: it.process_name || '—',
        color_name: it.color_name || '—',
        action_type: it.action_type || 'UPDATED',
        old_rate: Number(it.old_rate),
        old_effective_date: it.old_effective_date ? toYmd(it.old_effective_date) : null,
        increment_type: it.increment_type || 'Percent',
        increment_value: Number(it.increment_value),
        increment_amount: Number(it.increment_amount),
        new_rate: Number(it.new_rate),
        new_effective_date: toYmd(it.new_effective_date),
        created_at: it.created_at,
        can_revert: latestItemIdByPieceRate.get(prId) === itId
      };
      if (!itemsByBatch.has(bId)) itemsByBatch.set(bId, []);
      itemsByBatch.get(bId).push(formatted);
    }

    const formattedBatches = (Array.isArray(batches) ? batches : []).map(b => {
      const bId = Number(b.id);
      const bItems = itemsByBatch.get(bId) || [];
      return {
        id: bId,
        section_id: b.section_id !== null ? Number(b.section_id) : null,
        section_name: b.section_name || 'All Sections',
        effective_date: toYmd(b.effective_date),
        total_styles: Number(b.total_styles),
        total_items: bItems.length,
        remarks: b.remarks || '',
        processed_by: b.processed_by !== null ? Number(b.processed_by) : null,
        processed_by_name: b.processed_by ? (userMap.get(Number(b.processed_by)) || `User #${b.processed_by}`) : '—',
        processed_date: b.processed_date,
        can_revert_batch: bItems.length > 0 && bItems.every(it => it.can_revert),
        items: bItems
      };
    });

    res.json(formattedBatches);
  } catch (err) {
    console.error('Error fetching increment history:', err);
    res.status(500).json({ message: 'ইনক্রিমেন্ট হিস্ট্রি লোড করতে ব্যর্থ হয়েছে: ' + err.message });
  }
};

/**
 * Helper to revert a single history item inside an active Prisma transaction.
 */
const revertPieceRateRowInTx = async (tx, item) => {
  const prId = Number(item.piece_rate_id);
  if (item.action_type === 'CREATED') {
    await tx.pieceRate.deleteMany({ where: { id: prId } });
    return 'deleted';
  }

  const existing = await tx.pieceRate.findUnique({ where: { id: prId } });
  if (existing) {
    const updateData = {
      rate: Number(Number(item.old_rate).toFixed(2)),
      processed_date: new Date()
    };
    if (item.old_effective_date) {
      const oldYmd = toYmd(item.old_effective_date);
      if (/^\d{4}-\d{2}-\d{2}$/.test(oldYmd)) {
        updateData.effective_date = new Date(`${oldYmd}T00:00:00.000Z`);
      }
    }
    await tx.pieceRate.update({
      where: { id: prId },
      data: updateData
    });
    return 'restored';
  }
  return 'missing';
};

const syncOrDeleteBatchInTx = async (tx, batchId) => {
  const remaining = await tx.$queryRaw`
    SELECT section_id, style_id FROM piece_rate_increment_items WHERE batch_id = ${batchId}
  `;
  const rows = Array.isArray(remaining) ? remaining : [];
  if (rows.length === 0) {
    await tx.$executeRaw`DELETE FROM piece_rate_increment_batches WHERE id = ${batchId}`;
  } else {
    const styleSet = new Set(rows.map(r => `${r.section_id}-${r.style_id}`));
    await tx.$executeRaw`
      UPDATE piece_rate_increment_batches
      SET total_items = ${rows.length}, total_styles = ${styleSet.size}
      WHERE id = ${batchId}
    `;
  }
};

/**
 * Revert & delete a single increment history item.
 */
exports.revertIncrementItem = async (req, res) => {
  try {
    await ensurePieceRateIncrementSchema();
    const itemId = parseInt(req.params.itemId);
    if (isNaN(itemId)) {
      return res.status(400).json({ message: 'অবৈধ হিস্ট্রি আইডি!' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw`
        SELECT * FROM piece_rate_increment_items WHERE id = ${itemId} LIMIT 1
      `;
      if (!Array.isArray(rows) || rows.length === 0) {
        return { notFound: true };
      }
      const item = rows[0];
      const prId = Number(item.piece_rate_id);

      const newerRows = await tx.$queryRaw`
        SELECT id FROM piece_rate_increment_items
        WHERE piece_rate_id = ${prId} AND id > ${itemId}
        LIMIT 1
      `;
      if (Array.isArray(newerRows) && newerRows.length > 0) {
        return { blocked: true };
      }

      const outcome = await revertPieceRateRowInTx(tx, item);
      await tx.$executeRaw`DELETE FROM piece_rate_increment_items WHERE id = ${itemId}`;
      await syncOrDeleteBatchInTx(tx, Number(item.batch_id));

      return { item, outcome };
    });

    if (result.notFound) {
      return res.status(404).json({ message: 'ইনক্রিমেন্ট হিস্ট্রি পাওয়া যায়নি!' });
    }
    if (result.blocked) {
      return res.status(400).json({
        message: 'এই আইটেমের ওপর পরবর্তীতে আরও ইনক্রিমেন্ট দেওয়া হয়েছে! সঠিক হিসাব রাখতে আগে সর্বশেষ ইনক্রিমেন্টটি বাদ দিন।'
      });
    }

    const oldRateStr = Number(result.item.old_rate).toFixed(2);
    const newRateStr = Number(result.item.new_rate).toFixed(2);
    const msg = result.item.action_type === 'CREATED'
      ? `হিস্ট্রি বাদ দেওয়া হয়েছে এবং নতুন তৈরি হওয়া রেট (${newRateStr} BDT) মুছে ফেলা হয়েছে!`
      : `হিস্ট্রি বাদ দেওয়া হয়েছে এবং রেট ${newRateStr} BDT থেকে আগের রেট ${oldRateStr} BDT-এ ফিরিয়ে আনা হয়েছে!`;

    res.json({ message: msg });
  } catch (err) {
    console.error('Error reverting increment item:', err);
    res.status(500).json({ message: 'ইনক্রিমেন্ট রিভার্ট করতে সমস্যা হয়েছে: ' + err.message });
  }
};

/**
 * Revert & delete all items of a specific style within a batch.
 */
exports.revertIncrementStyle = async (req, res) => {
  try {
    await ensurePieceRateIncrementSchema();
    const batchId = parseInt(req.params.batchId);
    const styleId = parseInt(req.params.styleId);
    const sectionIdParam = req.query.section_id ? parseInt(req.query.section_id) : null;

    if (isNaN(batchId) || isNaN(styleId)) {
      return res.status(400).json({ message: 'অবৈধ ব্যাচ বা স্টাইল আইডি!' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const items = sectionIdParam && !isNaN(sectionIdParam)
        ? await tx.$queryRaw`
            SELECT * FROM piece_rate_increment_items
            WHERE batch_id = ${batchId} AND style_id = ${styleId} AND section_id = ${sectionIdParam}
            ORDER BY id DESC
          `
        : await tx.$queryRaw`
            SELECT * FROM piece_rate_increment_items
            WHERE batch_id = ${batchId} AND style_id = ${styleId}
            ORDER BY id DESC
          `;

      if (!Array.isArray(items) || items.length === 0) {
        return { notFound: true };
      }

      for (const item of items) {
        const prId = Number(item.piece_rate_id);
        const itId = Number(item.id);
        const newerRows = await tx.$queryRaw`
          SELECT id FROM piece_rate_increment_items
          WHERE piece_rate_id = ${prId} AND id > ${itId}
          LIMIT 1
        `;
        if (Array.isArray(newerRows) && newerRows.length > 0) {
          return { blocked: true, styleNo: item.style_no };
        }
      }

      let restoredCount = 0;
      let deletedCount = 0;
      for (const item of items) {
        const outcome = await revertPieceRateRowInTx(tx, item);
        if (outcome === 'deleted') deletedCount++;
        else if (outcome === 'restored') restoredCount++;
        await tx.$executeRaw`DELETE FROM piece_rate_increment_items WHERE id = ${Number(item.id)}`;
      }

      await syncOrDeleteBatchInTx(tx, batchId);
      return {
        styleNo: items[0].style_no,
        count: items.length,
        restoredCount,
        deletedCount
      };
    });

    if (result.notFound) {
      return res.status(404).json({ message: 'এই ব্যাচে নির্বাচিত স্টাইলের কোনো হিস্ট্রি পাওয়া যায়নি!' });
    }
    if (result.blocked) {
      return res.status(400).json({
        message: `স্টাইল "${result.styleNo}"-এর ওপর পরবর্তীতে আরও ইনক্রিমেন্ট দেওয়া হয়েছে! আগে সর্বশেষ ইনক্রিমেন্টটি বাদ দিন।`
      });
    }

    res.json({
      message: `স্টাইল "${result.styleNo}"-এর ${result.count} টি আইটেম আগের অবস্থায় ফিরিয়ে আনা হয়েছে (${result.restoredCount} টি আগের রেটে ফেরত, ${result.deletedCount} টি নতুন এন্ট্রি মুছে ফেলা হয়েছে)।`
    });
  } catch (err) {
    console.error('Error reverting increment style:', err);
    res.status(500).json({ message: 'স্টাইল ইনক্রিমেন্ট রিভার্ট করতে সমস্যা হয়েছে: ' + err.message });
  }
};

/**
 * Revert & delete an entire increment batch atomically.
 */
exports.revertIncrementBatch = async (req, res) => {
  try {
    await ensurePieceRateIncrementSchema();
    const batchId = parseInt(req.params.batchId);
    if (isNaN(batchId)) {
      return res.status(400).json({ message: 'অবৈধ ব্যাচ আইডি!' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const batchRows = await tx.$queryRaw`
        SELECT * FROM piece_rate_increment_batches WHERE id = ${batchId} LIMIT 1
      `;
      if (!Array.isArray(batchRows) || batchRows.length === 0) {
        return { notFound: true };
      }

      const items = await tx.$queryRaw`
        SELECT * FROM piece_rate_increment_items WHERE batch_id = ${batchId} ORDER BY id DESC
      `;
      const itemList = Array.isArray(items) ? items : [];

      for (const item of itemList) {
        const prId = Number(item.piece_rate_id);
        const itId = Number(item.id);
        const newerRows = await tx.$queryRaw`
          SELECT id FROM piece_rate_increment_items
          WHERE piece_rate_id = ${prId} AND id > ${itId} AND batch_id <> ${batchId}
          LIMIT 1
        `;
        if (Array.isArray(newerRows) && newerRows.length > 0) {
          return { blocked: true, styleNo: item.style_no };
        }
      }

      let restoredCount = 0;
      let deletedCount = 0;
      for (const item of itemList) {
        const outcome = await revertPieceRateRowInTx(tx, item);
        if (outcome === 'deleted') deletedCount++;
        else if (outcome === 'restored') restoredCount++;
      }

      await tx.$executeRaw`DELETE FROM piece_rate_increment_batches WHERE id = ${batchId}`;
      return { count: itemList.length, restoredCount, deletedCount };
    });

    if (result.notFound) {
      return res.status(404).json({ message: 'ইনক্রিমেন্ট ব্যাচ পাওয়া যায়নি!' });
    }
    if (result.blocked) {
      return res.status(400).json({
        message: `এই ব্যাচের স্টাইল "${result.styleNo}"-এর ওপর পরবর্তীতে নতুন ইনক্রিমেন্ট দেওয়া হয়েছে! আগে সর্বশেষ ব্যাচটি রিভার্ট করুন।`
      });
    }

    res.json({
      message: `সম্পূর্ণ ব্যাচ (#${batchId}) রিভার্ট করা হয়েছে! মোট ${result.count} টি আইটেম আগের অবস্থায় ফিরে গেছে (${result.restoredCount} টি আগের রেটে ফেরত, ${result.deletedCount} টি নতুন এন্ট্রি মুছে ফেলা হয়েছে)।`
    });
  } catch (err) {
    console.error('Error reverting increment batch:', err);
    res.status(500).json({ message: 'ব্যাচ রিভার্ট করতে সমস্যা হয়েছে: ' + err.message });
  }
};
