import React, { useState, useEffect, useMemo } from 'react';
import {
  History, X, Search, RotateCcw, ChevronDown, ChevronRight,
  AlertCircle, Loader2, Lock, Calendar, User, RefreshCw, Layers
} from 'lucide-react';
import toast from 'react-hot-toast';

export default function PieceRateIncrementHistoryModal({
  isOpen,
  onClose,
  token,
  onReverted
}) {
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(false);
  const [revertingKey, setRevertingKey] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedBatches, setExpandedBatches] = useState({});

  const fetchHistory = async (autoExpandFirst = false) => {
    setLoading(true);
    try {
      const res = await fetch('/api/piece-rates/increments/history', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'হিস্ট্রি লোড করতে ব্যর্থ হয়েছে');
      const list = Array.isArray(data) ? data : [];
      setBatches(list);
      if (autoExpandFirst && list.length > 0) {
        setExpandedBatches({ [list[0].id]: true });
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setSearchTerm('');
      fetchHistory(true);
    }
  }, [isOpen]);

  const filteredBatches = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return batches;

    return batches
      .map((batch) => {
        const batchMatches =
          `#${batch.id}`.includes(q) ||
          (batch.section_name || '').toLowerCase().includes(q) ||
          (batch.remarks || '').toLowerCase().includes(q) ||
          (batch.effective_date || '').includes(q) ||
          (batch.processed_by_name || '').toLowerCase().includes(q);

        if (batchMatches) return batch;

        const matchingItems = batch.items.filter(
          (it) =>
            (it.style_no || '').toLowerCase().includes(q) ||
            (it.process_name || '').toLowerCase().includes(q) ||
            (it.color_name || '').toLowerCase().includes(q) ||
            (it.section_name || '').toLowerCase().includes(q)
        );

        if (matchingItems.length > 0) {
          return { ...batch, items: matchingItems };
        }
        return null;
      })
      .filter(Boolean);
  }, [batches, searchTerm]);

  const handleRevertItem = async (item) => {
    const msg =
      item.action_type === 'CREATED'
        ? `এই হিস্ট্রি বাদ দিলে স্টাইল "${item.style_no}" (${item.process_name} / ${item.color_name})-এর নতুন তৈরি রেট (${item.new_rate.toFixed(2)} BDT) মুছে যাবে।\nআপনি কি নিশ্চিত?`
        : `এই হিস্ট্রি বাদ দিলে স্টাইল "${item.style_no}" (${item.process_name} / ${item.color_name})-এর রেট ${item.new_rate.toFixed(2)} BDT থেকে আগের রেট ${item.old_rate.toFixed(2)} BDT-এ ফিরে যাবে।\nআপনি কি নিশ্চিত?`;

    if (!window.confirm(msg)) return;

    setRevertingKey(`item-${item.id}`);
    try {
      const res = await fetch(`/api/piece-rates/increments/items/${item.id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'রিভার্ট করতে ব্যর্থ হয়েছে');

      toast.success(data.message, { duration: 4500 });
      await fetchHistory(false);
      if (onReverted) onReverted();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRevertingKey('');
    }
  };

  const handleRevertStyle = async (batch, styleGroup) => {
    const msg = `স্টাইল "${styleGroup.style_no}" (${styleGroup.section_name})-এর মোট ${styleGroup.items.length} টি আইটেমের ইনক্রিমেন্ট বাদ দিয়ে আগের রেটে ফিরিয়ে আনা হবে।\nআপনি কি নিশ্চিত?`;
    if (!window.confirm(msg)) return;

    setRevertingKey(`style-${batch.id}-${styleGroup.section_id}-${styleGroup.style_id}`);
    try {
      const res = await fetch(
        `/api/piece-rates/increments/batches/${batch.id}/styles/${styleGroup.style_id}?section_id=${styleGroup.section_id}`,
        {
          method: 'DELETE',
          headers: { 'Authorization': `Bearer ${token}` }
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'স্টাইল রিভার্ট করতে ব্যর্থ হয়েছে');

      toast.success(data.message, { duration: 4500 });
      await fetchHistory(false);
      if (onReverted) onReverted();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRevertingKey('');
    }
  };

  const handleRevertBatch = async (batch) => {
    const msg = `ব্যাচ #${batch.id} (${batch.section_name}, তারিখ: ${batch.effective_date})-এর মোট ${batch.items.length} টি পিস রেট ইনক্রিমেন্ট বাতিল করে আগের রেটে ফিরিয়ে আনা হবে এবং এই হিস্ট্রি মুছে ফেলা হবে।\nআপনি কি নিশ্চিত?`;
    if (!window.confirm(msg)) return;

    setRevertingKey(`batch-${batch.id}`);
    try {
      const res = await fetch(`/api/piece-rates/increments/batches/${batch.id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'ব্যাচ রিভার্ট করতে ব্যর্থ হয়েছে');

      toast.success(data.message, { duration: 5000 });
      await fetchHistory(false);
      if (onReverted) onReverted();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRevertingKey('');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm">
      <div className="bg-[#111928] border border-white/10 rounded-2xl shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/6 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
              <History size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">পিস রেট ইনক্রিমেন্ট হিস্ট্রি ও রিভার্ট</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                কোনো হিস্ট্রি বাদ (রিভার্ট) দিলে সংশ্লিষ্ট পিস রেট স্বয়ংক্রিয়ভাবে আগের রেটে ফিরে যাবে
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 p-1.5 rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Search & Info Bar */}
        <div className="px-5 py-3 bg-[#0d1424] border-b border-white/6 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <input
                type="text"
                className="w-full bg-[#0b0f19]/80 border border-white/10 rounded-lg py-2 pl-9 pr-3 text-slate-100 text-xs focus:outline-none focus:border-sky-500 placeholder:text-slate-500"
                placeholder="স্টাইল নম্বর, সেকশন, প্রসেস, কালার বা মন্তব্য দিয়ে খুঁজুন..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            </div>
            <button
              type="button"
              onClick={() => fetchHistory(false)}
              disabled={loading}
              className="px-3 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-slate-300 text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>রিফ্রেশ</span>
            </button>
          </div>

          <div className="bg-sky-500/10 border border-sky-500/20 rounded-lg px-3 py-2 text-[11px] text-sky-300 flex items-start gap-2">
            <AlertCircle size={14} className="shrink-0 mt-0.5 text-sky-400" />
            <span>
              <strong>অটো-রিভার্ট নিয়ম:</strong> আপডেট হওয়া হিস্ট্রি বাদ দিলে রেট <strong>আগের রেটে</strong> ফিরে যাবে এবং নতুন তৈরি হওয়া হিস্ট্রি বাদ দিলে ওই নতুন এন্ট্রিটি মুছে যাবে। একই আইটেমে একাধিক ইনক্রিমেন্ট থাকলে আগে সর্বশেষটি রিভার্ট করুন।
            </span>
          </div>
        </div>

        {/* History Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {loading ? (
            <div className="py-16 text-center text-slate-400 flex flex-col items-center gap-2">
              <Loader2 size={24} className="animate-spin text-sky-400" />
              <span className="text-xs">ইনক্রিমেন্ট হিস্ট্রি লোড হচ্ছে...</span>
            </div>
          ) : filteredBatches.length === 0 ? (
            <div className="py-14 text-center text-slate-400 space-y-1.5">
              <History size={28} className="mx-auto text-slate-600" />
              <p className="text-sm font-medium text-slate-300">কোনো ইনক্রিমেন্ট হিস্ট্রি পাওয়া যায়নি</p>
              <p className="text-xs text-slate-500">নতুন ইনক্রিমেন্ট প্রয়োগ করলে এখানে বিস্তারিত হিস্ট্রি দেখা যাবে।</p>
            </div>
          ) : (
            filteredBatches.map((batch) => {
              const isExpanded = !!expandedBatches[batch.id];
              const isRevertingThisBatch = revertingKey === `batch-${batch.id}`;

              // Group batch items by section + style
              const styleMap = new Map();
              batch.items.forEach((it) => {
                const key = `${it.section_id}-${it.style_id}`;
                if (!styleMap.has(key)) {
                  styleMap.set(key, {
                    key,
                    section_id: it.section_id,
                    section_name: it.section_name,
                    style_id: it.style_id,
                    style_no: it.style_no,
                    items: []
                  });
                }
                styleMap.get(key).items.push(it);
              });
              const groupedStyles = Array.from(styleMap.values());

              return (
                <div
                  key={batch.id}
                  className="border border-white/10 rounded-xl bg-[#18223c]/60 overflow-hidden"
                >
                  {/* Batch Header */}
                  <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-[#131c31]">
                    <div
                      className="flex items-center gap-2.5 flex-wrap cursor-pointer flex-1 min-w-[240px]"
                      onClick={() =>
                        setExpandedBatches((prev) => ({ ...prev, [batch.id]: !prev[batch.id] }))
                      }
                    >
                      <span className="text-slate-400">
                        {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </span>
                      <span className="text-xs font-bold text-amber-300 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded">
                        ব্যাচ #{batch.id}
                      </span>
                      <span className="text-xs font-semibold text-slate-200">{batch.section_name}</span>
                      <span className="text-[11px] text-sky-300 bg-sky-500/10 px-2 py-0.5 rounded flex items-center gap-1">
                        <Calendar size={11} />
                        কার্যকর: {batch.effective_date}
                      </span>
                      <span className="text-[11px] text-slate-300 bg-white/5 px-2 py-0.5 rounded flex items-center gap-1">
                        <Layers size={11} />
                        {groupedStyles.length} স্টাইল / {batch.items.length} আইটেম
                      </span>
                      {batch.remarks && (
                        <span className="text-[11px] text-slate-400 italic">"{batch.remarks}"</span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-[11px]">
                      <div className="text-right text-slate-400 hidden sm:block">
                        <div className="flex items-center justify-end gap-1 text-slate-300">
                          <User size={11} />
                          <span>{batch.processed_by_name}</span>
                        </div>
                        <div className="text-[10px]">
                          {batch.processed_date ? new Date(batch.processed_date).toLocaleString() : '—'}
                        </div>
                      </div>

                      {batch.can_revert_batch ? (
                        <button
                          type="button"
                          onClick={() => handleRevertBatch(batch)}
                          disabled={!!revertingKey}
                          className="bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 font-semibold py-1.5 px-3 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                          title="এই ব্যাচের সব ইনক্রিমেন্ট বাতিল করে আগের রেটে ফিরিয়ে আনুন"
                        >
                          {isRevertingThisBatch ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <RotateCcw size={12} />
                          )}
                          <span>সম্পূর্ণ ব্যাচ রিভার্ট</span>
                        </button>
                      ) : (
                        <span
                          className="bg-white/5 border border-white/10 text-slate-400 py-1.5 px-2.5 rounded-lg flex items-center gap-1 text-[10px]"
                          title="এই ব্যাচের কিছু আইটেমে পরবর্তীতে নতুন ইনক্রিমেন্ট দেওয়া হয়েছে"
                        >
                          <Lock size={11} />
                          <span>পরবর্তী ইনক্রিমেন্ট আছে</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Expanded Batch Styles & Items */}
                  {isExpanded && (
                    <div className="p-3 space-y-2.5 bg-[#0b0f19]/50">
                      {groupedStyles.map((stGroup) => {
                        const canRevertStyle = stGroup.items.every((it) => it.can_revert);
                        const isRevertingStyle =
                          revertingKey === `style-${batch.id}-${stGroup.section_id}-${stGroup.style_id}`;

                        return (
                          <div key={stGroup.key} className="border border-white/6 rounded-xl overflow-hidden bg-[#111928]/70">
                            <div className="px-3 py-2 bg-white/[0.03] border-b border-white/6 flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-sky-300 bg-sky-500/10 border border-sky-500/20 px-2 py-0.5 rounded">
                                  {stGroup.style_no}
                                </span>
                                <span className="text-slate-400 text-[11px]">{stGroup.section_name}</span>
                                <span className="text-slate-500 text-[11px]">({stGroup.items.length} টি আইটেম)</span>
                              </div>

                              {canRevertStyle ? (
                                <button
                                  type="button"
                                  onClick={() => handleRevertStyle(batch, stGroup)}
                                  disabled={!!revertingKey}
                                  className="text-[11px] text-rose-300 hover:text-rose-200 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer disabled:opacity-40"
                                >
                                  {isRevertingStyle ? (
                                    <Loader2 size={11} className="animate-spin" />
                                  ) : (
                                    <RotateCcw size={11} />
                                  )}
                                  <span>স্টাইল রিভার্ট</span>
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-500 flex items-center gap-1">
                                  <Lock size={10} />
                                  <span>আংশিক/লক</span>
                                </span>
                              )}
                            </div>

                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-[11px] border-collapse">
                                <thead>
                                  <tr className="border-b border-white/5 text-slate-400">
                                    <th className="py-1.5 px-3">প্রসেস</th>
                                    <th className="py-1.5 px-3">রং (Color)</th>
                                    <th className="py-1.5 px-3">অ্যাকশন</th>
                                    <th className="py-1.5 px-3 text-right">আগের রেট</th>
                                    <th className="py-1.5 px-3 text-center">ইনক্রিমেন্ট</th>
                                    <th className="py-1.5 px-3 text-right">নতুন রেট</th>
                                    <th className="py-1.5 px-3 text-center">রিভার্ট</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-white/5">
                                  {stGroup.items.map((it) => {
                                    const isRevertingItem = revertingKey === `item-${it.id}`;
                                    return (
                                      <tr key={it.id} className="hover:bg-white/[0.02]">
                                        <td className="py-2 px-3 text-slate-200">{it.process_name}</td>
                                        <td className="py-2 px-3 text-sky-400">{it.color_name}</td>
                                        <td className="py-2 px-3">
                                          <span
                                            className={`px-1.5 py-0.5 rounded text-[10px] ${
                                              it.action_type === 'CREATED'
                                                ? 'bg-sky-500/10 text-sky-300'
                                                : 'bg-amber-500/10 text-amber-300'
                                            }`}
                                          >
                                            {it.action_type === 'CREATED' ? 'নতুন তৈরি' : 'আপডেট'}
                                          </span>
                                        </td>
                                        <td className="py-2 px-3 text-right text-slate-400">
                                          {it.old_rate.toFixed(2)} ৳
                                        </td>
                                        <td className="py-2 px-3 text-center text-amber-300 font-medium">
                                          {it.increment_type === 'Percent'
                                            ? `+${it.increment_value}% (+${it.increment_amount.toFixed(2)} ৳)`
                                            : `+${it.increment_value.toFixed(2)} ৳`}
                                        </td>
                                        <td className="py-2 px-3 text-right text-emerald-400 font-bold">
                                          {it.new_rate.toFixed(2)} ৳
                                        </td>
                                        <td className="py-2 px-3 text-center">
                                          {it.can_revert ? (
                                            <button
                                              type="button"
                                              onClick={() => handleRevertItem(it)}
                                              disabled={!!revertingKey}
                                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 text-rose-300 text-[10px] cursor-pointer disabled:opacity-40"
                                              title="হিস্ট্রি বাদ দিয়ে আগের রেটে ফিরিয়ে আনুন"
                                            >
                                              {isRevertingItem ? (
                                                <Loader2 size={10} className="animate-spin" />
                                              ) : (
                                                <RotateCcw size={10} />
                                              )}
                                              <span>রিভার্ট</span>
                                            </button>
                                          ) : (
                                            <span
                                              className="inline-flex items-center gap-1 text-[10px] text-slate-500"
                                              title="এই আইটেমে পরবর্তীতে নতুন ইনক্রিমেন্ট দেওয়া হয়েছে"
                                            >
                                              <Lock size={10} />
                                              <span>লক</span>
                                            </span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#0d1424] border-t border-white/6 flex items-center justify-between text-xs shrink-0">
          <span className="text-slate-400">
            মোট ব্যাচ হিস্ট্রি: <strong className="text-slate-200">{filteredBatches.length} টি</strong>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </div>
      </div>
    </div>
  );
}
