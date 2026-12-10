import { credentialState } from '#lib/server/auth.ts';
import { database } from '#lib/server/db.ts';
import { getPasskeyConfig, hasPasskeys } from '#lib/server/passkey-state.ts';
import { prepareSetupToken } from '#lib/server/setup-token.ts';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = ({locals,url}) => {
  if (locals.authenticated) redirect(303,'/');
  const loginState=credentialState();
  if(loginState==='setup')prepareSetupToken();
  const config=getPasskeyConfig(url);
  return {loginState,passkeysEnabled:loginState==='ready'&&!!config&&hasPasskeys(database(),config.origin)};
};
