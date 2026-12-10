<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { browserSupportsWebAuthn, startRegistration, type PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
  export let lang:'de'|'en'='de';
  type Key={id:string;name:string;created_at:number;last_used_at:number|null};
  let keys:Key[]=[],enabled=false,supported=false,loading=true,busy=false,name='',password='',message='',failed=false;
  const tr=(de:string,en:string)=>lang==='de'?de:en;
  async function load(){
    loading=true;
    try{
      const res=await fetch('/api/v1/auth/passkeys');
      if(res.status===401){await goto('/login');return;}
      if(!res.ok)throw Error('load');
      const data=await res.json();enabled=data.enabled;keys=data.keys;
    }catch{failed=true;message=tr('Passkeys konnten nicht geladen werden.','Could not load passkeys.');}
    finally{loading=false;}
  }
  onMount(()=>{supported=window.isSecureContext&&browserSupportsWebAuthn();void load();});
  async function post(data:unknown){
    const res=await fetch('/api/v1/auth/passkeys',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    if(res.status===401){await goto('/login');throw Error('session');}
    if(!res.ok)throw Error(res.status===429?tr('Zu viele Versuche. Bitte später erneut probieren.','Too many attempts. Try again later.'):res.status===403?tr('Passwort falsch oder Zugriff verweigert.','Incorrect password or access denied.'):tr('Passkey-Vorgang fehlgeschlagen.','Passkey operation failed.'));
    return res;
  }
  async function add(){
    if(busy||!enabled||!supported||!password||!name.trim())return;
    busy=true;failed=false;message='';
    try{
      const first=await post({action:'options',password});
      const optionsJSON:PublicKeyCredentialCreationOptionsJSON=await first.json();
      const credential=await startRegistration({optionsJSON});
      await post({action:'verify',name:name.trim(),credential});
      name='';await load();if(!failed)message=tr('Passkey hinzugefügt.','Passkey added.');
    }catch(cause){failed=true;message=cause instanceof Error&&cause.name==='NotAllowedError'?tr('Passkey-Einrichtung abgebrochen.','Passkey setup cancelled.'):cause instanceof Error&&cause.name==='Error'?cause.message:tr('Passkey konnte nicht hinzugefügt werden.','Could not add passkey.');}
    finally{password='';busy=false;}
  }
  async function remove(key:Key){
    if(busy||!enabled||!password)return;
    if(!window.confirm(tr('Passkey wirklich entfernen?','Remove this passkey?')))return;
    busy=true;failed=false;message='';
    try{await post({action:'remove',id:key.id,password});await load();if(!failed)message=tr('Passkey entfernt.','Passkey removed.');}
    catch(cause){failed=true;message=cause instanceof Error?cause.message:tr('Passkey konnte nicht entfernt werden.','Could not remove passkey.');}
    finally{password='';busy=false;}
  }
</script>
<section class="passkeys" aria-label="Passkeys">
  <h3>🔑 Passkeys</h3>
  <p>{tr('Anmelden mit Face ID, Fingerabdruck oder Geräte-PIN. Das Haushaltspasswort bleibt als Notfalllösung erhalten.','Sign in using Face ID, fingerprint or device PIN. Your household password remains available as a fallback.')}</p>
  {#if loading}<p>{tr('Wird geladen …','Loading …')}</p>
  {:else if !enabled}
    <p>{tr('Passkeys benötigen HTTPS mit vertrauenswürdigem Zertifikat und konfigurierter PUBLIC_ORIGIN.','Passkeys require trusted HTTPS and a configured PUBLIC_ORIGIN.')}</p>
  {:else}
    <form onsubmit={(e)=>{e.preventDefault();void add();}}>
      <label for="passkey-password">{tr('Haushaltspasswort zur Bestätigung','Confirm household password')}</label>
      <input id="passkey-password" type="password" maxlength="1024" autocomplete="current-password" bind:value={password} disabled={busy} required/>
      {#if supported}
        <label for="passkey-name">{tr('Name des Passkeys','Passkey name')}</label>
        <input id="passkey-name" placeholder={tr('z. B. Mein Handy','e.g. My phone')} maxlength="80" bind:value={name} disabled={busy} required/>
        <button type="submit" disabled={busy||!password||!name.trim()}>{tr('Passkey hinzufügen','Add passkey')}</button>
      {:else}<p>{tr('Dieser Browser unterstützt keine Passkey-Erstellung.','This browser does not support creating passkeys.')}</p>{/if}
    </form>
    {#if keys.length===0}<p>{tr('Noch keine Passkeys registriert.','No passkeys registered yet.')}</p>{/if}
    {#each keys as key(key.id)}
      <div class="key">
        <div><strong>{key.name}</strong><small>{tr('Erstellt','Created')}: {new Date(key.created_at).toLocaleDateString(lang==='de'?'de-DE':'en-GB')}</small>
          {#if key.last_used_at}<small>{tr('Zuletzt verwendet','Last used')}: {new Date(key.last_used_at).toLocaleDateString(lang==='de'?'de-DE':'en-GB')}</small>{/if}
        </div>
        <button type="button" disabled={busy||!password} onclick={()=>remove(key)}>{tr('Entfernen','Remove')}</button>
      </div>
    {/each}
  {/if}
  {#if message}<p class:failed role="status">{message}</p>{/if}
</section>
<style>
  .passkeys{display:grid;gap:12px;margin:20px 0;padding:16px;border:1px solid currentColor;border-radius:12px}
  h3,p{margin:0}p,small{font-size:.875rem;opacity:.85}
  form{display:grid;gap:8px}label{font-size:.875rem}
  input{box-sizing:border-box;width:100%;min-width:0;padding:10px;border:1px solid currentColor;border-radius:8px;background:transparent;color:inherit}
  button{padding:10px 14px;border:1px solid currentColor;border-radius:8px;color:inherit;background:transparent;cursor:pointer}
  button:disabled{opacity:.45;cursor:not-allowed}
  .key{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
  .key div{min-width:0;overflow-wrap:anywhere;display:grid;gap:4px}.failed{color:#f87171}
</style>
