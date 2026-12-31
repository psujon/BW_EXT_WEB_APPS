import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ClipboardList, Printer, FileSpreadsheet, Download, Trash2, Eye,
  Search, XCircle, Save, Calculator, ChevronDown, ChevronUp, Calendar
} from 'lucide-react';
import toast from 'react-hot-toast';

const getFirstDayOfCurrentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
};

const getTodayDate = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export default function SalarySheets({ token }) {
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [summaryStartDate, setSummaryStartDate] = useState(getFirstDayOfCurrentMonth);
  const [summaryEndDate, setSummaryEndDate] = useState(getTodayDate);

  // Detail / Edit Modal State
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [details, setDetails] = useState([]);
  const [batchStatus, setBatchStatus] = useState('Processed');
  const [batchRemarks, setBatchRemarks] = useState('');
  const [detailSearch, setDetailSearch] = useState('');
  const [expandedDetailId, setExpandedDetailId] = useState(null);
  const [savingBatch, setSavingBatch] = useState(false);

  const fetchBatches = () => {
    setLoading(true);
    fetch('/api/salary/batches', {
      headers: { 'Authorization': `Bearer ${token}` }
    })
      .then(res => res.json())
      .then(data => {
        setBatches(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch(err => {
        console.error('Error fetching salary batches:', err);
        toast.error('স্যালারী শিট তালিকা লোড করতে ব্যর্থ হয়েছে');
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchBatches();
  }, [token]);

  const handleOpenBatch = async (batchId) => {
    try {
      const res = await fetch(`/api/salary/batches/${batchId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'স্যালারী শিট লোড করতে সমস্যা হয়েছে');

      setSelectedBatch(data);
      setDetails(Array.isArray(data.details) ? data.details : []);
      setBatchStatus(data.status || 'Processed');
      setBatchRemarks(data.remarks || '');
      setDetailSearch('');
      setExpandedDetailId(null);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDetailFieldChange = (detailId, field, rawVal) => {
    setDetails(prev => prev.map(d => {
      if (d.id !== detailId) return d;
      const numVal = field === 'attendance_days'
        ? (parseInt(rawVal, 10) || 0)
        : (parseFloat(rawVal) || 0);
      const safeVal = Math.max(0, numVal);
      const updated = { ...d, [field]: safeVal };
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

  const handleSaveBatchUpdates = async () => {
    if (!selectedBatch) return;
    setSavingBatch(true);
    try {
      const res = await fetch(`/api/salary/batches/${selectedBatch.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          status: batchStatus,
          remarks: batchRemarks,
          details
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'আপডেট করতে সমস্যা হয়েছে');

      toast.success(data.message || 'স্যালারী শিট সফলভাবে আপডেট হয়েছে!');
      if (data.batch) {
        setSelectedBatch(data.batch);
        setDetails(data.batch.details || []);
      }
      fetchBatches();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingBatch(false);
    }
  };

  const handleDeleteBatch = async (id) => {
    if (!window.confirm('আপনি কি এই প্রসেসকৃত স্যালারী শিটটি ডিলিট করতে চান?')) return;
    try {
      const res = await fetch(`/api/salary/batches/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'ডিলিট ব্যর্থ হয়েছে');
      toast.success('স্যালারী শিট ডিলিট করা হয়েছে!');
      if (selectedBatch?.id === id) setSelectedBatch(null);
      fetchBatches();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleOpenPdf = (batchId, type) => {
    const endpoint = type === 'payslips' ? 'payslips' : 'pdf';
    const url = `/api/salary/batches/${batchId}/${endpoint}?token=${encodeURIComponent(token)}`;
    const win = window.open(url, '_blank');
    if (!win) toast.error('পপ-আপ ব্লক করা আছে! ব্রাউজারে পপ-আপ অনুমতি দিন।');
  };

  const handleDownloadExcel = async (batchId, format = 'sheet') => {
    try {
      const res = await fetch(`/api/salary/batches/${batchId}/excel?format=${format}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        let msg = 'এক্সেল ডাউনলোড ব্যর্থ হয়েছে';
        try {
          const err = await res.json();
          if (err?.message) msg = err.message;
        } catch (_) { }
        throw new Error(msg);
      }

      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const match = cd.match(/filename="?([^"]+)"?/i);
      const filename = match ? match[1] : `Salary_${batchId}.xlsx`;

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('এক্সেল (.xlsx) ডাউনলোড হয়েছে!');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleOpenSectionSummaryPdf = () => {
    if (!summaryStartDate || !summaryEndDate) {
      toast.error('দয়া করে তারিখ (হতে) এবং তারিখ (পর্যন্ত) নির্বাচন করুন!');
      return;
    }
    const url = `/api/salary/section-summary/pdf?startDate=${encodeURIComponent(summaryStartDate)}&endDate=${encodeURIComponent(summaryEndDate)}&token=${encodeURIComponent(token)}`;
    const win = window.open(url, '_blank');
    if (!win) toast.error('পপ-আপ ব্লক করা আছে! ব্রাউজারে পপ-আপ অনুমতি দিন।');
  };

  const handleDownloadSectionSummaryExcel = async () => {
    if (!summaryStartDate || !summaryEndDate) {
      toast.error('দয়া করে তারিখ (হতে) এবং তারিখ (পর্যন্ত) নির্বাচন করুন!');
      return;
    }
    try {
      const res = await fetch(`/api/salary/section-summary/excel?startDate=${encodeURIComponent(summaryStartDate)}&endDate=${encodeURIComponent(summaryEndDate)}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        let msg = 'এক্সেল ডাউনলোড ব্যর্থ হয়েছে';
        try {
          const err = await res.json();
          if (err?.message) msg = err.message;
        } catch (_) { }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Section_Salary_Summary_${summaryStartDate}_to_${summaryEndDate}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('সেকশন স্যালারী সামারী Excel ডাউনলোড হয়েছে!');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const filteredBatches = batches.filter(b => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      String(b.section_name || '').toLowerCase().includes(q) ||
      String(b.block || '').toLowerCase().includes(q) ||
      String(b.remarks || '').toLowerCase().includes(q) ||
      String(b.status || '').toLowerCase().includes(q)
    );
  });

  const filteredDetails = details.filter(d => {
    if (!detailSearch.trim()) return true;
    const q = detailSearch.toLowerCase().trim();
    return (
      String(d.card_no || '').toLowerCase().includes(q) ||
      String(d.employee_name || '').toLowerCase().includes(q) ||
      String(d.designation || '').toLowerCase().includes(q)
    );
  });

  const getStatusBadge = (st) => {
    if (st === 'Paid') return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
    if (st === 'Approved') return 'bg-sky-500/15 text-sky-400 border-sky-500/30';
    return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-[#18223c]/75 backdrop-blur-md border border-white/6 rounded-2xl p-5 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/25 flex items-center justify-center text-sky-400">
            <ClipboardList size={20} />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-100">প্রসেসকৃত স্যালারী শিট তালিকা</h3>
            <p className="text-xs text-slate-400">সর্বমোট {batches.length} টি প্রসেসকৃত স্যালারী ব্যাচ</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-60">
            <input
              type="text"
              className="w-full bg-[#0b0f19]/70 border border-white/10 rounded-xl py-2 pl-9 pr-3 text-slate-100 text-xs focus:outline-none focus:border-sky-500"
              placeholder="সেকশন, ব্লক বা স্ট্যাটাস খুঁজুন..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          </div>

          <Link
            to="/dashboard/salary-process"
            className="bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-bold py-2 px-4 rounded-xl shadow-lg shadow-emerald-500/15 text-xs flex items-center gap-1.5"
          >
            <Calculator size={15} />
            <span>নতুন স্যালারী প্রসেস</span>
          </Link>
        </div>
      </div>

      {/* Section-wise Salary Summary Print Bar */}
      <div className="bg-[#18223c]/75 backdrop-blur-md border border-amber-500/20 rounded-2xl p-4 px-5 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Calendar size={18} className="text-amber-400 shrink-0" />
          <div>
            <h4 className="text-sm font-bold text-slate-100">তারিখ অনুযায়ী সেকশন স্যালারী সামারী রিপোর্ট</h4>
            <p className="text-[11px] text-slate-400">নির্বাচিত তারিখের মধ্যে প্রতিটি সেকশনের মোট ওয়ার্কার, পিস ও স্যালারী সামারী প্রিন্ট করুন</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="flex items-center gap-1.5 bg-[#0b0f19]/70 border border-white/10 rounded-xl px-3 py-1.5">
            <span className="text-slate-400">হতে:</span>
            <input
              type="date"
              className="bg-transparent text-slate-100 focus:outline-none"
              value={summaryStartDate}
              onChange={(e) => setSummaryStartDate(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-1.5 bg-[#0b0f19]/70 border border-white/10 rounded-xl px-3 py-1.5">
            <span className="text-slate-400">পর্যন্ত:</span>
            <input
              type="date"
              className="bg-transparent text-slate-100 focus:outline-none"
              value={summaryEndDate}
              onChange={(e) => setSummaryEndDate(e.target.value)}
            />
          </div>
          <button
            type="button"
            onClick={handleOpenSectionSummaryPdf}
            className="bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white font-bold py-2 px-4 rounded-xl shadow-lg shadow-amber-500/15 flex items-center gap-1.5 cursor-pointer"
          >
            <Printer size={14} />
            <span>সেকশন সামারী প্রিন্ট / PDF</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadSectionSummaryExcel}
            className="bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 font-bold py-2 px-3.5 rounded-xl flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet size={14} />
            <span>সামারী Excel</span>
          </button>
        </div>
      </div>

      {/* Batches Table */}
      <div className="bg-[#18223c]/75 backdrop-blur-md border border-white/6 rounded-2xl shadow-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-slate-400 text-sm">স্যালারী শিট তালিকা লোড হচ্ছে...</div>
        ) : filteredBatches.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <ClipboardList size={38} className="mx-auto text-slate-600" />
            <p className="text-sm font-semibold text-slate-300">এখনো কোনো স্যালারী প্রসেস করা হয়নি</p>
            <Link
              to="/dashboard/salary-process"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-300 text-xs font-semibold hover:bg-sky-500/25"
            >
              <Calculator size={14} />
              <span>স্যালারী প্রসেস শুরু করুন</span>
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="bg-[#131b2e] border-b border-white/10 text-slate-300 font-semibold">
                  <th className="py-3.5 px-4 text-center">#</th>
                  <th className="py-3.5 px-4">সেকশন ও ব্লক</th>
                  <th className="py-3.5 px-4">তারিখ / সময়কাল</th>
                  <th className="py-3.5 px-4">মাস / বছর</th>
                  <th className="py-3.5 px-4 text-center">ওয়ার্কার</th>
                  <th className="py-3.5 px-4 text-right">মোট পিস</th>
                  <th className="py-3.5 px-4 text-right">নেট স্যালারী</th>
                  <th className="py-3.5 px-4 text-center">স্ট্যাটাস</th>
                  <th className="py-3.5 px-4 text-center">অ্যাকশন (শিট / প্রিন্ট / Excel)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredBatches.map((b, idx) => (
                  <tr key={b.id} className="hover:bg-white/2 transition-colors">
                    <td className="py-3.5 px-4 text-center text-slate-500">{idx + 1}</td>
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-100">{b.section_name}</div>
                      <span className="inline-block mt-1 px-2 py-0.5 rounded bg-violet-500/10 text-violet-300 border border-violet-500/20 text-[10px]">
                        ব্লক: {b.block}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-300">
                      {b.from_date} → {b.to_date}
                      {b.remarks && <div className="text-[10px] text-slate-500 mt-0.5">{b.remarks}</div>}
                    </td>
                    <td className="py-3.5 px-4 text-sky-300 font-semibold">
                      {MONTH_NAMES_EN[b.salary_month - 1] || b.salary_month} {b.salary_year}
                    </td>
                    <td className="py-3.5 px-4 text-center font-bold text-slate-200">{b.total_workers} জন</td>
                    <td className="py-3.5 px-4 text-right text-cyan-300 font-semibold">{Number(b.total_pcs).toLocaleString()}</td>
                    <td className="py-3.5 px-4 text-right font-bold text-emerald-400 text-sm">
                      {Number(b.total_net_pay).toLocaleString()} BDT
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${getStatusBadge(b.status)}`}>
                        {b.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenBatch(b.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 font-semibold flex items-center gap-1 cursor-pointer"
                          title="বিস্তারিত দেখুন ও এডিট করুন"
                        >
                          <Eye size={13} />
                          <span>বিস্তারিত</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenPdf(b.id, 'sheet')}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 font-semibold flex items-center gap-1 cursor-pointer"
                          title="সেকশন স্যালারী শিট প্রিন্ট / PDF"
                        >
                          <Printer size={13} />
                          <span>স্যালারী শিট</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenPdf(b.id, 'payslips')}
                          className="px-2.5 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-purple-300 font-semibold flex items-center gap-1 cursor-pointer"
                          title="ওয়ার্কার ওয়েজেস স্লিপ প্রিন্ট"
                        >
                          <Printer size={13} />
                          <span>স্লিপ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadExcel(b.id, 'sheet')}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 font-semibold flex items-center gap-1 cursor-pointer"
                          title="বিস্তারিত স্যালারী শিট Excel"
                        >
                          <FileSpreadsheet size={13} />
                          <span>Excel</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadExcel(b.id, 'payroll')}
                          className="px-2.5 py-1.5 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/30 text-teal-300 font-semibold flex items-center gap-1 cursor-pointer"
                          title="পেরোল ফরম্যাট Excel (Card No, Name, Amount...)"
                        >
                          <Download size={13} />
                          <span>পেরোল</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteBatch(b.id)}
                          className="p-1.5 rounded-lg border border-red-500/20 text-red-400 hover:bg-red-500/10 cursor-pointer"
                          title="ডিলিট করুন"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Batch Detail & Edit Modal */}
      {selectedBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="bg-[#111928] border border-white/10 rounded-2xl w-full max-w-6xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="p-5 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#18223c]">
              <div>
                <h3 className="text-base font-bold text-slate-100">
                  স্যালারী শিট #{selectedBatch.id} — {selectedBatch.section_name} (ব্লক: {selectedBatch.block})
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  সময়কাল: {selectedBatch.from_date} থেকে {selectedBatch.to_date} | মাস: {MONTH_NAMES_EN[selectedBatch.salary_month - 1]} {selectedBatch.salary_year}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  className="bg-[#0b0f19] border border-white/15 rounded-lg py-1.5 px-3 text-xs text-slate-100 font-semibold"
                  value={batchStatus}
                  onChange={(e) => setBatchStatus(e.target.value)}
                >
                  <option value="Processed">Processed</option>
                  <option value="Approved">Approved</option>
                  <option value="Paid">Paid</option>
                </select>
                <button
                  type="button"
                  onClick={handleSaveBatchUpdates}
                  disabled={savingBatch}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-1.5 px-4 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Save size={14} />
                  <span>{savingBatch ? 'সংরক্ষণ হচ্ছে...' : 'পরিবর্তন সেভ করুন'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenPdf(selectedBatch.id, 'sheet')}
                  className="bg-amber-600 hover:bg-amber-500 text-white font-bold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer size={14} />
                  <span>প্রিন্ট শিট</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBatch(null)}
                  className="text-slate-400 hover:text-white p-1.5 cursor-pointer"
                >
                  <XCircle size={20} />
                </button>
              </div>
            </div>

            {/* Search & Remarks Bar */}
            <div className="p-4 border-b border-white/6 flex flex-col sm:flex-row gap-3 items-center justify-between bg-[#0f172a]/70">
              <div className="relative w-full sm:w-64">
                <input
                  type="text"
                  className="w-full bg-[#0b0f19] border border-white/10 rounded-lg py-1.5 pl-8 pr-3 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                  placeholder="কার্ড নং বা নাম খুঁজুন..."
                  value={detailSearch}
                  onChange={(e) => setDetailSearch(e.target.value)}
                />
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <span className="text-xs text-slate-400 shrink-0">রিমার্কস:</span>
                <input
                  type="text"
                  className="w-full sm:w-64 bg-[#0b0f19] border border-white/10 rounded-lg py-1.5 px-3 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                  value={batchRemarks}
                  onChange={(e) => setBatchRemarks(e.target.value)}
                />
              </div>
            </div>

            {/* Modal Table Body */}
            <div className="flex-1 overflow-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 bg-[#131b2e]">
                  <tr className="border-b border-white/10 text-slate-300 font-semibold">
                    <th className="py-2.5 px-3 text-center">#</th>
                    <th className="py-2.5 px-3">কার্ড নং</th>
                    <th className="py-2.5 px-3">নাম ও পদবী</th>
                    <th className="py-2.5 px-3 text-center">ব্লক</th>
                    <th className="py-2.5 px-3 text-right">পিস</th>
                    <th className="py-2.5 px-3 text-right">প্রোড. ওয়েজ</th>
                    <th className="py-2.5 px-2 text-center">হাজিরা</th>
                    <th className="py-2.5 px-2 text-center">হাজিরা বোনাস</th>
                    <th className="py-2.5 px-2 text-center">প্রোড. বোনাস</th>
                    <th className="py-2.5 px-2 text-center">নো ওয়ার্ক</th>
                    <th className="py-2.5 px-2 text-center">মিন. এডজাস্ট</th>
                    <th className="py-2.5 px-2 text-center">কর্তন</th>
                    <th className="py-2.5 px-3 text-right">নেট পে</th>
                    <th className="py-2.5 px-3 text-center">বিস্তারিত</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredDetails.map((d, i) => {
                    const isExpanded = expandedDetailId === d.id;
                    return (
                      <React.Fragment key={d.id}>
                        <tr className="hover:bg-white/2">
                          <td className="py-2 px-3 text-center text-slate-500">{i + 1}</td>
                          <td className="py-2 px-3 font-mono font-bold text-sky-400">{d.card_no}</td>
                          <td className="py-2 px-3">
                            <div className="font-semibold text-slate-100">{d.employee_name}</div>
                            <div className="text-[10px] text-slate-400">{d.designation}</div>
                          </td>
                          <td className="py-2 px-3 text-center text-violet-300">{d.block}</td>
                          <td className="py-2 px-3 text-right text-cyan-300">{d.total_pcs.toFixed(2)}</td>
                          <td className="py-2 px-3 text-right font-bold text-amber-300">{Math.round(Number(d.prod_wage || 0))}</td>
                          <td className="py-2 px-1.5">
                            <input
                              type="number"
                              min="0"
                              className="w-14 bg-[#0b0f19] border border-white/10 rounded py-1 px-1.5 text-center text-slate-100"
                              value={d.attendance_days}
                              onChange={(e) => handleDetailFieldChange(d.id, 'attendance_days', e.target.value)}
                            />
                          </td>
                          <td className="py-2 px-1.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              className="w-18 bg-[#0b0f19] border border-white/10 rounded py-1 px-1.5 text-right text-slate-100"
                              value={d.attn_bonus}
                              onChange={(e) => handleDetailFieldChange(d.id, 'attn_bonus', e.target.value)}
                            />
                          </td>
                          <td className="py-2 px-1.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              className="w-18 bg-[#0b0f19] border border-white/10 rounded py-1 px-1.5 text-right text-slate-100"
                              value={d.prod_bonus}
                              onChange={(e) => handleDetailFieldChange(d.id, 'prod_bonus', e.target.value)}
                            />
                          </td>
                          <td className="py-2 px-1.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              className="w-18 bg-[#0b0f19] border border-white/10 rounded py-1 px-1.5 text-right text-slate-100"
                              value={d.no_work}
                              onChange={(e) => handleDetailFieldChange(d.id, 'no_work', e.target.value)}
                            />
                          </td>
                          <td className="py-2 px-1.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              className="w-18 bg-[#0b0f19] border border-white/10 rounded py-1 px-1.5 text-right text-slate-100"
                              value={d.min_wages_adj}
                              onChange={(e) => handleDetailFieldChange(d.id, 'min_wages_adj', e.target.value)}
                            />
                          </td>
                          <td className="py-2 px-1.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              className="w-18 bg-[#0b0f19] border border-white/10 rounded py-1 px-1.5 text-right text-rose-300"
                              value={d.deduction}
                              onChange={(e) => handleDetailFieldChange(d.id, 'deduction', e.target.value)}
                            />
                          </td>
                          <td className="py-2 px-3 text-right font-bold text-emerald-400">{d.net_pay.toFixed(2)}</td>
                          <td className="py-2 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => setExpandedDetailId(isExpanded ? null : d.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer text-[11px]"
                            >
                              {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            </button>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-[#0b0f19]/60">
                            <td colSpan="14" className="p-3">
                              <table className="w-full text-[11px] border border-white/10">
                                <thead className="bg-[#131b2e] text-slate-400">
                                  <tr>
                                    <th className="py-1.5 px-3 text-left">স্টাইল</th>
                                    <th className="py-1.5 px-3 text-left">প্রসেস</th>
                                    <th className="py-1.5 px-3 text-left">কালার</th>
                                    <th className="py-1.5 px-3 text-right">পিস</th>
                                    <th className="py-1.5 px-3 text-right">রেট</th>
                                    <th className="py-1.5 px-3 text-right">এমাউন্ট</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-white/5">
                                  {(d.breakdown || []).map((b, bi) => (
                                    <tr key={bi}>
                                      <td className="py-1.5 px-3 font-bold text-sky-300">{b.styleNo}</td>
                                      <td className="py-1.5 px-3 text-slate-300">{b.processName}</td>
                                      <td className="py-1.5 px-3 text-slate-300">{b.colorName}</td>
                                      <td className="py-1.5 px-3 text-right text-cyan-300">{Number(b.totalPcs).toFixed(2)}</td>
                                      <td className="py-1.5 px-3 text-right text-amber-300">{Number(b.rate).toFixed(2)}</td>
                                      <td className="py-1.5 px-3 text-right font-bold text-emerald-400">{Number(b.amount).toFixed(2)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
