import {createCoveeColors, type CoveeColors} from './coveeColors';
import {getSupabaseClient} from './supabaseClient';
import {askCovaAccessCurrent} from './askCovaClient';

// Do not trust a session from browser storage alone. The mounted Cova app
// must still hold this exact verified login both before and after each request.
export function createAccountCoveeColors(installed: (owner:string, token:string)=>boolean): CoveeColors {
  const env = (import.meta as ImportMeta & {env?: Record<string,string>}).env;
  return createCoveeColors({
    url: env?.VITE_SUPABASE_URL ?? '',
    key: env?.VITE_SUPABASE_ANON_KEY ?? '',
    getSession: async () => {
      const client = getSupabaseClient();
      if (!client) return null;
      const {data:{session},error} = await client.auth.getSession();
      if (error || !session || !installed(session.user.id, session.access_token)) return null;
      return askCovaAccessCurrent(session.user.id) ? session : null;
    },
  });
}
