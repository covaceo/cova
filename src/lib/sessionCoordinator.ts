import type { Session } from '@supabase/supabase-js';
import type { SessionSlot } from './storageScope';

// Main slot remains a JSON Session so accepted pre-coordinator sessions can be read.
// Generation and revision commit atomically with credentials in one setItem. Only
// empty slots consult the retirement record written *before* removing the session.
export type Stamp = { generation: string; identity: string; revision: number };
export type Change = 'SIGNED_IN' | 'TOKEN_REFRESHED' | 'SIGNED_OUT';
type Outcome = {session: Session | null; terminal: boolean};
type Options = {store: Storage; key: string; isolatedKey?: string; identity: (s: Session | null) => string;
  lock: <T>(fn: () => T) => Promise<T>; exchange: (refresh: string, beforeDispatch?: () => void) => Promise<Outcome>; notify: (e: Change) => void; legacyRetired?: () => void};
type Claim = {stamp: Stamp; id: string; until: number; retry?: boolean};
const sameLogin = (a: Stamp, b: Stamp) => a.generation === b.generation && a.identity === b.identity;
const sameRevision = (a: Stamp, b: Stamp) => sameLogin(a,b) && a.revision === b.revision;
const result = (session: Session | null, error: Error | null = null) => ({data:{session}, error});
const sameCredentials = (a: Session | null, b: Session | null) => a?.access_token === b?.access_token && a?.refresh_token === b?.refresh_token;
const unavailable = () => new Error('Session refresh temporarily unavailable.');

// sessionIdentity writes user.id + ':' + session_id. Only attribute stored
// metadata when the two nonempty components have an unambiguous boundary.
function metadataBelongsTo(owner: string, generation: unknown, identity: unknown) {
  if (typeof generation !== 'string' || !generation) return false;
  if (generation.startsWith('legacy:')) {
    const legacy = generation.slice('legacy:'.length);
    if (identity !== '' && identity !== undefined && identity !== legacy) return false;
    identity = legacy; // Explicit legacy retirement stored only the generation.
  }
  if (typeof identity !== 'string' || !owner) return false;
  const [userId, sessionId, extra] = identity.split(':', 3);
  return userId === owner && !!sessionId && extra === undefined;
}
const deletedRetirement = () => ({generation:crypto.randomUUID()});

