import type { ProgressState, ProgressReceipt, ProgressQuote } from './passportProgress';
export type ProgressInspection={state:ProgressState;quote:ProgressQuote;receipt:ProgressReceipt|null;evidenceHash:string;asOf:string|null};
// Never dispatch reads or writes from stale UI paths.
export async function requestPassportProgress(_owner:string,_body?:Record<string,unknown>,_signal?:AbortSignal):Promise<never>{
 throw new Error('Passport has been retired.');
}
