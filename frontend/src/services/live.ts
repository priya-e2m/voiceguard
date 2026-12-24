import {useEffect,useState,useSyncExternalStore} from 'react';
import {api} from './api';
let revision=0;
const listeners=new Set<()=>void>();
let channel:BroadcastChannel|undefined;
let owner:string|undefined;
function notify(){revision++;listeners.forEach(fn=>fn());}
export function invalidate(){notify();if(owner)channel?.postMessage('changed');}
function subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};}
export function useRevision(){return useSyncExternalStore(subscribe,()=>revision,()=>0);}
export function startLive(userId:string){
 channel?.close();
 owner=userId;
 if(typeof BroadcastChannel!=='undefined'){channel=new BroadcastChannel('voiceguard-data-'+userId);channel.onmessage=notify;}
 let previous:string|undefined,active=true,inFlight=false;
 async function cleanDrafts(){
  const keys=Object.keys(localStorage).filter(k=>k.startsWith('vg-draft-'));
  if(!keys.length)return;
  const ids=new Set((await api.clients()).map(c=>c.id));
  if(active)for(const key of keys)if(!ids.has(key.slice(9,45)))localStorage.removeItem(key);
 }
 async function poll(){if(!active||inFlight)return;inFlight=true;try{const value=await api.revision();if(active&&previous!==undefined&&previous!==value){notify();void cleanDrafts().catch(()=>{});}previous=value;}catch{/* retry on next poll */}finally{inFlight=false;}}
 void poll();const timer=setInterval(poll,30000);
 return()=>{active=false;clearInterval(timer);if(owner===userId){channel?.close();channel=undefined;owner=undefined;notify();}};
}
export function useLiveData<T>(load:()=>Promise<T>,deps:unknown[]=[]){
 const rev=useRevision();const [data,setData]=useState<T|null>(null);const [error,setError]=useState<string|null>(null);
 useEffect(()=>{let live=true;load().then(v=>{if(live){setData(v);setError(null);}}).catch(e=>{if(live)setError(String(e));});return()=>{live=false;};},[rev,...deps]);
 return {data,error};
}
