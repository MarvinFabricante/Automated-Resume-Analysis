import React, { useState, useRef } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from '@/utils/navigation';
import candidateService from '../../../services/candidateService';
import {
  FileUp,
  X,
  FileText,
  CheckCircle2,
  ShieldCheck,
  ArrowRight,
  Cpu,
  Zap,
  Eye,
  AlertTriangle
} from 'lucide-react';
import Header from '../../../components/layout/Header';
import Footer from '../../../components/layout/Footer';
import RecruitmentTermsModal from '../../../components/modals/shared/RecruitmentTermsModal';
import ResumePreviewModal from '../../../components/modals/shared/ResumePreviewModal';

import { formatUploadOrParseError } from '../../../utils/errorUtils';

const SmartUploadPage: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isComplete, setIsComplete] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [isTermsAccepted, setIsTermsAccepted] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [extractedData, setExtractedData] = useState<any>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [replaceNotice, setReplaceNotice] = useState<string | null>(null);
  const wasReplacingCompletedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();


  React.useEffect(() => {
    if (cooldown > 0) {
      const timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [cooldown]);

  const checkFileContent = async (file: File): Promise<{ valid: boolean; error?: string }> => {
    try {
      const slice = file.slice(0, 1024);
      const buffer = await slice.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      // Windows PE Executable: 'M' (0x4D), 'Z' (0x5A)
      if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) {
        return {
          valid: false,
          error: 'File rejected by content check: The file content is a Windows executable binary (.exe), not a valid document.'
        };
      }

      // Linux ELF executable: 0x7F, 'E', 'L', 'F'
      if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) {
        return {
          valid: false,
          error: 'File rejected by content check: The file content is an ELF binary executable, not a valid document.'
        };
      }

      // If claimed to be PDF, verify %PDF magic bytes
      if (/\.pdf$/i.test(file.name)) {
        let hasPdfHeader = false;
        for (let i = 0; i < Math.min(bytes.length - 4, 1020); i++) {
          if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46) {
            hasPdfHeader = true;
            break;
          }
        }
        if (!hasPdfHeader) {
          return {
            valid: false,
            error: 'File rejected by content check: The file has a .pdf extension but does not contain valid PDF content (disguised or corrupt file).'
          };
        }
      }

      // If claimed to be DOCX or DOC, verify Word document signature (ZIP PK, OLE CFBF, RTF, or XML)
      if (/\.(docx|doc)$/i.test(file.name)) {
        const isZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
        const isCfbf = bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
        const isRtf = bytes.length >= 5 && bytes[0] === 0x7b && bytes[1] === 0x5c && bytes[2] === 0x72 && bytes[3] === 0x74 && bytes[4] === 0x66;
        let isXml = false;
        try {
          const sliceText = new TextDecoder().decode(bytes.slice(0, 80));
          isXml = sliceText.includes('<?xml') || sliceText.includes('<w:document');
        } catch {
          // ignore
        }

        if (!isZip && !isCfbf && !isRtf && !isXml) {
          return {
            valid: false,
            error: 'File rejected by content check: The file has a Word extension (.docx/.doc) but does not contain valid Microsoft Word document content.'
          };
        }
      }

      return { valid: true };
    } catch {
      return { valid: true };
    }
  };

  const validateAndSetFile = async (selectedFile: File) => {
    setUploadError(null);
    const validTypes = [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "text/plain"
    ];

    if (
      selectedFile &&
      (validTypes.includes(selectedFile.type) ||
        selectedFile.type.startsWith('text/') ||
        selectedFile.type.includes('pdf') ||
        selectedFile.type.includes('word') ||
        selectedFile.type.includes('officedocument') ||
        /\.(pdf|docx|doc|txt|text)$/i.test(selectedFile.name) ||
        (!selectedFile.type && !/\.[a-zA-Z0-9]+$/i.test(selectedFile.name)))
    ) {
      if (selectedFile.size === 0) {
        const msg = "This file is empty (0 bytes). Please upload a valid resume document.";
        setUploadError(msg);
        alert(msg);
        return;
      }

      if (selectedFile.size > 10 * 1024 * 1024) {
        const actualMb = (selectedFile.size / (1024 * 1024)).toFixed(2);
        const msg = `File size (${actualMb} MB) exceeds the 10 MB maximum limit. Resumes or CVs larger than 10 MB cannot be accepted.`;
        setUploadError(msg);
        alert(msg);
        return;
      }

      // Deep content check: reject disguised executables (.exe renamed to .pdf, etc.)
      const contentCheck = await checkFileContent(selectedFile);
      if (!contentCheck.valid) {
        const msg = contentCheck.error || "Invalid or corrupted file content.";
        setUploadError(msg);
        alert(msg);
        return;
      }

      setFile(selectedFile);
      setIsComplete(false);
      setUploadProgress(0);
      setExtractedData(null);

      const shouldAutoAnalyze = wasReplacingCompletedRef.current && isTermsAccepted;
      if (wasReplacingCompletedRef.current || replaceNotice) {
        setReplaceNotice(`Resume replaced with "${selectedFile.name}".`);
      }
      wasReplacingCompletedRef.current = false;

      if (shouldAutoAnalyze) {
        await handleUpload(selectedFile);
      }
    } else {
      const msg = "Invalid file type. Please upload a PDF, Word document, or text file (.pdf, .docx, .doc, .txt).";
      setUploadError(msg);
      alert(msg);
    }
  };

  const handleReplaceResumeClick = () => {
    wasReplacingCompletedRef.current = isComplete;
    setUploadError(null);
    setShowPreviewModal(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
    setFile(null);
    setIsComplete(false);
    setIsUploading(false);
    setUploadProgress(0);
    setExtractedData(null);
    setReplaceNotice('Previous resume cleared. Select a new resume file to replace it.');
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragover") setIsDragging(true);
    else setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      validateAndSetFile(e.dataTransfer.files[0]);
    }
  };

  const handleUpload = async (overrideFile?: File) => {
    const activeFile = overrideFile instanceof File ? overrideFile : file;
    if (!activeFile || !isTermsAccepted || cooldown > 0) return;
    setUploadError(null);
    setIsUploading(true);
    setUploadProgress(20);

    try {
      const response = await candidateService.parseResume(activeFile, {
        onUploadProgress: (progressEvent: any) => {
          const total = progressEvent.total || activeFile.size || 1;
          const percentCompleted = Math.round((progressEvent.loaded * 100) / total);
          setUploadProgress(Math.max(20, Math.min(80, percentCompleted))); // Save last 20% for matching
        }
      });
      
      const extracted = response.data;
      setUploadProgress(100);
      setExtractedData(extracted);
      setIsComplete(true);
    } catch (error: any) {
      console.error("Error parsing resume:", error);
      const formattedMsg = formatUploadOrParseError(
        error,
        "Only resume or CV documents are accepted. Please upload a valid resume file (PDF, DOCX, DOC, or TXT)."
      );
      setUploadError(formattedMsg);
      alert(formattedMsg);
      const status = error?.response?.status;
      if (status === 400 || status === 413 || status === 415 || status === 422) {
        setFile(null);
        setExtractedData(null);
        setIsComplete(false);
        setUploadProgress(0);
        setCooldown(0);
      } else if (status === 429) {
        setCooldown(30);
      } else {
        setCooldown(10);
      }
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 antialiased font-['Inter',_sans-serif] overflow-x-clip flex flex-col">
      <Helmet>
        <title>Smart Upload | Mariwasa Careers</title>
      </Helmet>

      <Header />

      <main className="flex-1 max-w-7xl w-full mx-auto px-3.5 sm:px-6 py-6 sm:py-12">
        <div className="bg-white rounded-3xl sm:rounded-[40px] shadow-xl shadow-slate-200/60 border border-slate-100 overflow-hidden relative">
          <div className="absolute top-0 right-0 w-80 h-80 bg-red-50 rounded-bl-[300px] -mr-20 -mt-20 opacity-50 pointer-events-none"></div>
          
          <div className="p-5 sm:p-8 md:p-16 border-b border-slate-50 bg-gradient-to-b from-slate-50/50 to-transparent relative z-10">
            <div className="flex flex-col md:flex-row md:items-center gap-5 sm:gap-8">
              <div className="w-14 h-14 sm:w-20 sm:h-20 bg-slate-900 rounded-2xl sm:rounded-[28px] flex items-center justify-center text-white shadow-xl shadow-slate-200 shrink-0">
                <Cpu className="w-7 h-7 sm:w-10 sm:h-10 text-[#D60041]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-2">
                  <span className="px-3 py-1 bg-rose-50 border border-rose-100 text-[#D60041] rounded-full text-[11px] font-semibold uppercase tracking-wider inline-flex items-center gap-1.5">
                    <Zap size={11} fill="currentColor" />
                    <span>Smart Role Matching</span>
                  </span>
                </div>
                <h1 className="text-2xl sm:text-3xl md:text-5xl font-bold text-slate-900 tracking-tight mb-3 sm:mb-4">
                  Smart Application <span className="text-[#D60041]">Portal</span>
                </h1>
                <p className="text-sm sm:text-base md:text-lg text-slate-600 font-normal max-w-2xl leading-relaxed">
                  Not sure which role fits? Upload your resume or CV and our screening engine will extract your skills, work experience, and credentials to recommend the best open career opportunities at Mariwasa.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-8 md:p-16">
            <input
              type="file"
              ref={fileInputRef}
              onChange={(e) => {
                const selected = e.target.files?.[0];
                if (selected) {
                  validateAndSetFile(selected);
                }
                e.target.value = '';
              }}
              className="sr-only"
              accept=".pdf,.doc,.docx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
            />

            {replaceNotice && !uploadError && (
              <div
                role="status"
                data-testid="replace-status-banner"
                className="max-w-3xl mx-auto mb-6 p-4 sm:p-5 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start justify-between gap-3 text-emerald-800 shadow-xs animate-in fade-in duration-200"
              >
                <div className="flex items-start gap-3">
                  <CheckCircle2 size={20} className="text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs sm:text-sm font-black text-emerald-900">Resume Management</h4>
                    <p className="text-xs sm:text-sm font-medium text-emerald-700 mt-0.5">{replaceNotice}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReplaceNotice(null)}
                  className="p-1 text-emerald-400 hover:text-emerald-700 rounded-lg transition-colors cursor-pointer"
                  aria-label="Dismiss notification"
                >
                  <X size={16} />
                </button>
              </div>
            )}

            {uploadError && (
              <div
                role="alert"
                data-testid="upload-error-banner"
                className="max-w-3xl mx-auto mb-6 p-4 sm:p-5 bg-rose-50 border border-rose-200 rounded-2xl flex items-start justify-between gap-3 text-rose-800 shadow-xs animate-in fade-in duration-200"
              >
                <div className="flex items-start gap-3">
                  <AlertTriangle size={20} className="text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs sm:text-sm font-black text-rose-900">
                      {/wrong document detected/i.test(uploadError) ? 'Wrong Document Detected' : 'Resume Upload Error'}
                    </h4>
                    <p className="text-xs sm:text-sm font-medium text-rose-700 mt-0.5">{uploadError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setUploadError(null)}
                  className="p-1 text-rose-400 hover:text-rose-700 rounded-lg transition-colors cursor-pointer"
                  aria-label="Dismiss error"
                >
                  <X size={16} />
                </button>
              </div>
            )}

            {!file ? (
              <div
                onDragOver={handleDrag}
                onDragLeave={handleDrag}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`group relative border-2 border-dashed rounded-2xl sm:rounded-[40px] p-6 sm:p-12 md:p-16 text-center cursor-pointer transition-all duration-500 ${
                  isDragging
                    ? "border-[#D60041] bg-pink-50/50 scale-[0.99] shadow-inner"
                    : "border-slate-200 hover:border-[#D60041]/30 hover:bg-slate-50/50 hover:shadow-lg hover:shadow-slate-100"
                }`}
              >
                <div className="w-16 h-16 sm:w-24 sm:h-24 bg-slate-100 text-slate-400 group-hover:text-[#D60041] group-hover:bg-white group-hover:shadow-xl group-hover:shadow-pink-100/50 rounded-2xl sm:rounded-[32px] mb-5 sm:mb-8 flex items-center justify-center mx-auto transition-all duration-500 transform group-hover:rotate-6">
                  <FileUp className="w-8 h-8 sm:w-12 sm:h-12" />
                </div>
                <h3 className="text-xl sm:text-2xl font-bold text-slate-900 mb-2">Direct Resume Upload</h3>
                <p className="text-slate-500 text-sm sm:text-base mb-6 sm:mb-10 font-medium">Drag and drop your file here or click to browse</p>
                <button type="button" className="w-full sm:w-auto inline-flex items-center justify-center bg-slate-900 text-white px-8 sm:px-10 py-3.5 sm:py-4 rounded-xl sm:rounded-2xl font-semibold text-sm sm:text-base hover:bg-[#D60041] transition-all shadow-lg shadow-slate-200 hover:shadow-pink-200 active:scale-95 cursor-pointer">
                  Select Resume Document
                </button>
                <p className="mt-6 sm:mt-8 text-[11px] sm:text-xs text-slate-500 font-semibold leading-relaxed">Supported formats: PDF, DOCX, DOC, TXT · Multi-page Resumes/CVs supported (Max 10 MB)</p>
              </div>
            ) : (
              <div className="max-w-3xl mx-auto space-y-8">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 sm:p-8 bg-slate-50 rounded-2xl sm:rounded-[32px] border border-slate-100 shadow-sm relative overflow-hidden group gap-4">
                  <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-1000 pointer-events-none"></div>
                  <div className="flex items-center min-w-0 relative z-10">
                    <div className="p-3 sm:p-5 bg-white rounded-xl sm:rounded-2xl text-[#D60041] shadow-md mr-3.5 sm:mr-5 shrink-0">
                      <FileText className="w-6 h-6 sm:w-8 sm:h-8" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-base sm:text-xl font-bold text-slate-900 break-words whitespace-normal mb-1">{file.name}</h4>
                      <p className="text-xs sm:text-sm text-slate-500 font-semibold">
                        {(file.size / (1024 * 1024)).toFixed(2)} MB · Analysis Ready
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:justify-end shrink-0 relative z-10">
                    <button
                      id="btn-smart-preview-resume"
                      data-testid="preview-resume-btn"
                      type="button"
                      onClick={() => setShowPreviewModal(true)}
                      className="px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-700 hover:text-[#D60041] border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer"
                      title="Preview Resume"
                    >
                      <Eye size={15} className="text-[#D60041]" />
                      <span>Preview</span>
                    </button>
                    {!isUploading && (
                      <button
                        id="btn-smart-replace-resume"
                        data-testid="replace-resume-btn"
                        type="button"
                        onClick={handleReplaceResumeClick}
                        className="px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-700 hover:text-slate-900 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer"
                        title="Replace Resume"
                      >
                        <FileUp size={15} />
                        <span>Replace</span>
                      </button>
                    )}
                    {!isUploading && !isComplete && (
                      <button
                        type="button"
                        onClick={() => setFile(null)}
                        className="p-2.5 hover:bg-red-50 hover:text-red-500 rounded-full transition-all text-slate-400 border border-transparent hover:border-red-100 cursor-pointer"
                        title="Remove Document"
                      >
                        <X size={20} />
                      </button>
                    )}
                  </div>
                </div>


                {isUploading && (
                  <div className="px-4 space-y-4">
                    <div className="flex justify-between items-end">
                      <div>
                        <span className="block text-[10px] font-black uppercase tracking-[0.2em] text-[#D60041] mb-1">Processing</span>
                        <h4 className="text-lg font-black text-slate-900 flex items-center gap-3">
                          <span className="w-2.5 h-2.5 bg-[#D60041] rounded-full animate-ping" />
                          Extracting Resume Details...
                        </h4>
                      </div>
                      <span className="text-2xl font-black text-slate-900">{uploadProgress}%</span>
                    </div>
                    <div className="w-full bg-slate-100 h-4 rounded-full overflow-hidden p-1 shadow-inner">
                      <div
                        className="bg-gradient-to-r from-[#D60041] to-[#FF4D8D] h-full rounded-full transition-all duration-300 ease-out relative"
                        style={{ width: `${uploadProgress}%` }}
                      >
                        <div className="absolute inset-0 bg-[linear-gradient(45deg,rgba(255,255,255,0.2)_25%,transparent_25%,transparent_50%,rgba(255,255,255,0.2)_50%,rgba(255,255,255,0.2)_75%,transparent_75%,transparent)] bg-[length:20px_20px] animate-[progress-bar-stripes_1s_linear_infinite]"></div>
                      </div>
                    </div>
                  </div>
                )}

                {isComplete && (
                  <div className="space-y-8 animate-in fade-in zoom-in-95 duration-500">
                    {(extractedData?.is_incomplete || extractedData?.needs_clarification) ? (
                      <div className="bg-amber-50 border border-amber-200 p-5 sm:p-8 rounded-2xl sm:rounded-[32px] flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6 shadow-sm">
                        <div className="bg-white text-amber-500 p-4 rounded-2xl shadow-md border border-amber-100 shrink-0">
                          <AlertTriangle size={32} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <h4 className="text-xl font-black text-slate-900">Resume Parsed</h4>
                            {extractedData?.is_incomplete && (
                              <span className="px-2.5 py-0.5 bg-amber-100 text-amber-800 rounded-full text-[10px] font-black uppercase tracking-wider">
                                Flagged Incomplete
                              </span>
                            )}
                            {extractedData?.needs_clarification && (
                              <span className="px-2.5 py-0.5 bg-rose-100 text-[#D60041] rounded-full text-[10px] font-black uppercase tracking-wider">
                                Clarification Needed
                              </span>
                            )}
                          </div>
                          {extractedData?.is_incomplete && (
                            <p className="text-slate-600 font-medium">
                              Missing section(s): <span className="font-bold text-amber-700">{extractedData?.missing_sections?.join(', ') || 'Required section'}</span>. Missing section left empty.
                            </p>
                          )}
                          {extractedData?.needs_clarification && (
                            <p className="text-slate-600 font-medium mt-1">
                              Follow-up questions will appear on the applicant form (e.g.,{' '}
                              <span className="font-bold text-amber-800">
                                {extractedData?.clarification_questions?.[0]?.question || 'years of manufacturing experience'}
                              </span>
                              ).
                            </p>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="bg-green-50 border border-green-100 p-5 sm:p-8 rounded-2xl sm:rounded-[32px] flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6 shadow-sm">
                        <div className="bg-white text-green-500 p-3.5 sm:p-4 rounded-2xl shadow-md border border-green-50 w-fit shrink-0">
                          <CheckCircle2 size={28} />
                        </div>
                        <div>
                          <h4 className="text-lg sm:text-xl font-bold text-slate-900">Resume Parsed</h4>
                          <p className="text-xs sm:text-sm text-slate-600 font-medium mt-0.5 leading-relaxed">Your credentials are ready. Match analysis will run after this review step.</p>
                        </div>
                      </div>
                    )}

                    {/* Extracted Data Display */}
                    <div className="bg-slate-50 border border-slate-100 rounded-2xl sm:rounded-[32px] p-5 sm:p-8 space-y-6">
                      <div className="flex flex-col md:flex-row gap-8 items-start">
                        {extractedData?.profile_image_url && (
                          <div className="shrink-0">
                            <img 
                              src={extractedData.profile_image_url} 
                              alt="Profile" 
                              className="w-32 h-32 rounded-2xl object-cover border-4 border-white shadow-lg"
                            />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <h5 className="text-[10px] font-black uppercase tracking-[0.2em] text-[#D60041] mb-4">Extracted Profile Data</h5>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-6">
                            {[
                              { label: "Full Name", value: extractedData?.fullname },
                              { label: "Email Address", value: extractedData?.email },
                              { label: "Phone Number", value: extractedData?.phone },
                              { label: "Location", value: extractedData?.location },
                              { label: "Job Title", value: extractedData?.job_title },
                              { label: "Company", value: extractedData?.company },
                              { label: "Experience / Relevance", value: extractedData?.relevance || extractedData?.experience },
                              { label: "Total Years", value: extractedData?.years_experience ? `${extractedData.years_experience} years` : null },
                              { label: "Degree", value: extractedData?.degree || extractedData?.highest_degree },
                              { label: "Institution / College", value: extractedData?.institution || extractedData?.college }
                            ].map((item, idx) => (
                              <div key={idx} className="space-y-1 min-w-0">
                                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block">{item.label}</span>
                                {item.value ? (
                                  <p className="text-sm font-bold text-slate-900 break-words whitespace-normal leading-snug">
                                    {item.value}
                                  </p>
                                ) : (
                                  <p className="text-sm font-semibold text-slate-400 italic">Not detected</p>
                                )}
                              </div>
                            ))}
                          </div>

                          {(() => {
                            const skillItems: string[] = Array.isArray(extractedData?.skills_list) && extractedData.skills_list.length > 0
                              ? extractedData.skills_list
                              : (extractedData?.skills ? String(extractedData.skills).split(' | ').map((s: string) => s.trim()).filter(Boolean) : []);
                            const certItems: string[] = Array.isArray(extractedData?.certifications_list) && extractedData.certifications_list.length > 0
                              ? extractedData.certifications_list
                              : (extractedData?.certifications ? String(extractedData.certifications).split(' | ').map((s: string) => s.trim()).filter(Boolean) : []);
                            return (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6 pt-6 border-t border-slate-200/70">
                                <div className="space-y-2 min-w-0">
                                  <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block">Skills ({skillItems.length})</span>
                                  {skillItems.length > 0 ? (
                                    <div className="flex flex-wrap gap-1.5">
                                      {skillItems.map((sk, idx) => (
                                        <span key={idx} className="px-2.5 py-1 rounded-lg bg-white text-slate-700 border border-slate-200 text-xs font-semibold break-words whitespace-normal">
                                          {sk}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <p className="text-sm font-bold text-slate-400 italic">Not detected</p>
                                  )}
                                </div>
                                <div className="space-y-2 min-w-0">
                                  <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block">Certifications & Achievements ({certItems.length})</span>
                                  {certItems.length > 0 ? (
                                    <div className="flex flex-wrap gap-1.5">
                                      {certItems.map((cert, idx) => (
                                        <span key={idx} className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 text-xs font-semibold break-words whitespace-normal">
                                          {cert}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <p className="text-sm font-bold text-slate-400 italic">Not detected</p>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
                      <button
                        id="btn-smart-preview-resume-complete"
                        data-testid="preview-resume-complete-btn"
                        type="button"
                        onClick={() => setShowPreviewModal(true)}
                        className="flex-1 bg-white hover:bg-slate-50 text-slate-800 border-2 border-slate-200 py-3.5 sm:py-5 px-4 rounded-2xl sm:rounded-[24px] text-sm sm:text-base font-bold flex items-center justify-center gap-2.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                      >
                        <Eye size={19} className="text-[#D60041] shrink-0" />
                        <span>Preview Resume</span>
                      </button>
                      <button
                        id="btn-smart-proceed-form"
                        onClick={() => navigate('/applicationform/smart', { 
                          state: { 
                            fileName: file.name, 
                            file: file,
                            isSmart: true,
                            extractedData,
                            personal: {
                              name: extractedData?.fullname,
                              email: extractedData?.email,
                              phone: extractedData?.phone,
                              location: extractedData?.location
                            },
                            experience: {
                              title: extractedData?.job_title || extractedData?.work_experiences?.[0]?.job_title || "",
                              company: extractedData?.company || extractedData?.work_experiences?.[0]?.company_name || "",
                              relevance: extractedData?.relevance || (extractedData?.years_experience ? `${extractedData.years_experience} years` : "")
                            },
                            education: {
                              degree: extractedData?.degree || extractedData?.education_entries?.[0]?.degree_or_course || extractedData?.highest_degree || "",
                              college: extractedData?.institution || extractedData?.college || extractedData?.education_entries?.[0]?.institution_name || ""
                            },
                            skills: Array.isArray(extractedData?.skills_list) && extractedData.skills_list.length > 0
                              ? extractedData.skills_list
                              : (extractedData?.skills ? extractedData.skills.split(' | ').filter(Boolean) : []),
                            certifications: Array.isArray(extractedData?.certifications_list) && extractedData.certifications_list.length > 0
                              ? extractedData.certifications_list
                              : (extractedData?.certifications ? String(extractedData.certifications).split(' | ').filter(Boolean) : []),
                            certifications_details: extractedData?.certifications_details || null,
                            resumeUrl: extractedData?.file_url,
                            rawText: extractedData?.raw_text
                          } 
                        })}
                        className="flex-1 bg-slate-900 hover:bg-[#D60041] text-white py-3.5 sm:py-5 px-4 rounded-2xl sm:rounded-[24px] text-sm sm:text-base font-bold flex items-center justify-center gap-2.5 transition-all shadow-xl hover:shadow-pink-100 active:scale-95 cursor-pointer"
                      >
                        <span>Proceed to Edit Information</span>
                        <ArrowRight size={19} className="shrink-0" />
                      </button>
                    </div>
                  </div>
                )}

                {!isUploading && !isComplete && (
                  <div className="space-y-6 sm:space-y-8">
                    <div className="flex items-start gap-3 sm:gap-4 px-1 sm:px-4">
                      <div className="flex items-center h-6">
                        <input
                          id="terms"
                          type="checkbox"
                          checked={isTermsAccepted}
                          onChange={(e) => setIsTermsAccepted(e.target.checked)}
                          className="w-5 h-5 sm:w-6 sm:h-6 text-[#D60041] border-slate-300 rounded-lg focus:ring-[#D60041] cursor-pointer transition-all"
                        />
                      </div>
                      <label htmlFor="terms" className="text-xs sm:text-sm text-slate-600 font-semibold leading-relaxed cursor-pointer select-none">
                        I authorize Mariwasa Recruitment to process my resume data and agree to the <button type="button" onClick={() => setShowTermsModal(true)} className="text-[#D60041] hover:underline cursor-pointer">Recruitment Terms &amp; Conditions</button>.
                      </label>
                    </div>

                    <button
                      onClick={() => handleUpload()}
                      disabled={!isTermsAccepted}
                      className={`w-full py-4 sm:py-5 px-5 rounded-2xl sm:rounded-[28px] font-bold text-sm sm:text-lg flex items-center justify-center gap-3 transition-all transform shadow-xl active:scale-95 cursor-pointer ${
                        isTermsAccepted && cooldown === 0
                          ? "bg-[#D60041] hover:bg-slate-900 text-white shadow-pink-200 hover:shadow-slate-200 hover:-translate-y-0.5"
                          : "bg-slate-200 text-slate-400 cursor-not-allowed shadow-none"
                      }`}
                    >
                      <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
                      <span>{cooldown > 0 ? `Wait ${cooldown}s` : 'Start Resume Analysis'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="mt-10 sm:mt-16 flex flex-col md:flex-row items-center gap-5 sm:gap-8 p-5 sm:p-8 bg-slate-50 rounded-2xl sm:rounded-[32px] border border-slate-100">
              <div className="flex -space-x-4 shrink-0">
                {[1, 2, 3].map(i => (
                  <div key={i} className="w-12 h-12 rounded-full border-4 border-white bg-slate-200 flex items-center justify-center overflow-hidden">
                    <img src={`https://i.pravatar.cc/100?img=${i+10}`} alt="User" className="w-full h-full object-cover opacity-80" />
                  </div>
                ))}
                <div className="w-12 h-12 rounded-full border-4 border-white bg-slate-900 flex items-center justify-center text-[10px] font-bold text-white relative z-10">
                  +2k
                </div>
              </div>
              <p className="text-sm text-slate-500 font-bold leading-relaxed text-center md:text-left">
                Join <span className="text-slate-900">2,400+ candidates</span> who used Smart Upload this month to find their perfect career path at Mariwasa Siam Ceramics.
              </p>
            </div>
          </div>
        </div>
      </main>

      <ResumePreviewModal
        isOpen={showPreviewModal}
        onClose={() => setShowPreviewModal(false)}
        file={file}
        fileName={file?.name}
        resumeUrl={extractedData?.file_url}
        rawText={extractedData?.raw_text}
        extractedData={extractedData}
        onReplaceFile={(newFile) => {
          wasReplacingCompletedRef.current = isComplete;
          setShowPreviewModal(false);
          validateAndSetFile(newFile);
        }}
        onReplace={handleReplaceResumeClick}
      />

      <RecruitmentTermsModal 
        isOpen={showTermsModal} 
        onClose={() => setShowTermsModal(false)} 
        onAccept={() => setIsTermsAccepted(true)} 
      />

      <Footer />
      
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes progress-bar-stripes {
          from { background-position: 20px 0; }
          to { background-position: 0 0; }
        }
      `}} />
    </div>
  );
};

export default SmartUploadPage;
