import React, { useState, useEffect, useMemo } from 'react';
import {
  TrendingUp, X, Search, ChevronDown, ChevronRight,
  AlertCircle, Loader2, CheckSquare, Square, Sparkles, RefreshCw
} from 'lucide-react';
import toast from 'react-hot-toast';

const calcNewRate = (oldRate, incType, incVal) => {
  const base = Number(oldRate) || 0;
  const val = parseFloat(incVal);
  if (isNaN(val) || val <= 0) return base;
  const raw = incType === 'Percent' ? base + (base * val) / 100 : base + val;
  return Number(Math.max(0, raw).toFixed(2));
};

const formatRateRange = (rates) => {
  if (!rates || rates.length === 0) return '0.00';
  const min = Math.min(...rates);
  const max = Math.max(...rates);
  if (min === max) return `${min.toFixed(2)}`;
  return `${min.toFixed(2)} – ${max.toFixed(2)}`;
};

export default function PieceRateIncrementModal({
  isOpen,
  onClose,
  token,
  sections = [],
  defaultSectionId = 'All',
  defaultEffectiveDate,
  onSuccess
}) {
  const [sectionId, setSectionId] = useState(defaultSectionId || 'All');
  const [effectiveDate, setEffectiveDate] = useState(defaultEffectiveDate || '');
  const [remarks, setRemarks] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [styleGroups, setStyleGroups] = useState([]);
  // Per-style increment settings: { [group_key]: { type: 'Percent' | 'Fixed', value: '' } }
  const [styleConfigs, setStyleConfigs] = useState({});
  // Per-item overrides & selection: { [itemKey]: { checked: boolean, type: 'Percent' | 'Fixed', value: '' } }
  const [itemStates, setItemStates] = useState({});
  const [expandedGroups, setExpandedGroups] = useState({});

  // Quick apply controls
  const [bulkType, setBulkType] = useState('Percent');
  const [bulkValue, setBulkValue] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const getItemKey = (item) =>
    `${item.section_id}-${item.style_id}-${item.process_id}-${item.color_id}`;

  useEffect(() => {
    if (isOpen) {
      const initSec = defaultSectionId ? String(defaultSectionId) : 'All';
      setSectionId(initSec);
      setEffectiveDate(defaultEffectiveDate || new Date().toISOString().split('T')[0]);
      setRemarks('');
      setBulkValue('');
      setSearchTerm('');
      setExpandedGroups({});
    }
  }, [isOpen, defaultSectionId, defaultEffectiveDate]);

  const fetchCandidates = async (sec = sectionId, effDate = effectiveDate) => {
    if (!isOpen) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (sec && sec !== 'All') params.append('section_id', sec);
      if (effDate) params.append('effective_date', effDate);

      const res = await fetch(`/api/piece-rates/increments/candidates?${params.toString()}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'স্টাইল লোড করতে ব্যর্থ হয়েছে');

      const groups = Array.isArray(data.styles) ? data.styles : [];
      setStyleGroups(groups);

      const initStyleConfigs = {};
      const initItemStates = {};
      groups.forEach((g) => {
        initStyleConfigs[g.group_key] = { type: 'Percent', value: '' };
        g.items.forEach((it) => {
          initItemStates[getItemKey(it)] = {
            checked: false,
            type: 'Percent',
            value: ''
          };
        });
      });
      setStyleConfigs(initStyleConfigs);
      setItemStates(initItemStates);
    } catch (err) {
      toast.error(err.message);
      setStyleGroups([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && effectiveDate) {
      fetchCandidates(sectionId, effectiveDate);
    }
  }, [isOpen, sectionId, effectiveDate]);

  const filteredGroups = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return styleGroups;
    return styleGroups.filter((g) => {
      if ((g.style_no || '').toLowerCase().includes(q)) return true;
      if ((g.section_name || '').toLowerCase().includes(q)) return true;
      return g.items.some(
        (it) =>
          (it.process_name || '').toLowerCase().includes(q) ||
          (it.color_name || '').toLowerCase().includes(q)
      );
    });
  }, [styleGroups, searchTerm]);

  const handleStyleConfigChange = (group, field, val) => {
    setStyleConfigs((prev) => ({
      ...prev,
      [group.group_key]: {
        ...(prev[group.group_key] || { type: 'Percent', value: '' }),
        [field]: val
      }
    }));

    setItemStates((prev) => {
      const next = { ...prev };
      const numericVal = parseFloat(val);
      group.items.forEach((it) => {
        const key = getItemKey(it);
        const cur = next[key] || { checked: false, type: 'Percent', value: '' };
        if (field === 'value') {
          next[key] = {
            ...cur,
            value: val,
            checked: !isNaN(numericVal) && numericVal > 0
          };
        } else {
          next[key] = { ...cur, [field]: val };
        }
      });
      return next;
    });
  };

  const handleToggleStyleCheck = (group) => {
    const allChecked = group.items.every((it) => itemStates[getItemKey(it)]?.checked);
    const targetChecked = !allChecked;
    setItemStates((prev) => {
      const next = { ...prev };
      group.items.forEach((it) => {
        const key = getItemKey(it);
        next[key] = {
          ...(next[key] || { type: 'Percent', value: '' }),
          checked: targetChecked
        };
      });
      return next;
    });
  };

  const handleItemChange = (itemKey, field, val) => {
    setItemStates((prev) => {
      const cur = prev[itemKey] || { checked: false, type: 'Percent', value: '' };
      if (field === 'value') {
        const num = parseFloat(val);
        return {
          ...prev,
          [itemKey]: { ...cur, value: val, checked: !isNaN(num) && num > 0 }
        };
      }
      return {
        ...prev,
        [itemKey]: { ...cur, [field]: val }
      };
    });
  };

  const handleApplyToAllVisible = () => {
    const num = parseFloat(bulkValue);
    if (isNaN(num) || num <= 0) {
      toast.error('দয়া করে ০ এর চেয়ে বড় একটি ইনক্রিমেন্ট মান লিখুন!');
      return;
    }

    setStyleConfigs((prev) => {
      const next = { ...prev };
      filteredGroups.forEach((g) => {
        next[g.group_key] = { type: bulkType, value: String(bulkValue) };
      });
      return next;
    });

    setItemStates((prev) => {
      const next = { ...prev };
      filteredGroups.forEach((g) => {
        g.items.forEach((it) => {
          next[getItemKey(it)] = {
            checked: true,
            type: bulkType,
            value: String(bulkValue)
          };
        });
      });
      return next;
    });

    toast.success(`${filteredGroups.length} টি স্টাইলে ${bulkValue}${bulkType === 'Percent' ? '%' : ' টাকা'} ইনক্রিমেন্ট বসানো হয়েছে`);
  };

  const handleClearAll = () => {
    setBulkValue('');
    setStyleConfigs((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((k) => {
        next[k] = { type: 'Percent', value: '' };
      });
      return next;
    });
    setItemStates((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((k) => {
        next[k] = { checked: false, type: 'Percent', value: '' };
      });
      return next;
    });
  };

  const selectedPayloadItems = useMemo(() => {
    const list = [];
    const styleSet = new Set();
    styleGroups.forEach((g) => {
      g.items.forEach((it) => {
        const st = itemStates[getItemKey(it)];
        const val = st ? parseFloat(st.value) : 0;
        if (st?.checked && !isNaN(val) && val > 0) {
          styleSet.add(g.group_key);
          list.push({
            section_id: it.section_id,
            style_id: it.style_id,
            process_id: it.process_id,
            color_id: it.color_id,
            source_piece_rate_id: it.source_piece_rate_id,
            increment_type: st.type || 'Percent',
            increment_value: val
          });
        }
      });
    });
    return { items: list, styleCount: styleSet.size };
  }, [styleGroups, itemStates]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!effectiveDate) {
      toast.error('অনুগ্রহ করে কার্যকর তারিখ নির্বাচন করুন!');
      return;
    }
    if (selectedPayloadItems.items.length === 0) {
      toast.error('ইনক্রিমেন্ট সংরক্ষণ করতে কমপক্ষে ১টি স্টাইলের ইনক্রিমেন্ট মান (০ এর বেশি) দিন!');
      return;
    }

    const confirmMsg = `আপনি কি ${selectedPayloadItems.styleCount} টি স্টাইলের মোট ${selectedPayloadItems.items.length} টি পিস রেটে ইনক্রিমেন্ট প্রয়োগ করতে চান?\nকার্যকর তারিখ: ${effectiveDate}`;
    if (!window.confirm(confirmMsg)) return;

    setSaving(true);
    try {
      const res = await fetch('/api/piece-rates/increments/apply', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          section_id: sectionId,
          effective_date: effectiveDate,
          remarks,
          items: selectedPayloadItems.items
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'ইনক্রিমেন্ট সংরক্ষণ ব্যর্থ হয়েছে');

      toast.success(data.message, { duration: 5000 });
      if (onSuccess) onSuccess(data.targetEffectiveDate || effectiveDate);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm">
      <div className="bg-[#111928] border border-white/10 rounded-2xl shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/6 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
              <TrendingUp size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">স্টাইলভিত্তিক পিস রেট ইনক্রিমেন্ট</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                প্রতিটি স্টাইলে শতাংশ (%) বা নির্দিষ্ট টাকা (BDT) ইনক্রিমেন্ট দিন — সম্পূর্ণ হিস্ট্রি ও রিভার্ট সুবিধাসহ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !saving && onClose()}
            className="text-slate-400 hover:text-slate-200 p-1.5 rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Filter & Config Bar */}
        <div className="px-5 py-3.5 bg-[#0d1424] border-b border-white/6 space-y-3 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 font-medium mb-1">সেকশন (Section)</label>
              <select
                className="w-full bg-[#0b0f19]/80 border border-white/10 rounded-lg py-2 px-2.5 text-slate-100 focus:outline-none focus:border-amber-500"
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
              >
                <option value="All">সকল সেকশন (All Sections)</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-400 font-medium mb-1">কার্যকর তারিখ (Effective Date) *</label>
              <input
                type="date"
                className="w-full bg-[#0b0f19]/80 border border-white/10 rounded-lg py-2 px-2.5 text-slate-100 focus:outline-none focus:border-amber-500"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                required
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-slate-400 font-medium mb-1">মন্তব্য / নোট (Remarks - ঐচ্ছিক)</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  className="flex-1 bg-[#0b0f19]/80 border border-white/10 rounded-lg py-2 px-3 text-slate-100 focus:outline-none focus:border-amber-500 placeholder:text-slate-500"
                  placeholder="যেমন: বার্ষিক ইনক্রিমেন্ট ২০২৬ / ম্যানেজমেন্ট অনুমোদন..."
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => fetchCandidates(sectionId, effectiveDate)}
                  disabled={loading}
                  className="px-3 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-slate-300 flex items-center gap-1.5 cursor-pointer shrink-0"
                  title="পুনরায় লোড করুন"
                >
                  <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                  <span>রিফ্রেশ</span>
                </button>
              </div>
            </div>
          </div>

          {/* Quick Bulk Apply + Search Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-white/6 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-amber-400 font-semibold flex items-center gap-1">
                <Sparkles size={13} />
                <span>সব স্টাইলে একসাথে:</span>
              </span>
              <select
                className="bg-[#0b0f19]/80 border border-white/10 rounded-lg py-1.5 px-2 text-slate-100 focus:outline-none focus:border-amber-500"
                value={bulkType}
                onChange={(e) => setBulkType(e.target.value)}
              >
                <option value="Percent">শতাংশ (%)</option>
                <option value="Fixed">নির্দিষ্ট টাকা (BDT)</option>
              </select>
              <input
                type="number"
                step="0.01"
                min="0"
                className="w-24 bg-[#0b0f19]/80 border border-white/10 rounded-lg py-1.5 px-2.5 text-slate-100 focus:outline-none focus:border-amber-500 placeholder:text-slate-500"
                placeholder={bulkType === 'Percent' ? 'যেমন: 5' : 'যেমন: 2.00'}
                value={bulkValue}
                onChange={(e) => setBulkValue(e.target.value)}
              />
              <button
                type="button"
                onClick={handleApplyToAllVisible}
                disabled={filteredGroups.length === 0}
                className="bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 font-semibold py-1.5 px-3 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
              >
                সবার জন্য বসান
              </button>
              <button
                type="button"
                onClick={handleClearAll}
                className="bg-white/5 hover:bg-white/10 border border-white/10 text-slate-400 hover:text-slate-200 py-1.5 px-2.5 rounded-lg transition-colors cursor-pointer"
              >
                ক্লিয়ার
              </button>
            </div>

            <div className="relative w-full sm:w-56">
              <input
                type="text"
                className="w-full bg-[#0b0f19]/80 border border-white/10 rounded-lg py-1.5 pl-8 pr-3 text-slate-100 text-xs focus:outline-none focus:border-sky-500 placeholder:text-slate-500"
                placeholder="স্টাইল বা প্রসেস খুঁজুন..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            </div>
          </div>
        </div>

        {/* Style List Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {loading ? (
            <div className="py-16 text-center text-slate-400 flex flex-col items-center gap-2">
              <Loader2 size={24} className="animate-spin text-amber-400" />
              <span className="text-xs">স্টাইল ও বর্তমান রেট লোড হচ্ছে...</span>
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="py-14 text-center text-slate-400 space-y-1.5">
              <AlertCircle size={26} className="mx-auto text-slate-500" />
              <p className="text-sm font-medium text-slate-300">কোনো পিস রেট পাওয়া যায়নি</p>
              <p className="text-xs text-slate-500">নির্বাচিত সেকশনে কার্যকর তারিখের মধ্যে কোনো পিস রেট সেটআপ করা নেই।</p>
            </div>
          ) : (
            filteredGroups.map((group) => {
              const cfg = styleConfigs[group.group_key] || { type: 'Percent', value: '' };
              const isExpanded = !!expandedGroups[group.group_key];
              const checkedCount = group.items.filter((it) => itemStates[getItemKey(it)]?.checked).length;
              const allChecked = checkedCount === group.items.length && group.items.length > 0;

              const currentRates = group.items.map((it) => it.current_rate);
              const previewRates = group.items.map((it) => {
                const st = itemStates[getItemKey(it)];
                if (st?.checked) return calcNewRate(it.current_rate, st.type, st.value);
                return it.current_rate;
              });

              const hasAnyChange = group.items.some((it) => {
                const st = itemStates[getItemKey(it)];
                return st?.checked && parseFloat(st.value) > 0;
              });

              const actionsSet = new Set(group.items.map((it) => it.will_action));
              const actionBadge =
                actionsSet.size === 1
                  ? actionsSet.has('UPDATED')
                    ? { text: 'মাসিক আপডেট', cls: 'bg-amber-500/10 text-amber-300 border-amber-500/20' }
                    : { text: 'নতুন মাস তৈরি', cls: 'bg-sky-500/10 text-sky-300 border-sky-500/20' }
                  : { text: 'তৈরি + আপডেট', cls: 'bg-violet-500/10 text-violet-300 border-violet-500/20' };

              return (
                <div
                  key={group.group_key}
                  className={`border rounded-xl transition-colors overflow-hidden ${
                    hasAnyChange
                      ? 'border-amber-500/35 bg-amber-500/[0.04]'
                      : 'border-white/8 bg-[#18223c]/50'
                  }`}
                >
                  {/* Style Header Row */}
                  <div className="px-3.5 py-2.5 flex flex-wrap items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => handleToggleStyleCheck(group)}
                      className="text-slate-300 hover:text-amber-400 cursor-pointer shrink-0"
                      title="স্টাইল নির্বাচন / বাতিল করুন"
                    >
                      {allChecked ? (
                        <CheckSquare size={17} className="text-amber-400" />
                      ) : (
                        <Square size={17} className={checkedCount > 0 ? 'text-amber-300' : 'text-slate-500'} />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedGroups((prev) => ({
                          ...prev,
                          [group.group_key]: !prev[group.group_key]
                        }))
                      }
                      className="text-slate-400 hover:text-slate-200 p-0.5 rounded cursor-pointer shrink-0"
                      title="প্রসেস ও কালার বিস্তারিত দেখুন"
                    >
                      {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </button>

                    {/* Style Info */}
                    <div className="min-w-[170px] flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sky-300 bg-sky-500/10 border border-sky-500/20 px-2 py-0.5 rounded">
                          {group.style_no}
                        </span>
                        <span className="text-slate-400 text-[11px]">{group.section_name}</span>
                        <span className="text-[10px] text-slate-400 bg-white/5 px-1.5 py-0.5 rounded">
                          {group.item_count} টি আইটেম
                        </span>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded border ${actionBadge.cls}`}>
                          {actionBadge.text}
                        </span>
                      </div>
                    </div>

                    {/* Current Rate */}
                    <div className="text-right min-w-[95px]">
                      <div className="text-[10px] text-slate-500">বর্তমান রেট</div>
                      <div className="font-semibold text-slate-300">{formatRateRange(currentRates)} ৳</div>
                    </div>

                    {/* Per-style Increment Controls */}
                    <div className="flex items-center gap-1.5">
                      <select
                        className="bg-[#0b0f19]/80 border border-white/10 rounded-lg py-1.5 px-2 text-slate-200 text-xs focus:outline-none focus:border-amber-500"
                        value={cfg.type}
                        onChange={(e) => handleStyleConfigChange(group, 'type', e.target.value)}
                      >
                        <option value="Percent">%</option>
                        <option value="Fixed">৳ (টাকা)</option>
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="w-24 bg-[#0b0f19]/80 border border-white/10 rounded-lg py-1.5 px-2.5 text-slate-100 text-xs focus:outline-none focus:border-amber-500 placeholder:text-slate-500"
                        placeholder="ইনক্রিমেন্ট"
                        value={cfg.value}
                        onChange={(e) => handleStyleConfigChange(group, 'value', e.target.value)}
                      />
                    </div>

                    {/* New Rate Preview */}
                    <div className="text-right min-w-[105px]">
                      <div className="text-[10px] text-slate-500">নতুন রেট</div>
                      <div className={`font-bold ${hasAnyChange ? 'text-emerald-400' : 'text-slate-400'}`}>
                        {formatRateRange(previewRates)} ৳
                      </div>
                    </div>
                  </div>

                  {/* Expanded Process & Color Breakdown */}
                  {isExpanded && (
                    <div className="border-t border-white/6 bg-[#0b0f19]/60 overflow-x-auto">
                      <table className="w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="border-b border-white/6 text-slate-400 bg-white/[0.02]">
                            <th className="py-2 px-3 w-8"></th>
                            <th className="py-2 px-3">প্রসেস</th>
                            <th className="py-2 px-3">রং (Color)</th>
                            <th className="py-2 px-3">ধরন</th>
                            <th className="py-2 px-3 text-right">বর্তমান রেট</th>
                            <th className="py-2 px-3 text-center">ইনক্রিমেন্ট</th>
                            <th className="py-2 px-3 text-right">নতুন রেট</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {group.items.map((it) => {
                            const key = getItemKey(it);
                            const st = itemStates[key] || { checked: false, type: 'Percent', value: '' };
                            const newRate = st.checked ? calcNewRate(it.current_rate, st.type, st.value) : it.current_rate;
                            const diff = Number((newRate - it.current_rate).toFixed(2));

                            return (
                              <tr key={key} className="hover:bg-white/[0.02]">
                                <td className="py-2 px-3">
                                  <input
                                    type="checkbox"
                                    checked={!!st.checked}
                                    onChange={(e) => handleItemChange(key, 'checked', e.target.checked)}
                                    className="accent-amber-500 cursor-pointer"
                                  />
                                </td>
                                <td className="py-2 px-3 text-slate-200 font-medium">{it.process_name}</td>
                                <td className="py-2 px-3 text-sky-400">{it.color_name}</td>
                                <td className="py-2 px-3">
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] ${
                                      it.will_action === 'UPDATED'
                                        ? 'bg-amber-500/10 text-amber-300'
                                        : 'bg-sky-500/10 text-sky-300'
                                    }`}
                                  >
                                    {it.will_action === 'UPDATED' ? 'আপডেট' : 'নতুন'}
                                  </span>
                                </td>
                                <td className="py-2 px-3 text-right text-slate-300">
                                  {it.current_rate.toFixed(2)} ৳
                                </td>
                                <td className="py-2 px-3">
                                  <div className="flex items-center justify-center gap-1">
                                    <select
                                      className="bg-[#111928] border border-white/10 rounded py-1 px-1.5 text-slate-200 text-[11px]"
                                      value={st.type}
                                      onChange={(e) => handleItemChange(key, 'type', e.target.value)}
                                    >
                                      <option value="Percent">%</option>
                                      <option value="Fixed">৳</option>
                                    </select>
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      className="w-20 bg-[#111928] border border-white/10 rounded py-1 px-2 text-slate-100 text-[11px]"
                                      placeholder="0.00"
                                      value={st.value}
                                      onChange={(e) => handleItemChange(key, 'value', e.target.value)}
                                    />
                                  </div>
                                </td>
                                <td className="py-2 px-3 text-right font-bold">
                                  <span className={diff > 0 ? 'text-emerald-400' : 'text-slate-400'}>
                                    {newRate.toFixed(2)} ৳
                                  </span>
                                  {diff > 0 && (
                                    <span className="ml-1 text-[10px] text-amber-300">(+{diff.toFixed(2)})</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#0d1424] border-t border-white/6 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-300 flex items-center gap-3 flex-wrap">
            <span>
              নির্বাচিত স্টাইল: <strong className="text-amber-400">{selectedPayloadItems.styleCount} টি</strong>
            </span>
            <span className="text-slate-600">|</span>
            <span>
              মোট পিস রেট আইটেম: <strong className="text-emerald-400">{selectedPayloadItems.items.length} টি</strong>
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => !saving && onClose()}
              disabled={saving}
              className="px-4 py-2 text-slate-400 hover:text-slate-200 hover:bg-white/5 rounded-lg transition-colors text-xs cursor-pointer"
            >
              বাতিল
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving || selectedPayloadItems.items.length === 0}
              className="bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white font-semibold py-2 px-5 rounded-lg shadow-lg shadow-amber-500/20 transition-all text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {saving ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>সংরক্ষণ হচ্ছে...</span>
                </>
              ) : (
                <>
                  <TrendingUp size={14} />
                  <span>ইনক্রিমেন্ট সংরক্ষণ করুন</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
