import type { RequestEvent } from '@sveltejs/kit';
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { database } from './db';
import { CHALLENGE_MS, discardChallenge, issueChallenge, takeChallenge, type ChallengeKind, type PasskeyConfig } from './passkey-state';
import { checkPassword, clearFailures, loginAllowed, registerFailure } from './auth';

export const credentialId=z.string().min(1).max(2048).regex(/^[A-Za-z0-9_-]+$/);
export const credentialResponse=z.object({id:credentialId,type:z.literal('public-key')}).passthrough();
export const passwordInput=z.string().min(1).max(1024);
const cookieName=(kind:ChallengeKind)=>'__Host-shopping-passkey-'+kind;
const cookieOptions={path:'/',secure:true,httpOnly:true,sameSite:'strict' as const};
export function authorizePassword(event:RequestEvent,password:string){
  const ip=event.getClientAddress();
  if(!loginAllowed(ip))throw error(429,'Too many attempts. Try again later.');
  if(!checkPassword(password)){
    registerFailure(ip);
    throw error(403,'Invalid password');
  }
  clearFailures(ip);
}
export function rememberChallenge(event:RequestEvent,config:PasskeyConfig,kind:ChallengeKind,challenge:string,sessionHash:string|null){
  const db=database(),name=cookieName(kind);
  discardChallenge(db,event.cookies.get(name));
  const token=issueChallenge(db,kind,config.origin,challenge,sessionHash,event.getClientAddress());
  if(!token)throw error(429,'Too many pending challenges. Try again later.');
  event.cookies.set(name,token,{...cookieOptions,maxAge:CHALLENGE_MS/1000});
}
export function consumeChallenge(event:RequestEvent,config:PasskeyConfig,kind:ChallengeKind,sessionHash:string|null){
  const name=cookieName(kind),token=event.cookies.get(name);
  event.cookies.delete(name,cookieOptions);
  return takeChallenge(database(),token,kind,config.origin,sessionHash);
}
