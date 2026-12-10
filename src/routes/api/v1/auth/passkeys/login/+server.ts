import type { RequestHandler } from './$types';
import { z } from 'zod';
import { generateAuthenticationOptions, verifyAuthenticationResponse, type AuthenticationResponseJSON } from '@simplewebauthn/server';
import { database, now } from '#lib/server/db.ts';
import { credentialState, clearFailures, loginAllowed, newSession, registerFailure } from '#lib/server/auth.ts';
import { existingUserHandle, getPasskeyConfig, hasPasskeys } from '#lib/server/passkey-state.ts';
import { consumeChallenge, credentialResponse, rememberChallenge } from '#lib/server/passkeys.ts';
import { parsed, response } from '#lib/server/http.ts';

const body=z.discriminatedUnion('action',[
  z.object({action:z.literal('options')}).strict(),
  z.object({action:z.literal('verify'),credential:credentialResponse}).strict()
]);
type StoredKey={id:string;public_key:Buffer;counter:number};
export const POST:RequestHandler=async(event)=>{
  const config=getPasskeyConfig(event.url);
  if(!config)return response({error:'Passkeys require configured HTTPS origin'},403);
  if(credentialState()!=='ready')return response({error:'Login is not configured'},409);
  const ip=event.getClientAddress();
  if(!loginAllowed(ip))return response({error:'Too many attempts. Try again later.'},429);
  const input=await parsed(event,body,65536),db=database();
  if(input.action==='options'){
    if(!hasPasskeys(db,config.origin))return response({error:'No passkey registered'},409);
    const options=await generateAuthenticationOptions({rpID:config.rpID,userVerification:'required',timeout:120000});
    rememberChallenge(event,config,'login',options.challenge,null);
    return response(options);
  }
  const challenge=consumeChallenge(event,config,'login',null);
  const fail=()=>{registerFailure(ip);return response({error:'Invalid passkey'},401);};
  if(!challenge)return fail();
  const credential=input.credential as unknown as AuthenticationResponseJSON;
  const key=db.prepare('SELECT id,public_key,counter FROM passkeys WHERE id=? AND origin=?').get(credential.id,config.origin) as StoredKey|undefined;
  const handle=existingUserHandle(db);
  if(!key||!handle||credential.response?.userHandle!==handle)return fail();
  let verification;
  try{
    verification=await verifyAuthenticationResponse({response:credential,expectedChallenge:challenge,
      expectedOrigin:config.origin,expectedRPID:config.rpID,requireUserVerification:true,
      credential:{id:key.id,publicKey:Uint8Array.from(key.public_key),counter:key.counter}});
  }catch{return fail();}
  if(!verification.verified||credentialState()!=='ready'||existingUserHandle(db)!==handle)return fail();
  // A concurrent reset/removal or counter change must not create a session.
  const changed=db.prepare('UPDATE passkeys SET counter=?,last_used_at=? WHERE id=? AND origin=? AND counter=? AND public_key=?')
    .run(verification.authenticationInfo.newCounter,now(),key.id,config.origin,key.counter,key.public_key);
  if(changed.changes!==1)return fail();
  clearFailures(ip);
  newSession(event.cookies,true);
  return response({ok:true});
};
