export type Release = { minimum: number; latest: number };
export function updateFor(app: string, policy: unknown): 'required' | 'optional' | null {
  const build = Number(/\((\d+)\)$/.exec(app)?.[1]);
  if (!build || !policy || typeof policy !== 'object') return null;
  const { minimum, latest } = policy as Release;
  if (![minimum, latest].every(x => Number.isSafeInteger(x) && x >= 0) || minimum > latest) return null;
  return build < minimum ? 'required' : build < latest ? 'optional' : null;
}
