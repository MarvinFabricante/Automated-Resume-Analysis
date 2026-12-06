import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  FolderArchive,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';
import { useUpdatePhysicalResumeMutation, useGetJobsQuery } from '../../../redux/api/apiSlice';
import { SelectWithOther } from '../../common/SelectWithOther';
import { PHYSICAL_ARCHIVE_LOCATIONS } from '../../../data/formOptions';

interface EditPhysicalResumeModalProps {
  isOpen: boolean;
  onClose: () => void;
  resume: any;
  onSuccess?: (result: any) => void;
}

const EditPhysicalResumeModal: React.FC<EditPhysicalResumeModalProps> = ({
  isOpen,
  onClose,
  resume: incomingResume,
  onSuccess,
}) => {
  const backdropRef = useRef<HTMLDivElement>(null);
  const lastResumeRef = useRef<any>(incomingResume);
  if (incomingResume) {
    lastResumeRef.current = incomingResume;
  }
  const resume = incomingResume || lastResumeRef.current;
  const isDrawerOpen = Boolean(isOpen && incomingResume);
  const { shouldRender, isVisible } = useDrawerTransition(isDrawerOpen, 300);

  const [updateResume, { isLoading }] = useUpdatePhysicalResumeMutation();
  const { data: jobs = [] } = useGetJobsQuery();

  useDrawerScrollLock({
    isOpen: isDrawerOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: onClose,
    disableEscape: isLoading,
  });

  const [formData, setFormData] = useState({
    candidate_name: '',
    candidate_email: '',
    candidate_phone: '',
    target_job_id: '',
    target_job_title: '',
    physical_location: '',
    submission_date: '',
    status: 'SUBMITTED',
    notes: '',
  });

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (resume) {
      setErrorMessage(null);
      setFormData({
        candidate_name: resume.candidate_name || '',
        candidate_email: resume.candidate_email || '',
        candidate_phone: resume.candidate_phone || '',
        target_job_id: resume.target_job_id ? String(resume.target_job_id) : '',
        target_job_title: resume.target_job_title || '',
        physical_location: resume.physical_location || 'General HR Archive',
        submission_date: resume.submission_date ? resume.submission_date.split('T')[0] : '',
        status: (resume.status || 'SUBMITTED').toUpperCase(),
        notes: resume.notes || '',
      });
    }
  }, [resume, isDrawerOpen]);

  if (!shouldRender || !resume) return null;

  const handleJobSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (!val) {
      setFormData((prev) => ({ ...prev, target_job_id: '', target_job_title: '' }));
      return;
    }
    const found = jobs.find((j: any) => String(j.id) === String(val));
    setFormData((prev) => ({
      ...prev,
      target_job_id: val,
      target_job_title: found ? found.title || found.job_title : '',
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!formData.candidate_name.trim()) {
      setErrorMessage('Candidate name is required.');
      return;
    }

    try {
      const body: any = {
        candidate_name: formData.candidate_name.trim(),
        candidate_email: formData.candidate_email.trim() || null,
        candidate_phone: formData.candidate_phone.trim() || null,
        target_job_id: formData.target_job_id ? parseInt(formData.target_job_id, 10) : null,
        target_job_title: formData.target_job_title || null,
        physical_location: formData.physical_location.trim(),
        status: formData.status,
        notes: formData.notes.trim() || null,
      };
      if (formData.submission_date) {
        body.submission_date = formData.submission_date;
      }

      const res = await updateResume({ id: resume.id, body }).unwrap();
      if (onSuccess) {
        onSuccess(res);
      }
      onClose();
    } catch (err: any) {
      console.error('Failed to update physical resume:', err);
      setErrorMessage(err?.data?.detail || err?.message || 'Failed to update physical resume.');
    }
  };

  const drawerMarkup = (
    <div
      className={`fixed inset-0 z-[60] flex justify-end overflow-hidden overscroll-none ${
        isVisible ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      {/* Dimmed Backdrop */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        onClick={isLoading ? undefined : onClose}
        className={`fixed inset-0 bg-slate-950/35 backdrop-blur-[2px] transition-opacity duration-300 ease-out touch-none overscroll-none ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Right-Side Slide-Over Drawer */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Edit filing details for ${resume.candidate_name || 'imported resume'}`}
        className={`relative z-10 w-full max-w-[560px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Header */}
        <header className="px-5 sm:px-6 py-4 border-b border-slate-200/80 flex items-center justify-between bg-white shrink-0">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-[#D10043] to-[#b00038] text-white flex items-center justify-center shadow-xs shrink-0">
              <FolderArchive size={18} className="sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-semibold text-slate-950 tracking-tight truncate">
                Edit Filing Details
              </h3>
              <p className="text-xs text-slate-500 font-medium truncate">
                Update storage location, candidate status, target role, or remarks
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            title="Close (Esc)"
            aria-label="Close edit filing drawer"
            className="h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0 ml-2 disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </header>

        {/* Scrollable Form + Pinned Footer */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="overflow-y-auto overscroll-contain flex-1 custom-scrollbar p-5 sm:p-6 space-y-4">
            {errorMessage && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-xs text-rose-700 font-semibold">
                <AlertCircle size={15} className="shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Candidate Name <span className="text-[#D10043]">*</span>
              </label>
              <input
                type="text"
                required
                value={formData.candidate_name}
                onChange={(e) => setFormData({ ...formData, candidate_name: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
              />
            </div>

            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/85 space-y-2">
              <label className="block text-xs font-semibold text-slate-800">
                Physical Storage Location Ref <span className="text-[#D10043]">*</span>
              </label>
              <SelectWithOther
                required
                value={formData.physical_location}
                onChange={(val) => setFormData({ ...formData, physical_location: val })}
                options={PHYSICAL_ARCHIVE_LOCATIONS}
                placeholder="Select storage location..."
                otherPlaceholder="e.g. Cabinet A • Shelf 2 • Folder #14"
                selectClassName="w-full appearance-none px-3.5 py-2.5 pr-9 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Filing Status
                </label>
                <select
                  value={formData.status}
                  onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] cursor-pointer"
                >
                  <option value="SUBMITTED">SUBMITTED</option>
                  <option value="RECEIVED">RECEIVED</option>
                  <option value="UNDER_REVIEW">UNDER REVIEW</option>
                  <option value="SHORTLISTED">SHORTLISTED</option>
                  <option value="HIRED">HIRED</option>
                  <option value="ARCHIVED">ARCHIVED</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Submission Date
                </label>
                <input
                  type="date"
                  value={formData.submission_date}
                  onChange={(e) => setFormData({ ...formData, submission_date: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Target Requisition
              </label>
              <select
                value={formData.target_job_id}
                onChange={handleJobSelect}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] cursor-pointer"
              >
                <option value="">Unassigned / Open</option>
                {jobs.map((job: any) => (
                  <option key={job.id} value={job.id}>
                    {job.title || job.job_title}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Candidate Email
                </label>
                <input
                  type="email"
                  value={formData.candidate_email}
                  onChange={(e) => setFormData({ ...formData, candidate_email: e.target.value })}
                  placeholder="candidate@example.com"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Contact Phone
                </label>
                <input
                  type="text"
                  value={formData.candidate_phone}
                  onChange={(e) => setFormData({ ...formData, candidate_phone: e.target.value })}
                  placeholder="+63 912 345 6789"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                HR Notes &amp; Filing Remarks
              </label>
              <textarea
                rows={3}
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                placeholder="Add any candidate notes, referrals, or interview stage details..."
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D10043]/20 focus:border-[#D10043] resize-none"
              />
            </div>
          </div>

          {/* Pinned Footer Actions */}
          <footer className="px-5 sm:px-6 py-3.5 border-t border-slate-200/80 bg-slate-50/90 flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading}
              className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isLoading}
              className="px-5 py-2 bg-[#D10043] hover:bg-[#b00038] text-white rounded-lg text-xs font-semibold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isLoading ? <Loader2 size={14} className="animate-spin" /> : null}
              <span>Save Changes</span>
            </button>
          </footer>
        </form>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(drawerMarkup, document.body);
};

export default EditPhysicalResumeModal;
