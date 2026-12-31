import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calculator, Calendar, Layers, Search, CheckCircle2, AlertCircle,
  Save, ChevronDown, ChevronUp, Users, Banknote, RotateCcw
} from 'lucide-react';
import toast from 'react-hot-toast';

const MONTH_OPTIONS = [
  { value: 1, label: '1 - January (জানুয়ারি)' },
  { value: 2, label: '2 - February (ফেব্রুয়ারি)' },
  { value: 3, label: '3 - March (মার্চ)' },
  { value: 4, label: '4 - April (এপ্রিল)' },
  { value: 5, label: '5 - May (মে)' },
  { value: 6, label: '6 - June (জুন)' },
  { value: 7, label: '7 - July (জুলাই)' },
  { value: 8, label: '8 - August (আগস্ট)' },
  { value: 9, label: '9 - September (সেপ্টেম্বর)' },
  { value: 10, label: '10 - October (অক্টোবর)' },
  { value: 11, label: '11 - November (নভেম্বর)' },
  { value: 12, label: '12 - December (ডিসেম্বর)' }
];

const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const getFirstDayOfCurrentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
};

const getTodayDate = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export default function SalaryProcess({ token }) {
  const navigate = useNavigate();
  const [sections, setSections] = useState([]);
  const [blocks, setBlocks] = useState(['Nil']);

  const initialFrom = getFirstDayOfCurrentMonth();
  const [sectionId, setSectionId] = useState('All');
  const [block, setBlock] = useState('All');
  const [fromDate, setFromDate] = useState(initialFrom);
  const [toDate, setToDate] = useState(getTodayDate());
  const [salaryYear, setSalaryYear] = useState(() => parseInt(initialFrom.split('-')[0], 10));
  const [salaryMonth, setSalaryMonth] = useState(() => parseInt(initialFrom.split('-')[1], 10));
  const [remarks, setRemarks] = useState(() => {
    const [y, m] = initialFrom.split('-').map(Number);
    return `Production-${MONTH_NAMES_EN[m - 1]}-${String(y).slice(-2)}`;
  });
  const [remarksEdited, setRemarksEdited] = useState(false);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [workers, setWorkers] = useState([]);
  const [workerSearch, setWorkerSearch] = useState('');
  const [expandedCard, setExpandedCard] = useState(null);
  const [showMissingRates, setShowMissingRates] = useState(false);
  const [replaceExisting, setReplaceExisting] = useState(true);

  useEffect(() => {
    fetch('/api/sections', { headers: { 'Authorization': `Bearer ${token}` } })
      .then(res => res.json())
      .then(data => setSections(Array.isArray(data) ? data : []))
      .catch(console.error);
  }, [token]);

  useEffect(() => {
    fetch(`/api/salary/blocks?section_id=${encodeURIComponent(sectionId)}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    })
      .then(res => res.json())
      .then(data => setBlocks(Array.isArray(data?.blocks) ? data.blocks : ['Nil']))
      .catch(console.error);
  }, [sectionId, token]);

  useEffect(() => {
    if (!remarksEdited) {
      const mName = MONTH_NAMES_EN[salaryMonth - 1] || String(salaryMonth);
      setRemarks(`Production-${mName}-${String(salaryYear).slice(-2)}`);
    }
  }, [salaryYear, salaryMonth, remarksEdited]);

  const handleFromDateChange = (val) => {
    setFromDate(val);
    if (val && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
      const [y, m] = val.split('-').map(Number);
      setSalaryYear(y);
      setSalaryMonth(m);
    }
  };

  const handlePreview = async (e) => {
    if (e) e.preventDefault();
    if (!fromDate || !toDate) {
      toast.error('দয়া করে শুরুর ও শেষের তারিখ নির্বাচন করুন!');
      return;
    }

    setPreviewLoading(true);
    setExpandedCard(null);
    setShowMissingRates(false);

    try {
      const res = await fetch('/api/salary/preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          section_id: sectionId,
          block,
          from_date: fromDate,
          to_date: toDate
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'প্রিভিউ লোড করতে ব্যর্থ হয়েছে');

      setPreviewData(data);
      setWorkers(Array.isArray(data.workers) ? data.workers : []);
      setReplaceExisting(!!data.existing_batch);

      if (!data.workers || data.workers.length === 0) {
        toast.error('নির্বাচিত সেকশন, ব্লক ও তারিখে কোনো প্রোডাকশন ডাটা পাওয়া যায়নি!');
      } else {
        toast.success(`${data.workers.length} জন ওয়ার্কারের প্রোডাকশন ও রেট হিসাব করা হয়েছে!`);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleWorkerFieldChange = (cardNo, field, rawVal) => {
    setWorkers(prev => prev.map(w => {
      if (w.card_no !== cardNo) return w;
      const numVal = field === 'attendance_days'
        ? (parseInt(rawVal, 10) || 0)
        : (parseFloat(rawVal) || 0);
      const safeVal = Math.max(0, numVal);
      const updated = { ...w, [field]: safeVal };
      const gross = Number((
        Math.round(Number(updated.prod_wage || 0)) +
        Number(updated.attn_bonus || 0) +
        Number(updated.prod_bonus || 0) +
        Number(updated.no_work || 0) +
        Number(updated.min_wages_adj || 0)
      ).toFixed(2));
      const net = Number(Math.max(0, gross - Number(updated.deduction || 0)).toFixed(2));
      return { ...updated, gross_pay: gross, net_pay: net };
    }));
  };

  const handleProcessAndSave = async () => {
    if (!previewData || workers.length === 0) {
      toast.error('প্রথমে প্রোডাকশন ও রেট প্রিভিউ লোড করুন!');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/salary/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          section_id: previewData.section_id,
          section_name: previewData.section_name,
          block: previewData.block,
          from_date: previewData.from_date,
          to_date: previewData.to_date,
          salary_year: salaryYear,
          salary_month: salaryMonth,
          remarks,
          replace_batch_id: (previewData.existing_batch && replaceExisting) ? previewData.existing_batch.id : null,
          workers
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'স্যালারী সংরক্ষণ করতে সমস্যা হয়েছে');

      toast.success(data.message || 'স্যালারী সফলভাবে প্রসেস ও সংরক্ষণ করা হয়েছে!');
      navigate('/dashboard/salary-sheets');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    const defFrom = getFirstDayOfCurrentMonth();
    setSectionId('All');
    setBlock('All');
    setFromDate(defFrom);
    setToDate(getTodayDate());
    const [y, m] = defFrom.split('-').map(Number);
    setSalaryYear(y);
    setSalaryMonth(m);
    setRemarksEdited(false);
    setPreviewData(null);
    setWorkers([]);
    setWorkerSearch('');
    setExpandedCard(null);
  };

  const filteredWorkers = workers.filter(w => {
    if (!workerSearch.trim()) return true;
    const q = workerSearch.toLowerCase().trim();
    return (
      String(w.card_no || '').toLowerCase().includes(q) ||
      String(w.employee_name || '').toLowerCase().includes(q) ||
      String(w.designation || '').toLowerCase().includes(q)
    );
  });

  const liveTotals = workers.reduce((acc, w) => {
    acc.pcs += Number(w.total_pcs || 0);
    acc.prodWage += Number(w.prod_wage || 0);
    acc.gross += Number(w.gross_pay || 0);
    acc.net += Number(w.net_pay || 0);
    return acc;
  }, { pcs: 0, prodWage: 0, gross: 0, net: 0 });

  return (
    <div className="space-y-6">
      {/* Process Filter & Configuration Card */}
      <div className="bg-[#18223c]/75 backdrop-blur-md border border-white/6 rounded-2xl p-6 shadow-xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/6 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
              <Calculator size={18} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">স্যালারী প্রসেস কনফিগারেশন</h3>
              <p className="text-xs text-slate-400">সেকশন, ব্লক ও তারিখ অনুযায়ী প্রোডাকশন ডাটা রেট দিয়ে হিসাব করুন</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleReset}
            className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 font-semibold rounded-lg text-xs transition-colors flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
          >
            <RotateCcw size={13} />
            <span>রিসেট</span>
          </button>
        </div>

        <form onSubmit={handlePreview} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
          {/* Section */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">সেকশন (Section)</label>
            <select
              className="w-full bg-[#0b0f19]/60 border border-white/10 rounded-xl py-2.5 px-3 text-slate-100 text-xs focus:outline-none focus:border-sky-500 transition-colors"
              value={sectionId}
              onChange={(e) => {
                setSectionId(e.target.value);
                setBlock('All');
              }}
            >
              <option value="All">-- সকল সেকশন --</option>
              {sections.map(sec => (
                <option key={sec.id} value={sec.id}>{sec.name} ({sec.code})</option>
              ))}
            </select>
          </div>

          {/* Block */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">ব্লক (Block)</label>
            <select
              className="w-full bg-[#0b0f19]/60 border border-white/10 rounded-xl py-2.5 px-3 text-slate-100 text-xs focus:outline-none focus:border-sky-500 transition-colors"
              value={block}
              onChange={(e) => setBlock(e.target.value)}
            >
              <option value="All">-- সকল ব্লক (All) --</option>
              {blocks.map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>

          {/* From Date */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">তারিখ (হতে) *</label>
            <input
              type="date"
              className="w-full bg-[#0b0f19]/60 border border-white/10 rounded-xl py-2.5 px-3 text-slate-100 text-xs focus:outline-none focus:border-sky-500 transition-colors"
              value={fromDate}
              onChange={(e) => handleFromDateChange(e.target.value)}
              required
            />
          </div>

          {/* To Date */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">তারিখ (পর্যন্ত) *</label>
            <input
              type="date"
              className="w-full bg-[#0b0f19]/60 border border-white/10 rounded-xl py-2.5 px-3 text-slate-100 text-xs focus:outline-none focus:border-sky-500 transition-colors"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              required
            />
          </div>

          {/* Salary Year */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">স্যালারী বছর</label>
            <input
              type="number"
              className="w-full bg-[#0b0f19]/60 border border-white/10 rounded-xl py-2.5 px-3 text-slate-100 text-xs focus:outline-none focus:border-sky-500 transition-colors"
              value={salaryYear}
              onChange={(e) => setSalaryYear(parseInt(e.target.value, 10) || new Date().getFullYear())}
              min="2020"
              max="2099"
            />
          </div>

          {/* Salary Month */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">স্যালারী মাস (সংখ্যা)</label>
            <select
              className="w-full bg-[#0b0f19]/60 border border-white/10 rounded-xl py-2.5 px-3 text-slate-100 text-xs focus:outline-none focus:border-sky-500 transition-colors"
              value={salaryMonth}
              onChange={(e) => setSalaryMonth(parseInt(e.target.value, 10))}
            >
              {MONTH_OPTIONS.map(m => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </div>

          {/* Remarks */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">রিমার্কস (Remarks)</label>
            <input
              type="text"
              className="w-full bg-[#0b0f19]/60 border border-white/10 rounded-xl py-2.5 px-3 text-slate-100 text-xs focus:outline-none focus:border-sky-500 transition-colors"
              value={remarks}
              onChange={(e) => {
                setRemarks(e.target.value);
                setRemarksEdited(true);
              }}
              placeholder="Production-November-26"
            />
          </div>

          {/* Preview Button */}
          <div>
            <button
              type="submit"
              disabled={previewLoading}
              className="w-full bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 disabled:opacity-60 text-white font-bold py-2.5 px-4 rounded-xl shadow-lg shadow-sky-500/15 transition-all cursor-pointer text-xs flex items-center justify-center gap-2"
            >
              <Calculator size={15} />
              <span>{previewLoading ? 'হিসাব হচ্ছে...' : 'প্রোডাকশন ও রেট প্রিভিউ'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Preview Results */}
      {previewData && (
        <div className="space-y-4">
          {/* Existing Batch Warning */}
          {previewData.existing_batch && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-200">
              <div className="flex items-start gap-2.5">
                <AlertCircle size={18} className="text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">এই সেকশন, ব্লক ও তারিখের জন্য ইতিমধ্যে একটি প্রসেসকৃত স্যালারী শিট (#{previewData.existing_batch.id}) রয়েছে।</div>
                  <div className="text-amber-300/80 mt-0.5">
                    আগের শিট: {previewData.existing_batch.total_workers} জন ওয়ার্কার | নেট পে: {Number(previewData.existing_batch.total_net_pay).toLocaleString()} BDT
                  </div>
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer font-semibold shrink-0 bg-[#0b0f19]/50 px-3 py-1.5 rounded-lg border border-amber-500/20">
                <input
                  type="checkbox"
                  checked={replaceExisting}
                  onChange={(e) => setReplaceExisting(e.target.checked)}
                  className="accent-amber-500"
                />
                <span>আগেরটি রিপ্লেস করে নতুন করে সেভ করুন</span>
              </label>
            </div>
          )}

          {/* Missing Piece Rates Warning */}
          {previewData.missing_rate_count > 0 && (
            <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-4 text-xs text-rose-200 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-rose-300">
                  <AlertCircle size={16} />
                  <span>সতর্কতা: {previewData.missing_rate_count} টি স্টাইল/প্রসেস/কালার এর পিস রেট সেট করা নেই (রেট = 0.00 হিসেবে হিসাব হয়েছে)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMissingRates(!showMissingRates)}
                  className="text-rose-300 hover:text-white underline cursor-pointer font-semibold"
                >
                  {showMissingRates ? 'লুকান' : 'তালিকা দেখুন'}
                </button>
              </div>
              {showMissingRates && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-rose-500/20">
                  {previewData.missing_rate_details.map((m, i) => (
                    <div key={i} className="bg-[#0b0f19]/50 rounded-lg px-3 py-1.5 text-[11px] border border-rose-500/15">
                      <span className="font-bold text-sky-300">{m.style_no}</span> | {m.process_name} | <span className="text-rose-300">{m.color_name}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#18223c]/75 border border-white/6 rounded-xl p-4">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Users size={13} className="text-sky-400" />
                <span>মোট ওয়ার্কার</span>
              </div>
              <div className="text-xl font-bold text-slate-100 mt-1">{workers.length} জন</div>
            </div>
            <div className="bg-[#18223c]/75 border border-white/6 rounded-xl p-4">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Layers size={13} className="text-cyan-400" />
                <span>মোট প্রোডাকশন পিস</span>
              </div>
              <div className="text-xl font-bold text-cyan-300 mt-1">{Number(liveTotals.pcs.toFixed(2)).toLocaleString()} pcs</div>
            </div>
            <div className="bg-[#18223c]/75 border border-white/6 rounded-xl p-4">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Banknote size={13} className="text-amber-400" />
                <span>প্রোডাকশন ওয়েজ (Rate × Pcs)</span>
              </div>
              <div className="text-xl font-bold text-amber-300 mt-1">{Math.round(liveTotals.prodWage).toLocaleString()} BDT</div>
            </div>
            <div className="bg-[#18223c]/75 border border-emerald-500/20 rounded-xl p-4">
              <div className="text-[11px] text-emerald-300/80 flex items-center gap-1.5">
                <CheckCircle2 size={13} className="text-emerald-400" />
                <span>সর্বমোট নেট পে (Net Pay)</span>
              </div>
              <div className="text-xl font-bold text-emerald-400 mt-1">{Number(liveTotals.net.toFixed(2)).toLocaleString()} BDT</div>
            </div>
          </div>

          {/* Worker Preview & Allowance Adjustment Table */}
          <div className="bg-[#18223c]/75 backdrop-blur-md border border-white/6 rounded-2xl shadow-xl overflow-hidden">
            <div className="p-4 border-b border-white/6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-slate-100">
                  ওয়ার্কার ভিত্তিক স্যালারী প্রিভিউ — {previewData.section_name} (ব্লক: {previewData.block})
                </h4>
                <p className="text-[11px] text-slate-400">
                  প্রয়োজনে হাজিরা ও বোনাস/কর্তন ঘরে সংখ্যা বসিয়ে সরাসরি নেট স্যালারী সমন্বয় করতে পারবেন
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="relative w-56">
                  <input
                    type="text"
                    className="w-full bg-[#0b0f19]/70 border border-white/10 rounded-xl py-1.5 pl-8 pr-3 text-slate-100 text-xs focus:outline-none focus:border-sky-500"
                    placeholder="কার্ড নং বা নাম খুঁজুন..."
                    value={workerSearch}
                    onChange={(e) => setWorkerSearch(e.target.value)}
                  />
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                </div>

                {workers.length > 0 && (
                  <button
                    type="button"
                    onClick={handleProcessAndSave}
                    disabled={saving}
                    className="bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 disabled:opacity-60 text-white font-bold py-2 px-5 rounded-xl shadow-lg shadow-emerald-500/15 transition-all cursor-pointer text-xs flex items-center gap-2"
                  >
                    <Save size={15} />
                    <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'স্যালারী প্রসেস ও সংরক্ষণ করুন'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 bg-[#131b2e]">
                  <tr className="border-b border-white/10 text-slate-300 font-semibold">
                    <th className="py-3 px-3 text-center">#</th>
                    <th className="py-3 px-3">কার্ড নং</th>
                    <th className="py-3 px-3">নাম ও পদবী</th>
                    <th className="py-3 px-3 text-center">ব্লক</th>
                    <th className="py-3 px-3 text-right">মোট পিস</th>
                    <th className="py-3 px-3 text-right">প্রোডাকশন ওয়েজ</th>
                    <th className="py-3 px-2 text-center">হাজিরা</th>
                    <th className="py-3 px-2 text-center">হাজিরা বোনাস</th>
                    <th className="py-3 px-2 text-center">প্রোড. বোনাস</th>
                    <th className="py-3 px-2 text-center">নো ওয়ার্ক</th>
                    <th className="py-3 px-2 text-center">মিন. এডজাস্ট</th>
                    <th className="py-3 px-2 text-center">কর্তন</th>
                    <th className="py-3 px-3 text-right">নেট পে (BDT)</th>
                    <th className="py-3 px-3 text-center">বিস্তারিত</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredWorkers.length === 0 ? (
                    <tr>
                      <td colSpan="14" className="py-10 text-center text-slate-400">
                        কোনো ওয়ার্কার পাওয়া যায়নি
                      </td>
                    </tr>
                  ) : (
                    filteredWorkers.map((w, idx) => {
                      const isExpanded = expandedCard === w.card_no;
                      return (
                        <React.Fragment key={w.card_no}>
                          <tr className="hover:bg-white/2 transition-colors">
                            <td className="py-2.5 px-3 text-center text-slate-500">{idx + 1}</td>
                            <td className="py-2.5 px-3 font-mono font-bold text-sky-400">{w.card_no}</td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-100">{w.employee_name}</div>
                              <div className="text-[10px] text-slate-400">{w.designation}</div>
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span className="px-2 py-0.5 rounded bg-violet-500/10 text-violet-300 border border-violet-500/20 text-[10px]">
                                {w.block || 'Nil'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right text-cyan-300 font-semibold">{w.total_pcs.toFixed(2)}</td>
                            <td className="py-2.5 px-3 text-right font-bold text-amber-300">{Math.round(Number(w.prod_wage || 0))}</td>
                            <td className="py-2 px-1.5">
                              <input
                                type="number"
                                min="0"
                                className="w-14 bg-[#0b0f19]/70 border border-white/10 rounded py-1 px-1.5 text-center text-slate-100 focus:outline-none focus:border-sky-500"
                                value={w.attendance_days}
                                onChange={(e) => handleWorkerFieldChange(w.card_no, 'attendance_days', e.target.value)}
                              />
                            </td>
                            <td className="py-2 px-1.5">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                className="w-18 bg-[#0b0f19]/70 border border-white/10 rounded py-1 px-1.5 text-right text-slate-100 focus:outline-none focus:border-sky-500"
                                value={w.attn_bonus}
                                onChange={(e) => handleWorkerFieldChange(w.card_no, 'attn_bonus', e.target.value)}
                              />
                            </td>
                            <td className="py-2 px-1.5">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                className="w-18 bg-[#0b0f19]/70 border border-white/10 rounded py-1 px-1.5 text-right text-slate-100 focus:outline-none focus:border-sky-500"
                                value={w.prod_bonus}
                                onChange={(e) => handleWorkerFieldChange(w.card_no, 'prod_bonus', e.target.value)}
                              />
                            </td>
                            <td className="py-2 px-1.5">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                className="w-18 bg-[#0b0f19]/70 border border-white/10 rounded py-1 px-1.5 text-right text-slate-100 focus:outline-none focus:border-sky-500"
                                value={w.no_work}
                                onChange={(e) => handleWorkerFieldChange(w.card_no, 'no_work', e.target.value)}
                              />
                            </td>
                            <td className="py-2 px-1.5">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                className="w-18 bg-[#0b0f19]/70 border border-white/10 rounded py-1 px-1.5 text-right text-slate-100 focus:outline-none focus:border-sky-500"
                                value={w.min_wages_adj}
                                onChange={(e) => handleWorkerFieldChange(w.card_no, 'min_wages_adj', e.target.value)}
                              />
                            </td>
                            <td className="py-2 px-1.5">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                className="w-18 bg-[#0b0f19]/70 border border-white/10 rounded py-1 px-1.5 text-right text-rose-300 focus:outline-none focus:border-rose-500"
                                value={w.deduction}
                                onChange={(e) => handleWorkerFieldChange(w.card_no, 'deduction', e.target.value)}
                              />
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-emerald-400 text-sm">
                              {w.net_pay.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => setExpandedCard(isExpanded ? null : w.card_no)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 cursor-pointer text-[11px]"
                              >
                                {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                <span>বিস্তারিত</span>
                              </button>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr className="bg-[#0b0f19]/60">
                              <td colSpan="14" className="p-3">
                                <div className="rounded-xl border border-white/10 overflow-hidden">
                                  <table className="w-full text-[11px]">
                                    <thead className="bg-[#131b2e] text-slate-400">
                                      <tr>
                                        <th className="py-2 px-3 text-left">স্টাইল</th>
                                        <th className="py-2 px-3 text-left">প্রসেস</th>
                                        <th className="py-2 px-3 text-left">কালার</th>
                                        <th className="py-2 px-3 text-right">মোট পিস</th>
                                        <th className="py-2 px-3 text-right">রেট</th>
                                        <th className="py-2 px-3 text-right">এমাউন্ট</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-white/5">
                                      {w.breakdown.map((b, bi) => (
                                        <tr key={bi}>
                                          <td className="py-1.5 px-3 font-bold text-sky-300">{b.styleNo}</td>
                                          <td className="py-1.5 px-3 text-slate-300">{b.processName}</td>
                                          <td className="py-1.5 px-3 text-slate-300">{b.colorName}</td>
                                          <td className="py-1.5 px-3 text-right text-cyan-300">{Number(b.totalPcs).toFixed(2)}</td>
                                          <td className={`py-1.5 px-3 text-right font-semibold ${Number(b.rate) === 0 ? 'text-rose-400' : 'text-amber-300'}`}>
                                            {Number(b.rate).toFixed(2)}
                                          </td>
                                          <td className="py-1.5 px-3 text-right font-bold text-emerald-400">{Number(b.amount).toFixed(2)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
