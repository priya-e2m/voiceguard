import {createClient, type Session} from '@supabase/supabase-js';
import {clearQueryCachesForUser} from '../lib/queryProvider';
import {trackLoading} from '../lib/loadingBar';
import {normalizeApiBase} from '../lib/apiBase';

export type User={id:string;name:string;email:string};
export interface AuthProvider{
 register(name:string,email:string,password:string):Promise<User>;
 login(email:string,password:string,remember?:boolean):Promise<User>;
 logout():Promise<void>;
 currentUser():Promise<User|null>;
 changePassword(current:string,next:string):Promise<void>;
 deleteAccount():Promise<void>;
 onAuthChange(cb:()=>void):()=>void;
}

const url=import.meta.env.VITE_SUPABASE_URL;
const anon=import.meta.env.VITE_SUPABASE_ANON_KEY;
if(!url||!anon)throw Error('Supabase frontend configuration is missing.');
if(anon.startsWith('sb_secret_'))throw Error('A public Supabase key is required.');
if(anon.split('.').length===3){
 try{
  const role=JSON.parse(atob(anon.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role;
  if(role!=='anon')throw Error();
 }catch{throw Error('A public Supabase anon key is required.');}
}
export const supabase=createClient(url,anon,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const toUser=(s:Session):User=>({id:s.user.id,email:s.user.email||'',name:s.user.user_metadata?.name||s.user.email?.split('@')[0]||'User'});
export function clearDraftCache(){
 for(const key of Object.keys(localStorage))if(key.startsWith('vg-draft-'))localStorage.removeItem(key);
 for(const key of Object.keys(sessionStorage))if(key.startsWith('vg-draft-'))sessionStorage.removeItem(key);
}
export function changed(){window.dispatchEvent(new Event('voiceguard-auth'));}
let trackedUserId:string|null=null;
export function onAuthChange(cb:()=>void){
 const {data}=supabase.auth.onAuthStateChange((event,session)=>{
  const nextId=session?.user.id||null;
  if(trackedUserId&&trackedUserId!==nextId)void clearQueryCachesForUser(trackedUserId);
  trackedUserId=nextId;
  if(event==='SIGNED_OUT')clearDraftCache();
  // Avoid calling Supabase methods from inside its auth callback.
  setTimeout(cb,0);
 });
 window.addEventListener('voiceguard-auth',cb);
 return()=>{data.subscription.unsubscribe();window.removeEventListener('voiceguard-auth',cb);};
}
function fail(error:{message:string;status?:number}|null){
 if(error)throw Error(error.status===429?'Too many attempts. Please try again later.':error.message);
}
let refreshing:Promise<Session|null>|null=null;
export function authorizedFetch(input:RequestInfo|URL,init:RequestInit={}){
 return trackLoading(async()=>{
 const send=(session:Session|null)=>{
  const headers=new Headers(init.headers);
  if(session)headers.set('Authorization','Bearer '+session.access_token);
  return fetch(input,{...init,headers});
 };
 const {data}=await supabase.auth.getSession();
 let response=await send(data.session);
 if(response.status===401&&data.session){
  if(!refreshing)refreshing=supabase.auth.refreshSession().then(r=>r.data.session).catch(()=>null).finally(()=>{refreshing=null;});
  const session=await refreshing;
  if(session)response=await send(session);
  if(!session||response.status===401){
   await supabase.auth.signOut();clearDraftCache();
   if(!location.pathname.startsWith('/login'))location.assign('/login');
  }
 }
 return response;
 });
}
const base=normalizeApiBase(import.meta.env.VITE_API_URL);
export async function authRequest(path:string,method='GET',body?:unknown){
 return trackLoading(async()=>{
 const res=await authorizedFetch(base+path,{method,headers:body?{'Content-Type':'application/json'}:undefined,
  body:body?JSON.stringify(body):undefined});
 if(!res.ok){const msg=await res.json().catch(()=>({}));throw Error(typeof msg.detail==='string'?msg.detail:msg.message||'Request failed');}
 return res.status===204?null:res.json();
 });
}
export const auth:AuthProvider={
 onAuthChange,
 async register(name,email,password){return trackLoading(async()=>{
  const {data,error}=await supabase.auth.signUp({email,password,options:{data:{name},emailRedirectTo:location.origin+'/login'}});
  fail(error);if(!data.session)throw Error('Check your email to confirm your account before logging in.');
  trackedUserId=data.session.user.id;
  changed();return toUser(data.session);
 });},
 async login(email,password){return trackLoading(async()=>{
  const {data,error}=await supabase.auth.signInWithPassword({email,password});
  fail(error);if(!data.session)throw Error('Unable to log in.');
  trackedUserId=data.session.user.id;
  changed();return toUser(data.session);
 });},
 async logout(){return trackLoading(async()=>{const {data}=await supabase.auth.getSession();if(data.session)await clearQueryCachesForUser(data.session.user.id);const {error}=await supabase.auth.signOut();clearDraftCache();changed();fail(error);});},
 async currentUser(){return trackLoading(async()=>{const {data}=await supabase.auth.getSession();trackedUserId=data.session?.user.id||null;return data.session?toUser(data.session):null;});},
 async changePassword(current,next){return trackLoading(async()=>{
  const {data}=await supabase.auth.getUser();
  if(!data.user?.email)throw Error('Sign in again.');
  const check=await supabase.auth.signInWithPassword({email:data.user.email,password:current});fail(check.error);
  const {error}=await supabase.auth.updateUser({password:next});fail(error);
 });},
 async deleteAccount(){return trackLoading(async()=>{if(trackedUserId)await clearQueryCachesForUser(trackedUserId);await authRequest('/account','DELETE');await supabase.auth.signOut();trackedUserId=null;clearDraftCache();changed();});}
};
