// The age and username rules, kept free of React Native so `node --test` can check them.

/** True until the 13th birthday (local calendar date). */
export function isUnder13(birthday: Date, now: Date): boolean {
  return new Date(birthday.getFullYear() + 13, birthday.getMonth(), birthday.getDate()) > now;
}

/** YYYY-MM-DD in local time, the format `Me.birthday` stores. */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Why a username can't be used yet, in a few plain words; null when it is fine or still empty. */
export function usernameProblem(name: string): string | null {
  if (!name) return null;
  if (/[^a-z0-9._]/i.test(name)) return 'Only a to z, 0 to 9, dots and underscores.';
  if (name.length < 3) return 'At least 3 characters.';
  if (name.length > 20) return '20 characters at most.';
  return null;
}
