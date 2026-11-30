import { useMemo } from 'react';
import { formatTime } from '../utils/time';

export function useFormattedTime(seconds: number): string {
  return useMemo(() => formatTime(seconds), [seconds]);
}