export class SessionCoordinator {
  private stamps = new WeakMap<Session, Stamp>();
  constructor(private options: Options) {}
  private get store() {return this.options.store;}
  private get key() {
    const isolated = this.options.isolatedKey;
    return isolated && this.store.getItem(isolated) !== null ? isolated : this.options.key;
  }
  snapshot() {return this.snapshotAt(this.key);}
  private snapshotAt(key: string) {
    const row = JSON.parse(this.store.getItem(key) || 'null');
    if (!row) {
      const end = JSON.parse(this.store.getItem(key+'-retired') || 'null');
      return { session:null, stamp:{generation:end?.generation || 'empty', identity:'', revision:0}, natural:end?.natural || '' };
    }
    const identity = this.options.identity(row);
    if (!identity) throw new Error('Cannot identify the stored session.');
    const {covaOwner, ...session} = row;
    // #178 writes a plain Session when it renews an email login. Keep only
    // the installation identity separately, never another credential pair.
    const installed = !covaOwner && key === this.options.key ? JSON.parse(this.store.getItem(key+'-login') || 'null') : null;
    const stamp: Stamp = covaOwner || {generation:installed?.identity === identity ? installed.generation : 'legacy:'+identity, identity, revision:0};
    if (stamp.identity !== identity || typeof stamp.generation !== 'string' || !stamp.generation || !Number.isSafeInteger(stamp.revision) || stamp.revision < 0) throw unavailable();
    this.stamps.set(session, stamp);
    return {session:session as Session, stamp, natural:''};
  }
  // A private callback has no installed stamp. A rotation keeps the login key;
  // a new installation (even by the same member) never inherits it.
  loginOf(session: Session) {
    const stamp = this.stamps.get(session);
    // Tab-local records keyed by this opaque login are included in explicit
    // owner-namespace deletion without relying on the active owner pointer.
    return stamp ? JSON.stringify([stamp.generation, stamp.identity])+':'+encodeURIComponent(session.user.id.trim().toLowerCase()) : '';
  }
  capture() {return this.snapshot().stamp;}
  peek() {return this.snapshot().session;}
  matchesAttempt(before: Stamp, recovery = false) {
    const now = this.snapshot();
    return sameLogin(before, now.stamp) || (recovery && !!before.identity && !now.session && before.generation === now.stamp.generation && now.natural === before.identity);
  }
  owns(session: Session) {
    const current = this.capture(), stamp = this.stamps.get(session);
    return !!stamp && sameLogin(current,stamp) && this.options.identity(session) === current.identity;
  }
  currentRevision(session: Session) {
    const stamp = this.stamps.get(session);
    const now = this.snapshot();
    return !!stamp && sameRevision(now.stamp, stamp) && sameCredentials(now.session, session);
  }
  private save(session: Session, stamp: Stamp, key = this.key) {
    const { access_token, refresh_token, user, expires_at, expires_in, token_type } = session;
    this.store.setItem(key, JSON.stringify({ access_token, refresh_token, user, expires_at, expires_in, token_type, covaOwner:stamp }));
    this.stamps.set(session, stamp);
  }
  // ...Locked methods run synchronously in the caller's publication transaction.
  installLocked(session: Session, isolate = false) {
    const identity = this.options.identity(session);
    if (!identity || !session.refresh_token) throw unavailable();
    const key = isolate ? this.options.isolatedKey : this.key;
    if (!key) throw unavailable();
    const stamp = {generation:crypto.randomUUID(),identity,revision:0};
    if (key === this.options.key) {
      const marker = key+'-login', previous = this.store.getItem(marker);
      this.store.setItem(marker,JSON.stringify({generation:stamp.generation,identity}));
      try { this.save(session,stamp,key); }
      catch (error) {
        if (previous === null) this.store.removeItem(marker); else this.store.setItem(marker,previous);
        throw error;
      }
    } else this.save(session,stamp,key);
    this.options.notify('SIGNED_IN');
  }
  private retireLocked(stamp: Stamp, reason: 'natural' | 'explicit' | 'deleted', key = this.key) {
    const end = reason === 'deleted' ? deletedRetirement()
      : {generation:stamp.generation, natural:reason === 'natural' ? stamp.identity : ''};
    this.store.setItem(key+'-retired', JSON.stringify(end));
    // An empty isolated slot is a tombstone: an old tab may still own the
    // legacy email login. It must never become this build's login on logout.
    if (key === this.options.isolatedKey) this.store.setItem(key, 'null');
    else {
      this.store.removeItem(key);
      // Deletion checks the marker's own identity: an older build may have
      // replaced the row without replacing a different member's marker.
      if (reason !== 'deleted') this.store.removeItem(key+'-login');
      this.options.legacyRetired?.();
    }
    if (this.key === key) this.options.notify('SIGNED_OUT');
  }
  // Confirmed deletion can retire another installation of the same owner,
  // not a successor with the same user id. Never fall back between slots.
  private deletionSlot(owner: string, slot: SessionSlot) {
    const key = slot === 'legacy' ? this.options.key : this.options.isolatedKey;
    if (!key) return null;
    const raw = this.store.getItem(key);
    if (raw === null || raw === 'null') return {key, member:null};
    const {session, stamp} = this.snapshotAt(key);
    return {key, member:session?.user.id === owner ? {stamp, login:this.loginOf(session)} : null};
  }
  deletionLogin(owner: string, slot: SessionSlot) {return this.deletionSlot(owner, slot)?.member?.login || '';}
  private deletionMetadata(key: string) {
    const raw = this.store.getItem(key);
    if (raw === null) return null;
    try {return JSON.parse(raw);} catch {return null;} // Unrecognizable: leave it alone.
  }
  removeDeletedLoginLocked(owner: string, slot: SessionSlot, expectedLogin: string) {
    const found = this.deletionSlot(owner,slot);
    if (!owner || !found || (found.member?.login || '') !== expectedLogin) return false;
    const {key, member} = found;
    if (member) this.retireLocked(member.stamp,'deleted',key);
    else {
      const end = this.deletionMetadata(key+'-retired');
      if (metadataBelongsTo(owner,end?.generation,end?.natural)) this.store.setItem(key+'-retired',JSON.stringify(deletedRetirement()));
    }
    const ownedStamp = (stamp?: Stamp) => stamp && (
      (member && sameLogin(member.stamp,stamp)) || metadataBelongsTo(owner,stamp.generation,stamp.identity)
    );
    if (key === this.options.key && ownedStamp(this.deletionMetadata(key+'-login'))) this.store.removeItem(key+'-login');
    if (ownedStamp(this.deletionMetadata(key+'-refresh')?.stamp)) this.store.removeItem(key+'-refresh');
    return true;
  }
  removeLocked(session: Session) {
    if (!this.owns(session)) return false;
    this.retireLocked(this.capture(),'explicit');
    return true;
  }
  // A claim spans I/O; the short publication lock never does. Its nonce fences
  // abandoned/late holders. If a tab dies in flight we cannot know whether
  // its credential rotated. Never replay that ambiguous revision on timeout.
  private claim(key = this.key) {return JSON.parse(this.store.getItem(key+'-refresh') || 'null') as Claim | null;}
  async read() {
    const answer = await this.readCurrent();
    return !answer.data.session || this.currentRevision(answer.data.session) ? answer : result(null, unavailable());
  }
  async readWhile(allowed: () => boolean) {
    if (!allowed()) return result(null, unavailable());
    const answer = await this.readCurrent(allowed);
    return allowed() && (!answer.data.session || this.currentRevision(answer.data.session)) ? answer : result(null, unavailable());
  }
  private async readCurrent(allowed?: () => boolean) {
    const key = this.key;
    const initial = this.snapshotAt(key);
    if (!initial.session || (initial.session.expires_at || 0)*1000 > Date.now()+90_000) return result(initial.session);
    const stamp = initial.stamp, attempt = crypto.randomUUID();
    const fallback = (s: Session | null) => result(s && (s.expires_at || 0)*1000 > Date.now() ? s : null, unavailable());
    for (;;) {
      const decision = await this.options.lock(() => {
        if (allowed && !allowed()) return {done:result(null, unavailable())};
        const now = this.snapshotAt(key);
        if (key !== this.key || !sameLogin(stamp, now.stamp)) return {done:result(null, unavailable())};
        if (!sameRevision(stamp, now.stamp)) return {done:result(now.session)};
        const claim = this.claim();
        if (claim && sameRevision(stamp,claim.stamp)) {
          if (claim.until > Date.now()) return claim.retry ? {done:fallback(now.session)} : {wait:true};
          if (!claim.retry) return {done:fallback(now.session)};
        }
        if (!sameCredentials(initial.session,now.session)) return {done:result(now.session)};
        this.store.setItem(key+'-refresh',JSON.stringify({stamp,id:attempt,until:Date.now()+60_000}));
        return {token:now.session!.refresh_token};
      });
      if (decision.done) return decision.done;
      if (decision.wait) {await new Promise(resolve=>setTimeout(resolve,100)); continue;}
      let outcome: Outcome;
      // A scoped read may outlive its page or wait inside the SDK. Check at
      // the actual fetch boundary, not merely when reserving this revision.
      let dispatched = false;
      const beforeDispatch = allowed && (() => {
        if (!allowed() || key !== this.key || !this.currentRevision(initial.session!) || this.claim(key)?.id !== attempt) throw unavailable();
        dispatched = true;
      });
      try {
        outcome = !allowed || allowed() ? await this.options.exchange(decision.token!, beforeDispatch) : {session:null, terminal:false};
      } catch {outcome = {session:null, terminal:false};}
      return this.options.lock(() => {
        const now = this.snapshotAt(key);
        if (this.claim(key)?.id !== attempt) return result(null,unavailable());
        if (!sameRevision(stamp,now.stamp) || !sameCredentials(initial.session,now.session)) {
          this.store.removeItem(key+'-refresh');
          return result(null,unavailable());
        }
        if (allowed && !dispatched) {
          // No request left this tab. Release only our own unused reservation.
          this.store.removeItem(key+'-refresh');
          return result(null, unavailable());
        }
        // Settle an exchange already sent, even if the initiating page left:
        // its rotated credential belongs to the same durable login revision.
        if (outcome.session && this.options.identity(outcome.session) === stamp.identity && outcome.session.refresh_token && (outcome.session.expires_at || 0)*1000 > Date.now()) {
          this.save(outcome.session,{...stamp,revision:stamp.revision+1},key);
          if (this.key === key) this.options.notify('TOKEN_REFRESHED');
        } else if (outcome.terminal) this.retireLocked(stamp,'natural',key);
        else {
          this.store.setItem(key+'-refresh',JSON.stringify({stamp,id:attempt,until:Date.now()+5000,retry:true}));
          return fallback(this.key === key ? now.session : null);
        }
        this.store.removeItem(key+'-refresh');
        return this.key === key ? result(this.snapshotAt(key).session) : result(null, unavailable());
      });
    }
  }
}
