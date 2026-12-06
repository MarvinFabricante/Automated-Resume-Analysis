import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationProps {
  currentPage: number;
  totalItems: number;
  itemsPerPage: number | 'all';
  onPageChange: (page: number) => void;
  onItemsPerPageChange: (items: number | 'all') => void;
}

const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalItems,
  itemsPerPage,
  onPageChange,
  onItemsPerPageChange,
}) => {
  if (totalItems === 0) return null;

  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(totalItems / itemsPerPage);
  const startItem = itemsPerPage === 'all' ? 1 : (currentPage - 1) * itemsPerPage + 1;
  const endItem =
    itemsPerPage === 'all'
      ? totalItems
      : Math.min(currentPage * (itemsPerPage as number), totalItems);

  const getPageNumbers = (): (number | string)[] => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: (number | string)[] = [1];
    if (currentPage > 3) pages.push('...');
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    if (currentPage < totalPages - 2) pages.push('...');
    pages.push(totalPages);
    return pages;
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.04)] px-4 sm:px-5 py-3.5 mt-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 font-medium">
      {/* Left: Summary & Page Size */}
      <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2.5 sm:gap-3 w-full sm:w-auto">
        <span>
          Showing{' '}
          <strong className="font-semibold text-slate-900 tabular-nums">
            {startItem}–{endItem}
          </strong>{' '}
          of <strong className="font-semibold text-slate-900 tabular-nums">{totalItems}</strong>{' '}
          {totalItems === 1 ? 'candidate' : 'candidates'}
        </span>

        <span className="text-slate-300 hidden sm:inline">•</span>

        <div className="flex items-center gap-2">
          <label htmlFor="screening-page-size" className="text-slate-500">
            Per page:
          </label>
          <select
            id="screening-page-size"
            value={itemsPerPage}
            onChange={(e) =>
              onItemsPerPageChange(
                e.target.value === 'all' ? 'all' : parseInt(e.target.value, 10)
              )
            }
            className="h-8 bg-slate-50 border border-slate-200 rounded-lg px-2.5 text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#D10043] cursor-pointer"
          >
            <option value={5}>5</option>
            <option value={10}>10</option>
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value="all">All</option>
          </select>
        </div>
      </div>

      {/* Right: Page Buttons */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center w-full sm:w-auto gap-1.5">
          <button
            type="button"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage === 1}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            title="Previous page"
          >
            <ChevronLeft size={14} />
            <span>Prev</span>
          </button>

          <div className="hidden sm:flex items-center gap-1">
            {getPageNumbers().map((p, idx) => {
              if (p === '...') {
                return (
                  <span key={idx} className="px-1.5 text-slate-400 font-semibold">
                    ...
                  </span>
                );
              }
              const isCurrent = p === currentPage;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onPageChange(Number(p))}
                  aria-current={isCurrent ? 'page' : undefined}
                  className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#D10043] text-white shadow-2xs'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>

          <span className="sm:hidden px-3 py-1 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg tabular-nums">
            Page {currentPage} / {totalPages}
          </span>

          <button
            type="button"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage === totalPages}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            title="Next page"
          >
            <span>Next</span>
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
};

export default Pagination;
