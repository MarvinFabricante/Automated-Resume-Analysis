import React from 'react';
import { RotateCcw, UserX } from 'lucide-react';
import CandidateCard, { CandidateItem } from './CandidateCard';
import CandidateTableView from './CandidateTableView';

interface CandidateListProps {
  candidates?: CandidateItem[];
  viewMode?: 'cards' | 'table' | string;
  selectedIds?: (string | number)[];
  onToggleSelect?: (id: string | number) => void;
  onSelectAll?: () => void;
  onOpenDetails: (candidate: CandidateItem) => void;
  onOpenInterview: (candidate: CandidateItem) => void;
  onUpdateStatus: (id: string | number, status: string) => Promise<any> | void;
  onArchiveApplication: (id: string | number) => void;
  onRestoreApplication?: (id: string | number) => void;
  onDeleteApplication: (id: string | number) => void;
  onSkillClick?: (skill: string) => void;
  onResetFilters?: () => void;
}

const CandidateList: React.FC<CandidateListProps> = ({
  candidates = [],
  viewMode = 'cards',
  selectedIds = [],
  onToggleSelect = () => {},
  onSelectAll = () => {},
  onOpenDetails,
  onOpenInterview,
  onUpdateStatus,
  onArchiveApplication,
  onRestoreApplication,
  onDeleteApplication,
  onSkillClick,
  onResetFilters,
}) => {
  if (candidates.length === 0) {
    return (
      <div className="text-center py-16 px-6 bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="w-12 h-12 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-3.5">
          <UserX className="w-6 h-6" />
        </div>
        <h4 className="text-base font-semibold text-slate-900 tracking-tight">
          No candidates match your criteria
        </h4>
        <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto leading-relaxed">
          Try clearing your search query, adjusting the position or AI match filters, or including archived applications.
        </p>
        {onResetFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="mt-4 inline-flex items-center gap-2 h-9 px-4 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
          >
            <RotateCcw size={13} />
            <span>Reset All Filters</span>
          </button>
        )}
      </div>
    );
  }

  const renderCardList = (wrapperClassName = 'space-y-4') => (
    <div className={wrapperClassName}>
      {candidates.map((candidate) => (
        <CandidateCard
          key={candidate.id}
          candidate={candidate}
          isSelected={selectedIds.includes(candidate.id)}
          onToggleSelect={onToggleSelect}
          onOpenDetails={onOpenDetails}
          onOpenInterview={onOpenInterview}
          onUpdateStatus={onUpdateStatus}
          onArchiveApplication={onArchiveApplication}
          onRestoreApplication={onRestoreApplication}
          onDeleteApplication={onDeleteApplication}
          onSkillClick={onSkillClick}
        />
      ))}
    </div>
  );

  if (viewMode === 'table') {
    return (
      <>
        {/* Mobile / Tablet / Small-laptop Card Layout (< xl) */}
        {renderCardList('xl:hidden space-y-4')}

        {/* Desktop Table Layout (xl+) */}
        <div className="hidden xl:block">
          <CandidateTableView
            candidates={candidates}
            selectedIds={selectedIds}
            onToggleSelect={onToggleSelect}
            onSelectAll={onSelectAll}
            onOpenDetails={onOpenDetails}
            onOpenInterview={onOpenInterview}
            onUpdateStatus={onUpdateStatus}
            onArchiveApplication={onArchiveApplication}
            onRestoreApplication={onRestoreApplication}
            onDeleteApplication={onDeleteApplication}
            onSkillClick={onSkillClick}
          />
        </div>
      </>
    );
  }

  return renderCardList();
};

export default CandidateList;
