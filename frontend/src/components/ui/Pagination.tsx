import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from '@/store/useLocaleStore';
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
  itemLabel,
}: PaginationProps) {
  const { t } = useTranslation();
  if (totalItems === 0) return null;

  const tokens = getPaginationWindow(currentPage, totalPages);
  const resolvedLabel = itemLabel ?? t('pagination.items');

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-olive-200/80 bg-olive-50/70 px-4 py-3 text-xs text-olive-500 dark:border-olive-800 dark:bg-olive-950/60 dark:text-olive-400">
      <div className="flex flex-wrap items-center gap-3">
        <span className="tabular-nums">
          {t('pagination.showing', { start: startItem, end: endItem, total: totalItems, label: resolvedLabel })}
        </span>
        {onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5">
            <span>{t('pagination.rowsPerPage')}</span>
            <select
              aria-label={t('pagination.rowsPerPage')}
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="rounded-lg border px-2 py-1 text-xs font-semibold"
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>{t('pagination.perPage', { size })}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <nav aria-label="Pagination" className="flex items-center gap-1">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => onPageChange(currentPage - 1)}
            aria-label={t('pagination.prev')}
            className="inline-flex items-center gap-1 rounded-lg border border-olive-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-olive-700 transition hover:border-moss-600/50 hover:bg-moss-50 hover:text-moss-800 disabled:cursor-not-allowed disabled:opacity-40 dark:border-olive-700 dark:bg-olive-900 dark:text-olive-200 dark:hover:border-moss-400/60 dark:hover:bg-moss-950/60 dark:hover:text-moss-200"
          >
            <ChevronLeft size={14} />
            <span className="hidden sm:inline">{t('pagination.prev')}</span>
          </button>

          {tokens.map((token, idx) =>
            token === 'ellipsis' ? (
              <span key={`ellipsis-${idx}`} className="select-none px-2 py-1 text-olive-400">
                …
              </span>
            ) : (
              <button
                key={token}
                type="button"
                aria-current={token === currentPage ? 'page' : undefined}
                onClick={() => onPageChange(token)}
                className={`min-w-[30px] rounded-lg px-2.5 py-1.5 text-xs font-semibold tabular-nums transition-colors ${
                  token === currentPage
                    ? 'bg-moss-600 text-white shadow-sm dark:bg-moss-400 dark:text-olive-950'
                    : 'border border-olive-200 bg-white text-olive-700 hover:border-moss-600/50 hover:bg-moss-50 hover:text-moss-800 dark:border-olive-700 dark:bg-olive-900 dark:text-olive-200 dark:hover:border-moss-400/60 dark:hover:bg-moss-950/60 dark:hover:text-moss-200'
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
            aria-label={t('pagination.next')}
            className="inline-flex items-center gap-1 rounded-lg border border-olive-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-olive-700 transition hover:border-moss-600/50 hover:bg-moss-50 hover:text-moss-800 disabled:cursor-not-allowed disabled:opacity-40 dark:border-olive-700 dark:bg-olive-900 dark:text-olive-200 dark:hover:border-moss-400/60 dark:hover:bg-moss-950/60 dark:hover:text-moss-200"
          >
            <span className="hidden sm:inline">{t('pagination.next')}</span>
            <ChevronRight size={14} />
          </button>
        </nav>
      )}
    </div>
  );
}
