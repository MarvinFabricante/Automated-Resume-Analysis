import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Download,
  Printer,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Maximize2,
  Minimize2,
  FileText,
  Mail,
  Phone,
  FolderArchive,
  Copy,
  Check,
  User,
  Sparkles,
  Info,
  Briefcase,
  Loader2,
  AlertCircle,
  RefreshCw,
  GraduationCap,
  Edit3,
  ChevronRight,
} from 'lucide-react';
import { useDrawerScrollLock, useDrawerTransition } from '../../../hooks/useDrawerScrollLock';
import {
  downloadProtectedFile,
  fetchProtectedFileBlob,
  openProtectedFileInNewTab,
} from '../../../utils/authenticatedFile';

interface ViewPhysicalResumeModalProps {
  isOpen: boolean;
  onClose: () => void;
  resume: any;
  onEdit?: (resume: any) => void;
}

const ViewPhysicalResumeModal: React.FC<ViewPhysicalResumeModalProps> = ({
  isOpen,
  onClose,
  resume: incomingResume,
  onEdit,
}) => {
  const backdropRef = useRef<HTMLDivElement>(null);
  const lastResumeRef = useRef<any>(incomingResume);
  if (incomingResume) {
    lastResumeRef.current = incomingResume;
  }
  const resume = incomingResume || lastResumeRef.current;
  const isDrawerOpen = Boolean(isOpen && incomingResume);
  const { shouldRender, isVisible } = useDrawerTransition(isDrawerOpen, 300);

  useDrawerScrollLock({
    isOpen: isDrawerOpen,
    isRendered: shouldRender,
    backdropRef,
    onEscape: onClose,
  });

  const [zoom, setZoom] = useState<number>(100);
  const [rotation, setRotation] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showDetails, setShowDetails] = useState<boolean>(true);
  const [copiedLocation, setCopiedLocation] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'document' | 'parsed' | 'info'>('document');
  const [docBlobUrl, setDocBlobUrl] = useState<string | null>(null);
  const [isDocLoading, setIsDocLoading] = useState<boolean>(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  // Reset per-resume viewer controls when opening a different record
  const resumeId = resume?.id;
  useEffect(() => {
    if (isDrawerOpen) {
      setActiveTab('document');
      setZoom(100);
      setRotation(0);
    }
  }, [isDrawerOpen, resumeId]);

  const filename = resume?.filename || 'resume_document.pdf';
  const ext = (filename.split('.').pop() || '').toLowerCase();
  const isPdf = ext === 'pdf' || Boolean(resume?.file_type && resume.file_type.includes('pdf'));
  const isImage =
    ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext) ||
    Boolean(resume?.file_type && resume.file_type.includes('image'));

  const inlineViewEndpoint = resumeId ? `/hr/physical-resumes/${resumeId}/view` : '';
  const downloadEndpoint = resumeId ? `/hr/physical-resumes/${resumeId}/download` : '';

  // Fetch inline preview via authenticated Bearer request -> Blob URL
  // so stale guest cookies can never trigger GUEST_FORBIDDEN inside <iframe> or <img>.
  useEffect(() => {
    if (!isDrawerOpen || !resumeId || (!isPdf && !isImage)) {
      setDocBlobUrl(null);
      setDocError(null);
      setIsDocLoading(false);
      return;
    }

    const controller = new AbortController();
    let createdBlobUrl: string | null = null;
    let cancelled = false;

    const loadDocument = async () => {
      setIsDocLoading(true);
      setDocError(null);
      setDocBlobUrl(null);
      try {
        const expectedMime = isPdf
          ? 'application/pdf'
          : resume?.file_type || (ext ? `image/${ext === 'jpg' ? 'jpeg' : ext}` : 'image/png');
        const result = await fetchProtectedFileBlob(inlineViewEndpoint, {
          signal: controller.signal,
          expectedMimeFallback: expectedMime,
        });
        if (cancelled) {
          URL.revokeObjectURL(result.blobUrl);
          return;
        }
        createdBlobUrl = result.blobUrl;
        setDocBlobUrl(result.blobUrl);
      } catch (err: any) {
        if (cancelled || err?.name === 'AbortError') return;
        setDocError(err?.message || 'Unable to load the resume preview right now.');
      } finally {
        if (!cancelled) {
          setIsDocLoading(false);
        }
      }
    };

    loadDocument();

    return () => {
      cancelled = true;
      controller.abort();
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [isDrawerOpen, resumeId, isPdf, isImage, inlineViewEndpoint, ext, resume?.file_type, reloadNonce]);

  if (!shouldRender || !resume) return null;

  const formatDate = (dateStr?: string | null) => {
    if (!dateStr) return 'N/A';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: '2-digit',
        year: 'numeric',
      });
    } catch {
      return dateStr;
    }
  };

  const handleZoomIn = () => setZoom((prev) => Math.min(prev + 25, 250));
  const handleZoomOut = () => setZoom((prev) => Math.max(prev - 25, 50));
  const handleResetZoom = () => {
    setZoom(100);
    setRotation(0);
  };
  const handleRotate = () => setRotation((prev) => (prev + 90) % 360);

  const handleCopyLocation = () => {
    if (resume.physical_location) {
      navigator.clipboard.writeText(resume.physical_location);
      setCopiedLocation(true);
      setTimeout(() => setCopiedLocation(false), 2000);
    }
  };

  const handlePrint = async () => {
    if (isPdf) {
      if (docBlobUrl) {
        const printWin = window.open(docBlobUrl, '_blank');
        if (printWin) {
          printWin.focus();
          return;
        }
      }
      try {
        await openProtectedFileInNewTab(inlineViewEndpoint, filename);
      } catch (err: any) {
        setDocError(err?.message || 'Unable to open document for printing.');
      }
    } else {
      window.print();
    }
  };

  const handleDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      const targetFilename =
        resume.filename ||
        `${(resume.candidate_name || 'Resume').replace(/\s+/g, '_')}_Imported_Resume.pdf`;
      await downloadProtectedFile(downloadEndpoint, targetFilename);
    } catch (err: any) {
      setDocError(err?.message || 'Failed to download resume file. Please try again.');
    } finally {
      setIsDownloading(false);
    }
  };

  const statusBadgeColor = (status: string) => {
    switch ((status || '').toUpperCase()) {
      case 'RECEIVED':
      case 'SUBMITTED':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'UNDER_REVIEW':
      case 'UNDER REVIEW':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'SHORTLISTED':
        return 'bg-purple-50 text-purple-700 border-purple-200';
      case 'HIRED':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'ARCHIVED':
        return 'bg-slate-100 text-slate-700 border-slate-200';
      default:
        return 'bg-slate-50 text-slate-600 border-slate-200';
    }
  };

  // Extract clean structured fields for the Extracted Details tab
  const parsed = resume.parsed_data && typeof resume.parsed_data === 'object' ? resume.parsed_data : null;
  const parsedSkills: string[] = Array.isArray(parsed?.skills_list)
    ? parsed.skills_list
    : Array.isArray(parsed?.skills)
      ? parsed.skills
      : typeof parsed?.skills === 'string'
        ? parsed.skills
            .split(/[,;\n|]+/)
            .map((s: string) => s.trim())
            .filter(Boolean)
        : [];
  const parsedDegree = parsed?.degree || parsed?.highest_degree || parsed?.highest_educational_attainment || '';
  const parsedCollege = parsed?.college || parsed?.institution || '';
  const parsedWorkExperiences: any[] = Array.isArray(parsed?.work_experiences) ? parsed.work_experiences : [];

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
        onClick={onClose}
        className={`fixed inset-0 bg-slate-950/35 backdrop-blur-[2px] transition-opacity duration-300 ease-out touch-none overscroll-none ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Right-Side Slide-Over Drawer Panel */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`View imported resume for ${resume.candidate_name || 'candidate'}`}
        className={`relative z-10 w-full h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain transform transition-[transform,max-width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          isFullscreen ? 'max-w-none' : 'max-w-[1160px]'
        } ${isVisible ? 'translate-x-0' : 'translate-x-full'}`}
      >
        {/* TOP TOOLBAR */}
        <header className="px-4 sm:px-6 py-3 sm:py-3.5 bg-white border-b border-slate-200/85 flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-[#D10043] to-[#b00038] text-white flex items-center justify-center shadow-xs shrink-0">
              <FolderArchive size={18} className="sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-semibold text-slate-950 tracking-tight truncate">
                  {resume.candidate_name || 'Imported Resume'}
                </h2>
                <span
                  className={`text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full border shrink-0 ${statusBadgeColor(
                    resume.status
                  )}`}
                >
                  {(resume.status || 'SUBMITTED').replace(/_/g, ' ')}
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium truncate flex items-center gap-1.5 mt-0.5">
                <span className="font-semibold text-slate-700 truncate max-w-[140px] sm:max-w-[260px]">
                  {resume.filename}
                </span>
                <span>•</span>
                <span className="shrink-0">{resume.formatted_file_size || 'Document'}</span>
                <span className="hidden sm:inline">•</span>
                <span className="hidden sm:inline text-[#D10043] font-semibold truncate">
                  {resume.target_job_title || 'Unassigned Requisition'}
                </span>
              </p>
            </div>
          </div>

          {/* Controls & Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Desktop Tabs (lg+) */}
            {parsed && (
              <div className="hidden lg:flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 mr-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('document')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                    activeTab === 'document' || activeTab === 'info'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Document View
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('parsed')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer ${
                    activeTab === 'parsed'
                      ? 'bg-white text-[#D10043] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sparkles size={12} />
                  <span>Extracted Details</span>
                </button>
              </div>
            )}

            {/* Desktop Image Zoom / Rotate Controls */}
            {isImage && (
              <div className="hidden md:flex items-center bg-slate-100 rounded-lg p-0.5 border border-slate-200 space-x-0.5">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  title="Zoom Out"
                  className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded transition-colors cursor-pointer"
                >
                  <ZoomOut size={15} />
                </button>
                <span className="text-xs font-semibold text-slate-700 px-1.5 select-none">{zoom}%</span>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  title="Zoom In"
                  className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded transition-colors cursor-pointer"
                >
                  <ZoomIn size={15} />
                </button>
                <button
                  type="button"
                  onClick={handleRotate}
                  title="Rotate 90°"
                  className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded transition-colors cursor-pointer"
                >
                  <RotateCw size={15} />
                </button>
                <button
                  type="button"
                  onClick={handleResetZoom}
                  title="Reset"
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 px-1.5 hover:bg-white rounded transition-colors cursor-pointer"
                >
                  Reset
                </button>
              </div>
            )}

            {/* Desktop Toggle Filing Details Panel */}
            <button
              type="button"
              onClick={() => setShowDetails(!showDetails)}
              title={showDetails ? 'Hide filing details panel' : 'Show filing details panel'}
              className={`hidden lg:inline-flex h-8 px-3 rounded-lg text-xs font-semibold border transition-colors items-center gap-1.5 cursor-pointer ${
                showDetails
                  ? 'bg-slate-100 border-slate-300 text-slate-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Info size={14} />
              <span>{showDetails ? 'Hide Info' : 'Show Info'}</span>
            </button>

            {/* Print Button */}
            <button
              type="button"
              onClick={handlePrint}
              title="Print document"
              aria-label="Print document"
              className="h-8 w-8 inline-flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors cursor-pointer"
            >
              <Printer size={15} />
            </button>

            {/* Expand Width Toggle */}
            <button
              type="button"
              onClick={() => setIsFullscreen(!isFullscreen)}
              title={isFullscreen ? 'Restore drawer width' : 'Expand full width'}
              aria-label={isFullscreen ? 'Restore drawer width' : 'Expand full width'}
              className="hidden sm:inline-flex h-8 w-8 items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors cursor-pointer"
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>

            {/* Download Button */}
            <button
              type="button"
              onClick={handleDownload}
              disabled={isDownloading}
              title="Download resume file"
              className="h-8 px-2.5 sm:px-3.5 bg-[#D10043] hover:bg-[#b00038] disabled:opacity-60 text-white rounded-lg text-xs font-semibold shadow-xs transition-all inline-flex items-center gap-1.5 cursor-pointer"
            >
              {isDownloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              <span className="hidden sm:inline">{isDownloading ? 'Downloading...' : 'Download'}</span>
            </button>

            {/* Close Drawer Button */}
            <button
              type="button"
              onClick={onClose}
              title="Close (Esc)"
              aria-label="Close resume drawer"
              className="h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        {/* MOBILE / TABLET SUB-NAVIGATION BAR (< lg) */}
        <div className="lg:hidden flex items-center justify-between px-3 sm:px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs shrink-0 gap-2">
          <div className="flex items-center gap-1 bg-slate-200/75 p-0.5 rounded-lg flex-1 max-w-sm">
            <button
              type="button"
              onClick={() => setActiveTab('document')}
              className={`flex-1 py-1.5 px-2.5 rounded-md font-semibold text-center transition-all cursor-pointer text-xs ${
                activeTab === 'document'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Document
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('info')}
              className={`flex-1 py-1.5 px-2.5 rounded-md font-semibold text-center transition-all cursor-pointer text-xs ${
                activeTab === 'info'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Filing Info
            </button>
            {parsed && (
              <button
                type="button"
                onClick={() => setActiveTab('parsed')}
                className={`flex-1 py-1.5 px-2.5 rounded-md font-semibold text-center transition-all cursor-pointer text-xs flex items-center justify-center gap-1 ${
                  activeTab === 'parsed'
                    ? 'bg-white text-[#D10043] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles size={11} />
                <span>Extracted</span>
              </button>
            )}
          </div>

          {isImage && activeTab === 'document' && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleZoomOut}
                className="p-1.5 text-slate-600 hover:text-slate-900 bg-white rounded-md border border-slate-200"
              >
                <ZoomOut size={13} />
              </button>
              <span className="text-xs font-semibold text-slate-600 px-1">{zoom}%</span>
              <button
                type="button"
                onClick={handleZoomIn}
                className="p-1.5 text-slate-600 hover:text-slate-900 bg-white rounded-md border border-slate-200"
              >
                <ZoomIn size={13} />
              </button>
              <button
                type="button"
                onClick={handleRotate}
                className="p-1.5 text-slate-600 hover:text-slate-900 bg-white rounded-md border border-slate-200"
              >
                <RotateCw size={13} />
              </button>
            </div>
          )}
        </div>

        {/* MAIN SPLIT BODY */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-slate-100/80">
          {/* LEFT / PRIMARY DOCUMENT CANVAS */}
          <section
            className={`flex-1 flex flex-col min-w-0 relative overflow-hidden ${
              activeTab === 'info' ? 'hidden lg:flex' : 'flex'
            }`}
          >
            {activeTab === 'parsed' ? (
              /* STRUCTURED EXTRACTED DETAILS TAB */
              <div className="w-full h-full overflow-y-auto overscroll-contain p-4 sm:p-6 custom-scrollbar bg-white">
                <div className="max-w-3xl mx-auto space-y-5">
                  <div className="p-4 bg-rose-50/70 border border-rose-100 rounded-xl flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-[#D10043] text-white shrink-0 mt-0.5">
                      <Sparkles size={16} />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">Extracted Resume Details</h4>
                      <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                        Structured details automatically parsed and indexed from the uploaded resume document.
                      </p>
                    </div>
                  </div>

                  {/* Education & Background */}
                  {(parsedDegree || parsedCollege || parsed?.experience) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(parsedDegree || parsedCollege) && (
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-1.5">
                            <GraduationCap size={13} className="text-[#D10043]" />
                            Education
                          </span>
                          <p className="text-xs font-semibold text-slate-900">
                            {parsedDegree || 'Degree listed in resume'}
                          </p>
                          {parsedCollege && (
                            <p className="text-xs text-slate-500 mt-0.5">{parsedCollege}</p>
                          )}
                        </div>
                      )}
                      {parsed?.experience && (
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-1.5">
                            <Briefcase size={13} className="text-[#D10043]" />
                            Experience Summary
                          </span>
                          <p className="text-xs font-semibold text-slate-900">{String(parsed.experience)}</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Skills Grid */}
                  {parsedSkills.length > 0 && (
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/80">
                      <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
                        Identified Skills &amp; Competencies ({parsedSkills.length})
                      </h5>
                      <div className="flex flex-wrap gap-1.5">
                        {parsedSkills.map((s: string, idx: number) => (
                          <span
                            key={`${s}-${idx}`}
                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800 shadow-2xs"
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Work Experience Entries */}
                  {parsedWorkExperiences.length > 0 && (
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/80 space-y-2.5">
                      <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Work History
                      </h5>
                      <div className="space-y-2">
                        {parsedWorkExperiences.map((exp: any, idx: number) => (
                          <div key={idx} className="p-3 bg-white rounded-lg border border-slate-200/80">
                            <p className="text-xs font-semibold text-slate-900">
                              {exp?.job_title || exp?.title || 'Role'}
                              {exp?.company_name || exp?.company
                                ? ` · ${exp.company_name || exp.company}`
                                : ''}
                            </p>
                            {exp?.duration && (
                              <p className="text-[11px] text-slate-500 mt-0.5">{exp.duration}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Collapsible Raw Metadata */}
                  <details className="bg-slate-50 rounded-xl border border-slate-200/80 group">
                    <summary className="px-4 py-3 text-xs font-semibold text-slate-600 cursor-pointer flex items-center justify-between select-none list-none">
                      <span>Raw Parsed Document Payload</span>
                      <ChevronRight
                        size={14}
                        className="text-slate-400 transition-transform group-open:rotate-90"
                      />
                    </summary>
                    <div className="px-4 pb-4">
                      <pre className="text-xs font-mono text-slate-700 whitespace-pre-wrap break-words leading-relaxed max-h-80 overflow-y-auto custom-scrollbar p-3 bg-white rounded-xl border border-slate-200">
                        {JSON.stringify(parsed, null, 2)}
                      </pre>
                    </div>
                  </details>
                </div>
              </div>
            ) : isPdf ? (
              /* PDF VIEWER */
              <div className="w-full h-full flex flex-col p-2.5 sm:p-4 relative">
                {isDocLoading ? (
                  <div className="w-full h-full rounded-xl border border-slate-200 bg-white flex flex-col items-center justify-center p-6 text-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-rose-50 text-[#D10043] flex items-center justify-center">
                      <Loader2 size={24} className="animate-spin" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-800">Loading Resume Document...</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Preparing secure inline preview for {resume.filename}
                      </p>
                    </div>
                  </div>
                ) : docError || !docBlobUrl ? (
                  <div className="w-full h-full rounded-xl border border-slate-200 bg-white flex flex-col items-center justify-center p-6 text-center gap-3">
                    <div className="w-14 h-14 rounded-2xl bg-rose-50 text-[#D10043] flex items-center justify-center border border-rose-100">
                      <AlertCircle size={28} />
                    </div>
                    <div className="max-w-md">
                      <h4 className="text-sm font-semibold text-slate-900">Could Not Load Inline Preview</h4>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        {docError || 'The document preview could not be rendered in this browser.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => setReloadNonce((n) => n + 1)}
                        className="px-4 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw size={14} />
                        <span>Retry Preview</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownload}
                        disabled={isDownloading}
                        className="px-4 py-2 bg-[#D10043] hover:bg-[#b00038] disabled:opacity-60 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download size={14} />
                        <span>Download Resume</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <iframe
                    src={`${docBlobUrl}#toolbar=1&navpanes=0&scrollbar=1&view=FitH`}
                    className="w-full h-full rounded-xl border border-slate-200 bg-white shadow-xs"
                    title={`Imported Resume - ${resume.candidate_name}`}
                  />
                )}
              </div>
            ) : isImage ? (
              /* IMAGE VIEWER */
              <div className="w-full h-full overflow-auto overscroll-contain flex items-center justify-center p-4 custom-scrollbar select-none">
                {isDocLoading ? (
                  <div className="flex flex-col items-center justify-center gap-2.5 text-center p-6">
                    <Loader2 size={26} className="animate-spin text-[#D10043]" />
                    <p className="text-xs font-semibold text-slate-600">Loading scanned resume image...</p>
                  </div>
                ) : docError || !docBlobUrl ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-6 text-center max-w-md space-y-3">
                    <AlertCircle size={28} className="text-[#D10043] mx-auto" />
                    <p className="text-sm font-semibold text-slate-900">Image Preview Unavailable</p>
                    <p className="text-xs text-slate-500">{docError || 'Could not load image.'}</p>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setReloadNonce((n) => n + 1)}
                        className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw size={13} />
                        <span>Retry</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownload}
                        className="px-3.5 py-2 bg-[#D10043] hover:bg-[#b00038] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download size={13} />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      transform: `scale(${zoom / 100}) rotate(${rotation}deg)`,
                      transformOrigin: 'center center',
                      transition: 'transform 0.15s ease-out',
                    }}
                    className="max-w-full max-h-full flex items-center justify-center"
                  >
                    <img
                      src={docBlobUrl}
                      alt={`Imported Resume of ${resume.candidate_name}`}
                      className="max-w-none rounded-lg shadow-sm border border-slate-200 bg-white"
                      style={{ maxHeight: '82vh' }}
                    />
                  </div>
                )}
              </div>
            ) : (
              /* FALLBACK VIEWER FOR DOCX / TXT */
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center">
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-center justify-center text-[#D10043] mb-4">
                  <FileText size={32} />
                </div>
                <h3 className="text-base sm:text-lg font-semibold text-slate-900 mb-1 break-all max-w-md">
                  {resume.filename}
                </h3>
                <p className="text-xs text-slate-500 max-w-md mb-6 leading-relaxed">
                  This document format ({ext.toUpperCase()}) is stored in the resume repository. Download the original file to inspect full formatting, or view the extracted details.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleDownload}
                    disabled={isDownloading}
                    className="px-4 py-2.5 bg-[#D10043] hover:bg-[#b00038] disabled:opacity-60 text-white rounded-lg text-xs font-semibold shadow-xs transition-all flex items-center gap-2 cursor-pointer"
                  >
                    {isDownloading ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                    <span>Download {ext.toUpperCase()} File</span>
                  </button>
                  {parsed && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('parsed')}
                      className="px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer"
                    >
                      <Sparkles size={15} className="text-[#D10043]" />
                      <span>View Extracted Details</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* RIGHT SIDEBAR: FILING & CANDIDATE CREDENTIALS */}
          <aside
            className={`w-full lg:w-[340px] xl:w-[360px] bg-white border-t lg:border-t-0 lg:border-l border-slate-200/85 flex flex-col shrink-0 overflow-y-auto overscroll-contain custom-scrollbar ${
              activeTab === 'info'
                ? 'flex flex-1 lg:flex-none'
                : showDetails
                  ? 'hidden lg:flex'
                  : 'hidden'
            }`}
          >
            <div className="p-4 sm:p-5 space-y-5 flex-1">
              {/* Physical Filing Reference Card */}
              <div className="p-4 rounded-xl bg-gradient-to-br from-slate-900 to-slate-800 text-white shadow-sm relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-[#D10043]/15 rounded-full blur-2xl -mr-16 -mt-16 pointer-events-none" />
                <div className="relative z-10">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-400 flex items-center gap-1">
                      <FolderArchive size={12} />
                      Physical Storage Location
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyLocation}
                      className="text-xs font-semibold text-white/75 hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
                      title="Copy filing location to clipboard"
                    >
                      {copiedLocation ? (
                        <>
                          <Check size={12} className="text-emerald-400" />
                          <span className="text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={12} />
                          <span>Copy Ref</span>
                        </>
                      )}
                    </button>
                  </div>

                  <p className="text-base font-semibold tracking-tight text-white mt-1 break-words">
                    {resume.physical_location || 'General HR Archive'}
                  </p>

                  <div className="mt-3 pt-3 border-t border-white/10 space-y-1.5 text-xs text-white/70">
                    <div className="flex items-center justify-between gap-2">
                      <span>Submitted:</span>
                      <span className="font-semibold text-white">{formatDate(resume.submission_date)}</span>
                    </div>
                    {resume.hr_name && (
                      <div className="flex items-center justify-between gap-2">
                        <span>Stored by:</span>
                        <span className="font-semibold text-white truncate">{resume.hr_name}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Candidate Credentials */}
              <div>
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2.5 flex items-center gap-1.5">
                  <User size={13} className="text-[#D10043]" />
                  Candidate Credentials
                </h4>
                <div className="space-y-2">
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                    <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                      Full Name
                    </span>
                    <span className="text-xs font-semibold text-slate-900 break-words">
                      {resume.candidate_name}
                    </span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                        Target Requisition
                      </span>
                      <span className="text-xs font-semibold text-slate-900 break-words">
                        {resume.target_job_title || 'Unassigned / Open'}
                      </span>
                    </div>
                    <Briefcase size={15} className="text-slate-400 shrink-0" />
                  </div>

                  {resume.candidate_email && (
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                          Email Address
                        </span>
                        <a
                          href={`mailto:${resume.candidate_email}`}
                          className="text-xs font-semibold text-[#D10043] hover:underline break-all block"
                        >
                          {resume.candidate_email}
                        </a>
                      </div>
                      <Mail size={15} className="text-slate-400 shrink-0" />
                    </div>
                  )}

                  {resume.candidate_phone && (
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                          Contact Number
                        </span>
                        <a
                          href={`tel:${resume.candidate_phone}`}
                          className="text-xs font-semibold text-slate-800 hover:text-[#D10043] block"
                        >
                          {resume.candidate_phone}
                        </a>
                      </div>
                      <Phone size={15} className="text-slate-400 shrink-0" />
                    </div>
                  )}
                </div>
              </div>

              {/* HR Notes & Context */}
              <div>
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                  <Info size={13} className="text-[#D10043]" />
                  HR Notes &amp; Context
                </h4>
                <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-100 text-xs text-slate-700 leading-relaxed font-medium break-words">
                  {resume.notes || (
                    <span className="text-slate-400 italic">No notes recorded for this imported resume.</span>
                  )}
                </div>
              </div>
            </div>

            {/* Sticky Bottom Sidebar Actions */}
            <div className="p-4 sm:p-5 border-t border-slate-200/80 bg-white space-y-2 shrink-0">
              <button
                type="button"
                onClick={handleDownload}
                disabled={isDownloading}
                className="w-full py-2.5 px-4 bg-[#D10043] hover:bg-[#b00038] disabled:opacity-60 text-white rounded-lg text-xs font-semibold transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                {isDownloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                <span>{isDownloading ? 'Downloading File...' : 'Download Resume File'}</span>
              </button>

              {onEdit && (
                <button
                  type="button"
                  onClick={() => onEdit(resume)}
                  className="w-full py-2.5 px-4 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Edit3 size={14} />
                  <span>Edit Filing Details &amp; Notes</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(drawerMarkup, document.body);
};

export default ViewPhysicalResumeModal;
