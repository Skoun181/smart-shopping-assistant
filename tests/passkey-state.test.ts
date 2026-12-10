import { describe,expect,it } from 'vitest';
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { CHALLENGE_MS, discardChallenge, existingUserHandle, getPasskeyConfig, issueChallenge, takeChallenge, userHandle } from '../src/lib/server/passkey-state';
import { createPassword, SETUP_KEY } from '../src/lib/server/credentials';
import { exportBackup, previewBackup } from '../src/lib/server/backup';
import { readZip } from '../src/lib/server/backup-zip';

const origin='https://list-dev.home.arpa';
function fixture(){
  const db=new Database(':memory:');
  db.exec('CREATE TABLE schema_migrations(name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const names=['0001_initial.sql','0002_custom_categories.sql','0003_pantry_imports.sql','0004_shopping_pantry_transfers.sql','0005_shopping_operations.sql','0006_passkeys_and_daily_sessions.sql'];
  for(const name of names){
    db.exec(readFileSync('scripts/migrations/'+name,'utf8'));
    db.prepare('INSERT INTO schema_migrations VALUES(?,?)').run(name,1);
  }
  return db;
}
describe('daily sessions and passkeys',()=>{
  it('clamps previous sessions to one day without extending shorter sessions',()=>{
    const db=new Database(':memory:');
    try{
      db.exec('CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL)');
      const t=Date.now();
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run('old',t,t+14*86400000);
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run('short',t,t+10000);
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run('expired',t-2*86400000,t+14*86400000);
      db.exec(readFileSync('scripts/migrations/0006_passkeys_and_daily_sessions.sql','utf8'));
      expect(db.prepare('SELECT expires_at FROM sessions WHERE token_hash=?').get('old')).toEqual({expires_at:t+86400000});
      expect(db.prepare('SELECT expires_at FROM sessions WHERE token_hash=?').get('short')).toEqual({expires_at:t+10000});
      expect(db.prepare('SELECT 1 FROM sessions WHERE token_hash=?').get('expired')).toBeUndefined();
    }finally{db.close();}
  });
  it('only enables explicitly configured HTTPS DNS origins',()=>{
    expect(getPasskeyConfig(new URL(origin+'/login'),origin)).toEqual({origin,rpID:'list-dev.home.arpa'});
    expect(getPasskeyConfig(new URL('http://list-dev.home.arpa'),origin)).toBeNull();
    expect(getPasskeyConfig(new URL('https://other.home.arpa'),origin)).toBeNull();
    expect(getPasskeyConfig(new URL(origin), '')).toBeNull();
    expect(getPasskeyConfig(new URL('https://192.168.0.150'),'https://192.168.0.150')).toBeNull();
  });
  it('binds challenges to mode, origin and session, consumes once and expires',()=>{
    const db=fixture();
    try{
      const issue=()=>issueChallenge(db,'register',origin,'challenge','session-a','127.0.0.1',1000)!;
      let token=issue();expect(takeChallenge(db,token,'register',origin,'session-a',1001)).toBe('challenge');
      expect(takeChallenge(db,token,'register',origin,'session-a',1002)).toBeNull();
      token=issue();expect(takeChallenge(db,token,'register',origin,'session-b',1001)).toBeNull();
      token=issue();expect(takeChallenge(db,token,'login',origin,null,1001)).toBeNull();
      token=issue();expect(takeChallenge(db,token,'register','https://other.home.arpa','session-a',1001)).toBeNull();
      token=issue();expect(takeChallenge(db,token,'register',origin,'session-a',1000+CHALLENGE_MS)).toBeNull();
      token=issue();discardChallenge(db,token);expect(takeChallenge(db,token,'register',origin,'session-a',1001)).toBeNull();
      const login=issueChallenge(db,'login',origin,'login-challenge',null,'127.0.0.1',1000)!;
      expect(takeChallenge(db,login,'login',origin,null,1001)).toBe('login-challenge');
      for(let i=0;i<20;i++)expect(issueChallenge(db,'login',origin,'pending',null,'127.0.0.1',2000)).toBeTruthy();
      expect(issueChallenge(db,'login',origin,'extra',null,'127.0.0.1',2000)).toBeNull();
      expect(issueChallenge(db,'login',origin,'new',null,'127.0.0.1',2000+CHALLENGE_MS)).toBeTruthy();
    }finally{db.close();}
  });
  it('does not export passkeys, preserves backup schema, and revokes them on a new password',()=>{
    const db=fixture();
    try{
      const handle=userHandle(db);expect(userHandle(db)).toBe(handle);
      db.prepare('INSERT INTO passkeys(id,origin,name,public_key,counter,created_at) VALUES(?,?,?,?,?,?)').run('credential',origin,'NEVER_EXPORT_PASSKEY',Buffer.from('key'),0,1);
      expect(issueChallenge(db,'login',origin,'NEVER_EXPORT_CHALLENGE',null,'127.0.0.1')).toBeTruthy();
      const backup=exportBackup(db);
      expect(previewBackup(db,backup.bytes).schemaVersion).toBe('0004_shopping_pantry_transfers.sql');
      expect(readZip(backup.bytes)['data.json'].toString()).not.toMatch(/NEVER_EXPORT|passkeys|passkey_challenges/);
      db.prepare('INSERT INTO settings VALUES(?,?)').run(SETUP_KEY,'1');
      expect(createPassword(db,'a-long-test-password')).toBe(true);
      expect(db.prepare('SELECT * FROM passkeys').all()).toHaveLength(0);
      expect(db.prepare('SELECT * FROM passkey_challenges').all()).toHaveLength(0);
      expect(existingUserHandle(db)).toBeUndefined();
    }finally{db.close();}
  });
});
