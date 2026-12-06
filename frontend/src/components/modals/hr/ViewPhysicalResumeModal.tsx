import React, { useState, useEffect } from 'react';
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
  Building2,
  Calendar,
  Mail,
  Phone,
  FolderArchive,
  Copy,
  Check,
  User,
  ExternalLink,
  Sparkles,
  Info,
  Clock,
  Briefcase,
  Layers,
  Loader2,
  AlertCircle,
  RefreshCw
} from 'lucide-react';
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
  resume,
  onEdit,
}) => {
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

  // Determine file type safely even before early return so hooks stay unconditional
  const resumeId = resume?.id;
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
    if (!isOpen || !resumeId || (!isPdf && !isImage)) {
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
  }, [isOpen, resumeId, isPdf, isImage, inlineViewEndpoint, ext, resume?.file_type, reloadNonce]);

  if (!isOpen || !resume) return null;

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

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-1.5 sm:p-4 animate-in fade-in duration-200">
      <div
        className={`bg-white rounded-xl shadow-lg flex flex-col overflow-hidden transition-all duration-200 border border-slate-200 ${
          isFullscreen ? 'w-full h-full rounded-none' : 'w-full max-w-7xl h-[95vh] sm:h-[94vh]'
        }`}
      >
        {/* TOP TOOLBAR */}
        <header className="px-3 sm:px-6 py-2.5 sm:py-3.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-[#D10043] to-[#b00038] text-white flex items-center justify-center shadow-xs shrink-0">
              <FolderArchive size={18} className="sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center space-x-1.5 sm:space-x-2">
                <h2 className="text-xs sm:text-base font-semibold text-slate-900 truncate">
                  {resume.candidate_name || 'Imported Resume'}
                </h2>
                <span
                  className={`text-xs sm:text-xs font-semibold uppercase tracking-wider px-1.5 sm:px-2 py-0.5 rounded-full border shrink-0 ${statusBadgeColor(
                    resume.status
                  )}`}
                >
                  {resume.status || 'RECEIVED'}
                </span>
              </div>
              <p className="text-xs sm:text-xs text-slate-500 font-medium truncate flex items-center gap-1 sm:gap-1.5 mt-0.5">
                <span className="font-semibold text-slate-700 truncate max-w-[120px] sm:max-w-none">{resume.filename}</span>
                <span>•</span>
                <span className="shrink-0">{resume.formatted_file_size || 'Doc'}</span>
                <span className="hidden sm:inline">•</span>
                <span className="hidden sm:inline text-[#D10043] font-semibold truncate">{resume.target_job_title || 'General Applicant'}</span>
              </p>
            </div>
          </div>

          {/* Controls & Actions */}
          <div className="flex items-center space-x-1 sm:space-x-2 shrink-0">
            {/* Desktop Tabs (lg+) */}
            {resume.parsed_data && (
              <div className="hidden lg:flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 mr-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('document')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                    activeTab === 'document' || activeTab === 'info' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Document View
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('parsed')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer ${
                    activeTab === 'parsed' ? 'bg-white text-[#D10043] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sparkles size={12} />
                  <span>Extracted Details</span>
                </button>
              </div>
            )}

            {/* Desktop Image Zoom / Rotate Controls (active when image) */}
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

            {/* Desktop Toggle Details Panel */}
            <button
              type="button"
              onClick={() => setShowDetails(!showDetails)}
              title={showDetails ? 'Hide filing details panel' : 'Show filing details panel'}
              className={`hidden lg:flex p-2 rounded-xl text-xs font-semibold border transition-colors items-center gap-1.5 cursor-pointer ${
                showDetails
                  ? 'bg-slate-100 border-slate-300 text-slate-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Info size={16} />
              <span>{showDetails ? 'Hide Info' : 'Show Info'}</span>
            </button>

            {/* Print Button */}
            <button
              type="button"
              onClick={handlePrint}
              title="Print document"
              className="p-1.5 sm:p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors cursor-pointer"
            >
              <Printer size={16} />
            </button>

            {/* Fullscreen Toggle */}
            <button
              type="button"
              onClick={() => setIsFullscreen(!isFullscreen)}
              title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              className="hidden sm:flex p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
            >
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>

            {/* DOWNLOAD BUTTON */}
            <button
              type="button"
              onClick={handleDownload}
              disabled={isDownloading}
              title="Download file"
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 bg-[#D10043] hover:bg-[#b00038] disabled:opacity-60 text-white rounded-lg text-xs font-semibold shadow-xs hover:shadow-sm hover:shadow-rose-500/25 active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              {isDownloading ? (
                <Loader2 size={14} className="animate-spin sm:w-[15px] sm:h-[15px]" />
              ) : (
                <Download size={14} className="sm:w-[15px] sm:h-[15px]" />
              )}
              <span className="hidden sm:inline">{isDownloading ? 'Downloading...' : 'Download'}</span>
            </button>

            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              title="Close viewer"
              aria-label="Close viewer"
              className="p-1.5 sm:p-2 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        {/* MOBILE SUB-NAVIGATION BAR (< lg) */}
        <div className="lg:hidden flex items-center justify-between px-3 py-1.5 bg-slate-50 border-b border-slate-200 text-xs shrink-0">
          <div className="flex items-center space-x-1 bg-slate-200/70 p-0.5 rounded-lg w-full max-w-sm">
            <button
              type="button"
              onClick={() => setActiveTab('document')}
              className={`flex-1 py-1 px-2 rounded-md font-semibold text-center transition-all cursor-pointer text-xs ${
                activeTab === 'document' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Document
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('info')}
              className={`flex-1 py-1 px-2 rounded-md font-semibold text-center transition-all cursor-pointer text-xs ${
                activeTab === 'info' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Filing Info
            </button>
            {resume.parsed_data && (
              <button
                type="button"
                onClick={() => setActiveTab('parsed')}
                className={`flex-1 py-1 px-2 rounded-md font-semibold text-center transition-all cursor-pointer text-xs flex items-center justify-center gap-1 ${
                  activeTab === 'parsed' ? 'bg-white text-[#D10043] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles size={11} />
                <span>Extracted</span>
              </button>
            )}
          </div>
          {isImage && activeTab === 'document' && (
            <div className="flex items-center space-x-1 pl-2">
              <button
                type="button"
                onClick={handleZoomOut}
                className="p-1 text-slate-600 hover:text-slate-900 bg-white rounded border border-slate-200"
              >
                <ZoomOut size={13} />
              </button>
              <span className="text-xs font-semibold text-slate-600 px-1">{zoom}%</span>
              <button
                type="button"
                onClick={handleZoomIn}
                className="p-1 text-slate-600 hover:text-slate-900 bg-white rounded border border-slate-200"
              >
                <ZoomIn size={13} />
              </button>
              <button
                type="button"
                onClick={handleRotate}
                className="p-1 text-slate-600 hover:text-slate-900 bg-white rounded border border-slate-200"
              >
                <RotateCw size={13} />
              </button>
            </div>
          )}
        </div>

        {/* MAIN BODY AREA */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-slate-100">
          {/* DOCUMENT VIEWER CANVAS */}
          <section
            className={`flex-1 flex flex-col min-w-0 bg-slate-900/5 relative overflow-hidden ${
              activeTab === 'info' ? 'hidden lg:flex' : 'flex'
            }`}
          >
            {activeTab === 'parsed' ? (
              /* AI PARSED DATA TAB */
              <div className="w-full h-full overflow-y-auto p-4 sm:p-6 custom-scrollbar bg-white">
                <div className="max-w-3xl mx-auto space-y-5 sm:space-y-6">
                  <div className="p-3.5 sm:p-4 bg-gradient-to-r from-rose-50 to-rose-50 border border-rose-100 rounded-xl flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-[#D10043] text-white shrink-0 mt-0.5">
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">Extracted Resume Details</h4>
                      <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                        Structured details automatically parsed and indexed from the uploaded resume document.
                      </p>
                    </div>
                  </div>

                  {/* Skills Grid */}
                  {resume.parsed_data?.skills && (
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                      <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
                        Identified Skills & Competencies
                      </h5>
                      <div className="flex flex-wrap gap-1.5">
                        {Array.isArray(resume.parsed_data.skills) ? (
                          resume.parsed_data.skills.map((s: string, idx: number) => (
                            <span
                              key={idx}
                              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800 shadow-2xs"
                            >
                              {s}
                            </span>
                          ))
                        ) : (
                          <p className="text-xs text-slate-600">{String(resume.parsed_data.skills)}</p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Full Parsed Text Dump */}
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                    <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                      Extracted Text Snippet
                    </h5>
                    <pre className="text-xs font-mono text-slate-700 whitespace-pre-wrap break-words leading-relaxed max-h-96 overflow-y-auto custom-scrollbar p-3 bg-white rounded-xl border border-slate-200">
                      {JSON.stringify(resume.parsed_data, null, 2)}
                    </pre>
                  </div>
                </div>
              </div>
            ) : isPdf ? (
              /* PDF VIEWER: Authenticated Blob preview with loading & error fallback */
              <div className="w-full h-full flex flex-col p-1.5 sm:p-3 relative">
                {isDocLoading ? (
                  <div className="w-full h-full rounded-xl border border-slate-200 bg-white flex flex-col items-center justify-center p-6 text-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-rose-50 text-[#D10043] flex items-center justify-center">
                      <Loader2 size={24} className="animate-spin" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-800">Loading Resume Document...</p>
                      <p className="text-xs text-slate-500 mt-0.5">Preparing secure inline preview for {resume.filename}</p>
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
              /* IMAGE VIEWER: Authenticated Blob preview for scanned photos and camera scans */
              <div className="w-full h-full overflow-auto flex items-center justify-center p-3 sm:p-4 custom-scrollbar select-none">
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
                      style={{ maxHeight: isFullscreen ? '90vh' : '80vh' }}
                    />
                  </div>
                )}
              </div>
            ) : (
              /* FALLBACK VIEWER FOR DOCX OR OTHER FORMATS */
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center">
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-white border border-slate-200 shadow-xs flex items-center justify-center text-[#D10043] mb-4">
                  <FileText size={32} className="sm:w-9 sm:h-9" />
                </div>
                <h3 className="text-base sm:text-lg font-semibold text-slate-900 mb-1">{resume.filename}</h3>
                <p className="text-xs text-slate-500 max-w-md mb-6 leading-relaxed">
                  This document format ({ext.toUpperCase()}) is stored in the resume repository. You can download the file to inspect full formatting, or read the extracted contents below.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="px-4 py-2.5 bg-[#D10043] hover:bg-[#b00038] text-white rounded-lg text-xs font-semibold shadow-xs hover:shadow-sm transition-all flex items-center gap-2 cursor-pointer"
                  >
                    <Download size={16} />
                    <span>Download {ext.toUpperCase()} File</span>
                  </button>
                  {resume.parsed_data && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('parsed')}
                      className="px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer"
                    >
                      <Sparkles size={16} className="text-[#D10043]" />
                      <span>View Extracted Details</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* RIGHT SIDE PANEL: FILING & CANDIDATE DETAILS */}
          <aside
            className={`w-full lg:w-96 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col shrink-0 overflow-y-auto custom-scrollbar ${
              activeTab === 'info'
                ? 'flex flex-1 lg:flex-none'
                : showDetails
                ? 'hidden lg:flex'
                : 'hidden'
            }`}
          >
            <div className="p-4 sm:p-6 space-y-5 sm:space-y-6">
              {/* Physical Filing Vault Reference Card */}
              <div className="p-4 rounded-xl bg-gradient-to-br from-slate-900 to-slate-800 text-white shadow-sm relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-[#D10043]/15 rounded-full blur-2xl -mr-16 -mt-16 pointer-events-none" />
                <div className="relative z-10">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-rose-400 flex items-center gap-1">
                      <FolderArchive size={12} />
                      Physical Storage Location
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyLocation}
                      className="text-xs font-semibold text-white/70 hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
                      title="Copy filing location to clipboard"
                    >
                      {copiedLocation ? (
                        <>
                          <Check size={12} className="text-emerald-400" />
                          <span className="text-emerald-400 font-semibold">Copied!</span>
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

                  <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between text-xs text-white/70">
                    <span>Submitted:</span>
                    <span className="font-semibold text-white">
                      {formatDate(resume.submission_date)}
                    </span>
                  </div>

                  {resume.hr_name && (
                    <div className="mt-1 flex items-center justify-between text-xs text-white/70">
                      <span>Stored by:</span>
                      <span className="font-semibold text-white">{resume.hr_name}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Candidate Info */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5 sm:mb-3 flex items-center gap-1.5">
                  <User size={14} className="text-[#D10043]" />
                  Candidate Credentials
                </h4>
                <div className="space-y-2 sm:space-y-2.5">
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                    <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Full Name</span>
                    <span className="text-xs font-semibold text-slate-900">{resume.candidate_name}</span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                    <div>
                      <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Target Requisition</span>
                      <span className="text-xs font-semibold text-slate-900">{resume.target_job_title || 'Unassigned / Open'}</span>
                    </div>
                    <Briefcase size={16} className="text-slate-400 shrink-0" />
                  </div>

                  {resume.candidate_email && (
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                      <div className="min-w-0 pr-2">
                        <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Email Address</span>
                        <a
                          href={`mailto:${resume.candidate_email}`}
                          className="text-xs font-semibold text-[#D10043] hover:underline truncate block"
                        >
                          {resume.candidate_email}
                        </a>
                      </div>
                      <Mail size={16} className="text-slate-400 shrink-0" />
                    </div>
                  )}

                  {resume.candidate_phone && (
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                      <div>
                        <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Contact Number</span>
                        <a href={`tel:${resume.candidate_phone}`} className="text-xs font-semibold text-slate-800 hover:text-[#D10043]">
                          {resume.candidate_phone}
                        </a>
                      </div>
                      <Phone size={16} className="text-slate-400 shrink-0" />
                    </div>
                  )}
                </div>
              </div>

              {/* HR Notes / Submission Context */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                  <Info size={14} className="text-[#D10043]" />
                  HR Notes & Context
                </h4>
                <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-100 text-xs text-slate-700 leading-relaxed font-medium">
                  {resume.notes || (
                    <span className="text-slate-400 italic">No notes recorded for this physical submission.</span>
                  )}
                </div>
              </div>

              {/* Edit & Download Actions */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={isDownloading}
                  className="w-full py-2.5 px-4 bg-[#D10043] hover:bg-[#b00038] disabled:opacity-60 text-white rounded-lg text-xs font-semibold transition-all shadow-xs hover:shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isDownloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                  <span>{isDownloading ? 'Downloading File...' : 'Download Resume File'}</span>
                </button>

                {onEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      onEdit(resume);
                    }}
                    className="w-full py-2 px-4 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Edit Filing Details & Notes</span>
                  </button>
                )}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};

export default ViewPhysicalResumeModal;
