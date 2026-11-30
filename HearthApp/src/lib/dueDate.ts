export function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(dateStr);
  due.setHours(0, 0, 0, 0);
  return Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function dueLabel(isDue: boolean, daysAway: number | null): string {
  if (isDue || (daysAway !== null && daysAway <= 0)) return 'due now';
  if (daysAway === 1) return 'due tomorrow';
  if (daysAway !== null) return `due in ${daysAway} days`;
  return '';
}

export function isDueSoon(isDue: boolean, daysAway: number | null): boolean {
  return isDue || (daysAway !== null && daysAway <= 3);
}