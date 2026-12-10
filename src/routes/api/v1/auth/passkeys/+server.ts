import type { RequestHandler } from './$types';
import { z } from 'zod';
import { generateRegistrationOptions, verifyRegistrationResponse, type RegistrationResponseJSON } from '@simplewebauthn/server';
import { database, now } from '#lib/server/db.ts';
import { credentialState, getSession } from '#lib/server/auth.ts';
import { getPasskeyConfig, userHandle } from '#lib/server/passkey-state.ts';
import { authorizePassword, consumeChallenge, credentialId, credentialResponse, passwordInput, rememberChallenge } from '#lib/server/passkeys.ts';
import { parsed, response } from '#lib/server/http.ts';

const body=z.discriminatedUnion('action',[
  z.object({action:z.literal('options'),password:passwordInput}).strict(),
  z.object({action:z.literal('verify'),name:z.string().trim().min(1).max(80),credential:credentialResponse}).strict(),
  z.object({action:z.literal('remove'),id:credentialId,password:passwordInput}).strict()
]);
export const GET:RequestHandler=(event)=>{
  const config=getPasskeyConfig(event.url);
  if(!config)return response({enabled:false,keys:[]});
  const keys=database().prepare('SELECT id,name,created_at,last_used_at FROM passkeys WHERE origin=? ORDER BY created_at DESC').all(config.origin);
  return response({enabled:true,keys});
};
export const POST:RequestHandler=async(event)=>{
  const config=getPasskeyConfig(event.url),session=event.locals.sessionTokenHash;
  if(!config)return response({error:'Passkeys require configured HTTPS origin'},403);
  if(!session||credentialState()!=='ready')return response({error:'Login required'},401);
  const input=await parsed(event,body,65536),db=database();
  if(input.action==='remove'){
    authorizePassword(event,input.password);
    const result=db.prepare('DELETE FROM passkeys WHERE id=? AND origin=?').run(input.id,config.origin);
    return response({ok:result.changes===1},result.changes===1?200:404);
  }
  if(input.action==='options'){
    authorizePassword(event,input.password);
    const keys=db.prepare('SELECT id FROM passkeys WHERE origin=?').all(config.origin) as {id:string}[];
    if(keys.length>=50)return response({error:'Maximum number of passkeys reached'},409);
    const options=await generateRegistrationOptions({
      rpName:'Smart Shopping Assistant',rpID:config.rpID,userName:'household',
      userID:Uint8Array.from(Buffer.from(userHandle(db),'base64url')),userDisplayName:'Smart Shopping Haushalt',
      attestationType:'none',timeout:120000,
      authenticatorSelection:{residentKey:'required',userVerification:'required'},
      excludeCredentials:keys.map(({id})=>({id}))
    });
    if(getSession(event.cookies,true)!==session)return response({error:'Login required'},401);
    rememberChallenge(event,config,'register',options.challenge,session);
    return response(options);
  }
  const challenge=consumeChallenge(event,config,'register',session);
  if(!challenge)return response({error:'Registration challenge expired or invalid'},400);
  const credential=input.credential as unknown as RegistrationResponseJSON;
  let verification;
  try{
    verification=await verifyRegistrationResponse({response:credential,expectedChallenge:challenge,
      expectedOrigin:config.origin,expectedRPID:config.rpID,requireUserVerification:true});
  }catch{return response({error:'Passkey registration failed'},400);}
  if(!verification.verified||!verification.registrationInfo)return response({error:'Passkey registration failed'},400);
  const verified=verification.registrationInfo.credential;
  if(getSession(event.cookies,true)!==session)return response({error:'Login required'},401);
  const inserted=db.transaction(()=>{
    const count=(db.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE origin=?').get(config.origin) as {n:number}).n;
    if(count>=50)return false;
    return db.prepare('INSERT OR IGNORE INTO passkeys(id,origin,name,public_key,counter,created_at) VALUES(?,?,?,?,?,?)')
      .run(verified.id,config.origin,input.name,Buffer.from(verified.publicKey),verified.counter,now()).changes===1;
  }).immediate();
  return response({ok:inserted},inserted?201:409);
};
