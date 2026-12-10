export function inferLevelFromExperience(years: number | null | undefined): string {
  if (years == null || Number.isNaN(years)) return 'Fresher';
  if (years < 1) return 'Fresher';
  if (years < 2) return 'Junior';
  if (years < 3) return 'Mid';
  if (years < 5) return 'Senior';
  return 'Lead';
}
