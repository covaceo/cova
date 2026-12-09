import type { Session } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabaseClient";

type SessionGrant = { current: () => boolean; permits: (session: Session) => boolean };
export async function authorizedFetch(input: RequestInfo | URL, init: RequestInit = {}, grant?: SessionGrant) {
  const client = getSupabaseClient();
  const { data } = client ? await (grant ? client.auth.getSessionWhile(grant.current) : client.auth.getSession()) : { data: { session: null } };
  const accessToken = data.session?.access_token;
  if (!accessToken || !data.session || (grant && (!grant.current() || !grant.permits(data.session)))) {
    throw new Error("Sign in to use secure account connections.");
  }

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);

  return fetch(input, {
    ...init,
    credentials: "include",
    headers,
  });
}
