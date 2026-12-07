export type PageToken = number | 'ellipsis';

export interface PaginatedSlice<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startItem: number;
  endItem: number;
}

export function clampPage(page: number, totalPages: number): number {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.min(Math.floor(page), safeTotal);
}

export function paginateItems<T>(items: readonly T[], page: number, pageSize: number): PaginatedSlice<T> {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = clampPage(page, totalPages);
  const startIdx = (safePage - 1) * safeSize;
  const paged = items.slice(startIdx, startIdx + safeSize);

  return {
    items: paged,
    page: safePage,
    pageSize: safeSize,
    totalItems,
    totalPages,
    startItem: totalItems === 0 ? 0 : startIdx + 1,
    endItem: totalItems === 0 ? 0 : startIdx + paged.length,
  };
}

/**
 * Build a compact numbered page list with ellipsis, e.g.:
 * [1, 'ellipsis', 4, 5, 6, 'ellipsis', 12]
 */
export function getPaginationWindow(currentPage: number, totalPages: number, siblingCount = 1): PageToken[] {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  const safeCurrent = clampPage(currentPage, safeTotal);
  const maxSimple = siblingCount * 2 + 5;
  if (safeTotal <= maxSimple) {
    return Array.from({ length: safeTotal }, (_, i) => i + 1);
  }

  const leftSibling = Math.max(safeCurrent - siblingCount, 1);
  const rightSibling = Math.min(safeCurrent + siblingCount, safeTotal);

  const showLeftDots = leftSibling > 2;
  const showRightDots = rightSibling < safeTotal - 1;

  if (!showLeftDots && showRightDots) {
    const leftCount = 3 + siblingCount * 2;
    const leftRange = Array.from({ length: leftCount }, (_, i) => i + 1);
    return [...leftRange, 'ellipsis', safeTotal];
  }

  if (showLeftDots && !showRightDots) {
    const rightCount = 3 + siblingCount * 2;
    const rightRange = Array.from({ length: rightCount }, (_, i) => safeTotal - rightCount + 1 + i);
    return [1, 'ellipsis', ...rightRange];
  }

  const middleRange = Array.from({ length: rightSibling - leftSibling + 1 }, (_, i) => leftSibling + i);
  return [1, 'ellipsis', ...middleRange, 'ellipsis', safeTotal];
}
