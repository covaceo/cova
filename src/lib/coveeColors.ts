// Cosmetic metadata only. This is a member preference, not a property of a
// trading account, a workspace snapshot, a conversation or an access grant.
export const colors = {
  sky:   { label: 'Sky',   hex: '#70D9FF' },
  mint:  { label: 'Mint',  hex: '#70E6B8' },
  honey: { label: 'Honey', hex: '#FFDA75' },
  peach: { label: 'Peach', hex: '#FF9C72' },
  rose:  { label: 'Rose',  hex: '#FFA2C5' },
  pearl: { label: 'Pearl', hex: '#EBEFF5' },
} as const;
export type CoveeColor = keyof typeof colors;
export const colorKeys = Object.keys(colors) as CoveeColor[];
export const isCoveeColor = (v: unknown): v is CoveeColor =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(colors, v);
export type CoveeColors = {
  load: (owner: string, signal: AbortSignal) => Promise<CoveeColor>;
  save: (owner: string, color: CoveeColor, signal: AbortSignal) => Promise<void>;
};
type Session = {user: {id: string}; access_token: string} | null;
type Options = {url: string; key: string; getSession: () => Promise<Session>; fetcher?: typeof fetch};

// As in homeScreenRepository, pin the request to the original bearer rather
// than consulting a potentially different login at the time of dispatch.
export function createCoveeColors({url, key, getSession, fetcher = fetch}: Options): CoveeColors {
  async function request(owner: string, signal: AbortSignal, color?: CoveeColor) {
    signal.throwIfAborted();
    const session = await getSession();
    if (!owner || !key || !url || session?.user.id !== owner || !session.access_token || signal.aborted) throw Error('Session changed.');
    const response = await fetcher(new URL('/auth/v1/user', url).href, {
      method: color ? 'PUT' : 'GET', cache:'no-store', redirect:'error', credentials:'omit',
      headers: {Authorization: `Bearer ${session.access_token}`, apikey: key, 'Content-Type':'application/json'},
      ...(color ? {body: JSON.stringify({data:{cova_covee_color:color}})} : {}),
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    });
    if (!response.ok) throw Error('Account preference unavailable.');
    const user = await response.json();
    const latest = await getSession();
    if (user?.id !== owner || latest?.user.id !== owner || latest.access_token !== session.access_token || signal.aborted) throw Error('Session changed.');
    const value: unknown = user.user_metadata?.cova_covee_color;
    return isCoveeColor(value) ? value : null;
  }
  return {
    async load(owner, signal) { return (await request(owner, signal)) ?? 'sky'; },
    async save(owner, color, signal) {
      if (!isCoveeColor(color)) throw Error('Unknown color.');
      await request(owner, signal, color);
      if (await request(owner, signal) !== color) throw Error('Could not confirm your color.');
    },
  };
}
