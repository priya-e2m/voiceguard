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
const event='voiceguard-auth';
export function clearDraftCache(){
 for(const key of Object.keys(localStorage))if(key.startsWith('vg-draft-'))localStorage.removeItem(key);
}
export function changed(){localStorage.setItem('vg-auth-change',String(Date.now()));window.dispatchEvent(new Event(event));}
export function onAuthChange(cb:()=>void){
 const storage=(e:StorageEvent)=>{if(e.key==='vg-auth-change'||e.key==='vg-local-session'){token='';clearDraftCache();cb();}};
 window.addEventListener(event,cb);window.addEventListener('storage',storage);
 return()=>{window.removeEventListener(event,cb);window.removeEventListener('storage',storage);};
}
let token='';
export function authHeaders():Record<string,string>{return token?{Authorization:'Bearer '+token}:{};}
let refreshing:Promise<boolean>|null=null;
export async function authorizedFetch(input:RequestInfo|URL,init:RequestInit={}){
 const send=()=>{
  const headers=new Headers(init.headers);
  if(token)headers.set('Authorization','Bearer '+token);
  return fetch(input,{...init,credentials:'include',headers});
 };
 let response=await send();
 if(response.status===401){
  if(!refreshing)refreshing=fetch(base+'/auth/refresh',{method:'POST',credentials:'include'}).then(async r=>{if(!r.ok)return false;token=(await r.json()).access_token;return true;}).catch(()=>false).finally(()=>{refreshing=null;});
  if(await refreshing)response=await send();
  else {token='';changed();}
 }
 return response;
}
const base=import.meta.env.VITE_API_URL||'http://localhost:8000';
export async function authRequest(path:string,method='GET',body?:unknown){
 const init={method,credentials:'include' as const,
 headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},
 body:body?JSON.stringify(body):undefined};
 const protectedAuth=path==='/auth/me'||path==='/auth/password';
 const res=await (path.startsWith('/auth/')&&!protectedAuth?fetch(base+path,init):authorizedFetch(base+path,init));
 if(!res.ok){const msg=await res.json().catch(()=>({}));throw Error(typeof msg.detail==='string'?msg.detail:'Request failed');}
 return res.status===204?null:res.json();
}
export class HttpAuthProvider implements AuthProvider{
 onAuthChange=onAuthChange;
 async register(name:string,email:string,password:string){const r=await authRequest('/auth/register','POST',{name,email,password});token=r.access_token;changed();return r.user as User;}
 async login(email:string,password:string,remember=false){const r=await authRequest('/auth/login','POST',{email,password,remember});token=r.access_token;changed();return r.user as User;}
 async logout(){try{await authRequest('/auth/logout','POST');}finally{token='';clearDraftCache();changed();}}
 async currentUser(){try{
  if(token){const res=await authorizedFetch(base+'/auth/me');if(res.ok)return await res.json() as User;token='';}
  const r=await authRequest('/auth/refresh','POST');token=r.access_token;return r.user as User;
 }catch{token='';return null;}}
 async changePassword(current:string,next:string){const r=await authRequest('/auth/password','PATCH',{current_password:current,new_password:next});token=r.access_token;}
 async deleteAccount(){await authRequest('/auth/me','DELETE');token='';clearDraftCache();changed();}
}
type LocalUser=User&{salt:number[];hash:number[]};
function database():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{
 const r=indexedDB.open('voiceguard-accounts',1);
 r.onupgradeneeded=()=>{const s=r.result.createObjectStore('users',{keyPath:'id'});s.createIndex('email','email',{unique:true});};
 r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});}
async function store<T>(operation:(s:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
 const db=await database();
 return new Promise((resolve,reject)=>{const tx=db.transaction('users','readwrite');const req=operation(tx.objectStore('users'));
 tx.oncomplete=()=>{db.close();resolve(req.result);};tx.onerror=()=>{db.close();reject(tx.error);};});
}
async function hash(password:string,salt:Uint8Array){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 return Array.from(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt:new Uint8Array(salt).buffer,iterations:310000,hash:'SHA-256'},key,256)));
}
const publicUser=(u:LocalUser):User=>({id:u.id,name:u.name,email:u.email});
export class LocalAuthProvider implements AuthProvider{
 onAuthChange=onAuthChange;
 private session(u:User,remember=false){
  localStorage.removeItem('vg-local-session');sessionStorage.removeItem('vg-local-session');
  (remember?localStorage:sessionStorage).setItem('vg-local-session',JSON.stringify({id:u.id,last:Date.now(),remember}));changed();
 }
 async register(name:string,email:string,password:string){
  if(password.length<10)throw Error('Password must contain at least 10 characters.');
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const u:LocalUser={id:crypto.randomUUID(),name,email:email.trim().toLowerCase(),salt:Array.from(salt),hash:await hash(password,salt)};
  await store(s=>s.add(u));this.session(u);return publicUser(u);
 }
 async login(email:string,password:string,remember=false){
  const key='vg-login-delay';const failure=JSON.parse(localStorage.getItem(key)||'{"count":0,"until":0}');
  if(Date.now()<failure.until)throw Error('Please wait before trying again.');
  const u=await store<LocalUser|undefined>(s=>s.index('email').get(email.trim().toLowerCase()));
  if(!u||String(await hash(password,new Uint8Array(u.salt)))!==String(u.hash)){
   const count=failure.count+1;localStorage.setItem(key,JSON.stringify({count,until:Date.now()+(count>=5?Math.min(300000,1000*2**(count-4)):0)}));throw Error('Invalid email or password.');
  }
  localStorage.removeItem(key);this.session(u,remember);return publicUser(u);
 }
 async currentUser(){try{
  const raw=sessionStorage.getItem('vg-local-session')||localStorage.getItem('vg-local-session');if(!raw)return null;
  const s=JSON.parse(raw);if(!s.remember&&Date.now()-s.last>localTimeout()){await this.logout();return null;}
  const u=await store<LocalUser|undefined>(o=>o.get(s.id));return u?publicUser(u):null;
 }catch{return null;}}
 touch(){const raw=sessionStorage.getItem('vg-local-session');if(raw){const s=JSON.parse(raw);s.last=Date.now();sessionStorage.setItem('vg-local-session',JSON.stringify(s));}}
 async logout(){sessionStorage.removeItem('vg-local-session');localStorage.removeItem('vg-local-session');changed();}
 async changePassword(current:string,next:string){
  const me=await this.currentUser();if(!me||next.length<10)throw Error('Invalid password.');
  const u=await store<LocalUser>(s=>s.get(me.id));
  if(String(await hash(current,new Uint8Array(u.salt)))!==String(u.hash))throw Error('Invalid current password.');
  const salt=crypto.getRandomValues(new Uint8Array(16));u.salt=Array.from(salt);u.hash=await hash(next,salt);await store(s=>s.put(u));
 }
 async deleteAccount(){const u=await this.currentUser();if(u)await store(s=>s.delete(u.id));await this.logout();}
}
function localTimeout(){const minutes=Number(import.meta.env.VITE_AUTH_IDLE_MINUTES);return (minutes>0?minutes:30)*60000;}
if(import.meta.env.VITE_AUTH_MODE==='local'){
 const touch=()=>{const raw=sessionStorage.getItem('vg-local-session');if(raw){const s=JSON.parse(raw);s.last=Date.now();sessionStorage.setItem('vg-local-session',JSON.stringify(s));}};
 window.addEventListener('pointerdown',touch);window.addEventListener('keydown',touch);
}
export const auth:AuthProvider=import.meta.env.VITE_AUTH_MODE==='local'?new LocalAuthProvider():new HttpAuthProvider();
