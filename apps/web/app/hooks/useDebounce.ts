'use client';

import { useEffect, useState } from 'react';

/**
 * Trả về giá trị đã được debounce sau `delayMs` mili-giây (mặc định 300ms)
 * để tránh gọi API liên tục trên mỗi lần gõ phím ở các ô tìm kiếm danh sách.
 */
export function useDebounce<T>(value: T, delayMs: number = 300): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);

    return () => {
      clearTimeout(timer);
    };
  }, [value, delayMs]);

  return debouncedValue;
}
