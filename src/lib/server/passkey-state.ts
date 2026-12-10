import { createHash, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import type Database from 'better-sqlite3';

export const CHALLENGE_MS=5*60*1000;
const USER_ID='auth.passkey_user_id';
const digest=(token:string)=>createHash('sha256').update(token).digest('hex');
const validToken=(token:string)=>/^[A-Za-z0-9_-]{43}$/.test(token);
export type PasskeyConfig={origin:string;rpID:string};
export type ChallengeKind='register'|'login';
type Challenge={kind:ChallengeKind;origin:string;challenge:string;session_hash:string|null;expires_at:number};

export function getPasskeyConfig(url:URL,configured=process.env.PUBLIC_ORIGIN):PasskeyConfig|null {
  // A fixed deployment origin is required; never trust a request Host as RP configuration.
  if(!configured||url.protocol!=='https:'||url.origin!==configured||isIP(url.hostname)||url.hostname.startsWith('['))return null;
  return {origin:configured,rpID:url.hostname};
}
export function hasPasskeys(db:Database.Database,origin:string):boolean{
  return !!db.prepare('SELECT 1 FROM passkeys WHERE origin=? LIMIT 1').get(origin);
}
export function userHandle(db:Database.Database):string {
  db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').run(USER_ID,randomBytes(32).toString('base64url'));
  return (db.prepare('SELECT value FROM settings WHERE key=?').get(USER_ID) as {value:string}).value;
}
export function existingUserHandle(db:Database.Database):string|undefined {
  return (db.prepare('SELECT value FROM settings WHERE key=?').get(USER_ID) as {value:string}|undefined)?.value;
}
export function discardChallenge(db:Database.Database,token:string|undefined){
  if(token&&validToken(token))db.prepare('DELETE FROM passkey_challenges WHERE token_hash=?').run(digest(token));
}
export function issueChallenge(db:Database.Database,kind:ChallengeKind,origin:string,challenge:string,sessionHash:string|null,ip:string,t=Date.now()):string|null {
  const token=randomBytes(32).toString('base64url'),ipHash=digest('passkey-ip:'+ip);
  return db.transaction(()=>{
    db.prepare('DELETE FROM passkey_challenges WHERE expires_at<=?').run(t);
    const count=(db.prepare('SELECT COUNT(*) AS n FROM passkey_challenges WHERE ip_hash=?').get(ipHash) as {n:number}).n;
    if(count>=20)return null;
    db.prepare('INSERT INTO passkey_challenges(token_hash,kind,origin,challenge,session_hash,ip_hash,expires_at) VALUES(?,?,?,?,?,?,?)')
      .run(digest(token),kind,origin,challenge,sessionHash,ipHash,t+CHALLENGE_MS);
    return token;
  }).immediate();
}
export function takeChallenge(db:Database.Database,token:string|undefined,kind:ChallengeKind,origin:string,sessionHash:string|null,t=Date.now()):string|null {
  if(!token||!validToken(token))return null;
  // DELETE ... RETURNING consumes the nonce atomically, even when verification fails.
  const row=db.prepare('DELETE FROM passkey_challenges WHERE token_hash=? RETURNING kind,origin,challenge,session_hash,expires_at').get(digest(token)) as Challenge|undefined;
  if(!row||row.kind!==kind||row.origin!==origin||row.session_hash!==sessionHash||row.expires_at<=t)return null;
  return row.challenge;
}
