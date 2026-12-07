import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getPaginationWindow, paginateItems } from '@/utils/pagination';

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  startItem: number;
  endItem: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
}

export function usePagination<T>(items: readonly T[], initialPageSize = 10) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  const slice = useMemo(() => paginateItems(items, page, pageSize), [items, page, pageSize]);

  useEffect(() => {
    if (page !== slice.page) {
      setPage(slice.page);
    }
  }, [page, slice.page]);

  const handlePageSizeChange = (nextSize: number) => {
    setPageSize(nextSize);
    setPage(1);
  };

  return {
    ...slice,
    setPage,
    setPageSize: handlePageSizeChange,
    resetPage: () => setPage(1),
  };
}

export function Pagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  startItem,
  endItem,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  itemLabel = 'mục',
}: PaginationProps) {
  if (totalItems === 0) return null;

  const tokens = getPaginationWindow(currentPage, totalPages);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/60 px-4 py-3 text-xs text-slate-600">
      <div className="flex flex-wrap items-center gap-3">
        <span>
          Hiển thị <b className="text-slate-900">{startItem}–{endItem}</b> / <b className="text-slate-900">{totalItems}</b> {itemLabel}
        </span>
        {onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5">
            <span>Số dòng:</span>
            <select
              aria-label="Số dòng mỗi trang"
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800"
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>{size} / trang</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <nav aria-label="Điều hướng phân trang" className="flex items-center gap-1">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => onPageChange(currentPage - 1)}
            aria-label="Trang trước"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft size={14} />
            <span className="hidden sm:inline">Trước</span>
          </button>

          {tokens.map((token, idx) =>
            token === 'ellipsis' ? (
              <span key={`ellipsis-${idx}`} className="px-2 py-1 text-slate-400 select-none">
                …
              </span>
            ) : (
              <button
                key={token}
                type="button"
                aria-current={token === currentPage ? 'page' : undefined}
                onClick={() => onPageChange(token)}
                className={`min-w-[30px] rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  token === currentPage
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-indigo-50 hover:text-indigo-700'
                }`}
              >
                {token}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => onPageChange(currentPage + 1)}
            aria-label="Trang sau"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="hidden sm:inline">Sau</span>
            <ChevronRight size={14} />
          </button>
        </nav>
      )}
    </div>
  );
}
