import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {Plus,Search} from 'lucide-react';
import {authRequest} from '../auth/provider';
import {invalidate,useRevision} from '../services/live';
import {SettingsClientsTableSkeleton} from '../components/loading/Skeletons';
import {Toast} from '../components/Toast';
import {useSkeletonLoading} from '../components/loading/useSkeletonLoading';
import { clearQueryCachesForUser, useQueryUserId } from '../lib/queryProvider';
import './settings.css';

type Row={id:string;name:string;industry:string;brand_voice:string;max_length?:number;guide_status:string;drafts_count:number;reviews_count:number;rules_count:number;archived:boolean};
type Props={user:{name:string;email:string};logout:()=>void;onDeleted?:(id:string)=>void;onChanged?:()=>void;onNewClient?:()=>void;onDemo?:()=>void};
export function SettingsPage({onDeleted,onChanged}:Props){
 const userId=useQueryUserId();
 const revision=useRevision();
 const [rows,setRows]=useState<Row[]>([]),[search,setSearch]=useState(''),[archived,setArchived]=useState(false);
 const [modal,setModal]=useState<{kind:'new'|'edit'|'delete';row?:Row}|null>(null);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[typed,setTyped]=useState('');
 const [loading,setLoading]=useState(true);
 const [hasLoaded,setHasLoaded]=useState(false);
 const {showSkeleton,timedOut}=useSkeletonLoading(loading&&!hasLoaded);
 const [counts,setCounts]=useState<Record<string,number>|null>(null),[refresh,setRefresh]=useState(0);
 useEffect(()=>{if(!notice)return;const timer=window.setTimeout(()=>setNotice(''),3500);return()=>window.clearTimeout(timer)},[notice]);
 useEffect(()=>{let active=true;setLoading(true);setError('');void authRequest('/settings/clients').then(r=>{if(active){setRows(r as Row[]);setHasLoaded(true)}}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Could not load clients.')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[revision,refresh]);
 useEffect(()=>{if(modal?.kind!=='delete'||!modal.row)return;let active=true;void authRequest('/clients/'+modal.row.id+'/deletion-counts').then(r=>{if(active)setCounts(r as Record<string,number>)}).catch(e=>{if(active)setError(String(e))});return()=>{active=false}},[modal]);
 function open(kind:'new'|'edit'|'delete',row?:Row){setTyped('');setCounts(null);setError('');setModal({kind,row})}
 async function run(fn:()=>Promise<void>,close=true){setBusy(true);setError('');try{await fn();if(close)setModal(null);setRefresh(v=>v+1);invalidate();onChanged?.()}catch(e){setError(String(e))}finally{setBusy(false)}}
 async function save(e:React.FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);const body={name:String(f.get('name')),industry:String(f.get('industry')),brand_voice:String(f.get('voice')),max_length:f.get('limit')?Number(f.get('limit')):null};
 await run(async()=>{if(modal?.kind==='edit'&&modal.row)await authRequest('/clients/'+modal.row.id,'PATCH',body);else await authRequest('/clients','POST',{name:body.name,industry:body.industry,brand_voice:body.brand_voice});setNotice('Client saved')})}
 async function remove(){if(!modal?.row||typed!==modal.row.name)return;const row=modal.row;await run(async()=>{await authRequest('/clients/'+row.id,'DELETE');await clearQueryCachesForUser(userId,row.id);onDeleted?.(row.id);setNotice(row.name+' and all its data were deleted')})}
 async function archive(row:Row){await run(async()=>{await authRequest('/clients/'+row.id+'/archive','POST',{archived:!row.archived});setNotice(row.archived?'Client restored':'Client archived')})}
 async function exportClient(row:Row){await run(async()=>{const data=await authRequest('/clients/'+row.id+'/export');const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=row.name+'.json';a.click();URL.revokeObjectURL(url)},false)}
 const visible=rows.filter(r=>r.archived===archived&&[r.name,r.industry].join(' ').toLowerCase().includes(search.toLowerCase())).sort((a,b)=>a.name.localeCompare(b.name));
 return <section className="vg-settings">
  <div className="settings-heading"><div><div className="settings-eyebrow">Workspace</div><h1>Manage clients</h1><p>Manage the clients available in your workspace.</p></div><button className="settings-primary" onClick={()=>open('new')}><Plus size={16}/> New client</button></div>
  {error&&<div role="alert" className="toast settings-error-toast">{error} <button onClick={()=>setRefresh(v=>v+1)}>Retry</button></div>}{notice&&<Toast message={notice}/>}
  <section><div className="settings-section"><h2>Clients</h2><div className="settings-tools"><label className="settings-search"><Search size={16}/><input aria-label="Search clients" placeholder="Search clients" value={search} onChange={e=>setSearch(e.target.value)}/></label><label><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/> Archived clients</label></div></div>
  {showSkeleton?<SettingsClientsTableSkeleton/>:timedOut&&!hasLoaded?<div className="settings-error" role="alert">Loading clients timed out. <button onClick={()=>setRefresh(v=>v+1)}>Retry</button><button onClick={()=>void navigator.clipboard?.writeText('Loading clients timed out')}>Copy details</button></div>:loading&&!hasLoaded?<div className="settings-list settings-list-reserved" aria-busy="true"/>:<div className="settings-list" aria-busy={loading||undefined}>{visible.map(row=><article key={row.id} className="settings-row"><div className="settings-identity"><span className="settings-avatar">{row.name[0]}</span><div><strong>{row.name}</strong><small>{row.industry}</small></div></div><span className="settings-status">{row.guide_status}</span><span className="settings-count">{row.drafts_count} drafts · {row.reviews_count} reviews</span><div className="settings-actions">
  {!row.archived&&<Link to={'/clients/'+row.id}>Open</Link>}<button onClick={()=>open('edit',row)}>Edit</button><button onClick={()=>void exportClient(row)}>Export</button><button onClick={()=>void archive(row)}>{row.archived?'Restore':'Archive'}</button><button onClick={()=>open('delete',row)}>Delete</button></div></article>)}</div>}
  {!loading&&!error&&!visible.length&&<div className="settings-empty"><strong>{search?'No matching clients':archived?'No archived clients':'No clients yet'}</strong><p>{search?'Try another search.':archived?'Archived clients will appear here.':'Add a client to get started.'}</p>{!search&&!archived&&<button onClick={()=>open('new')}>Add client</button>}</div>}</section>
  {modal&&<div className="settings-overlay"><div className="settings-dialog" role="dialog" aria-modal="true" aria-label={modal.kind+' client'}><h2>{modal.kind==='new'?'New client':modal.kind==='edit'?'Edit client':'Delete client'}</h2>
  {error&&<p role="alert">{error}</p>}
  {modal.kind==='delete'?<><p>Permanently delete {modal.row?.name} and all associated data?</p><p>{counts&&Object.entries(counts).map(([k,v])=>k+': '+v+' · ')}</p><button onClick={()=>modal.row&&void exportClient(modal.row)}>Download a backup first</button><label>Type {modal.row?.name} to confirm<input value={typed} onChange={e=>setTyped(e.target.value)}/></label><button className="settings-danger" disabled={busy||!counts||typed!==modal.row?.name} onClick={()=>void remove()}>Delete permanently</button></>:
  <form onSubmit={e=>void save(e)}><label>Name<input name="name" defaultValue={modal.row?.name} required/></label><label>Industry<input name="industry" defaultValue={modal.row?.industry} required/></label><label>Brand voice<textarea name="voice" defaultValue={modal.row?.brand_voice} required/></label>{modal.kind==='edit'&&<label>Max length<input name="limit" type="number" min="1" defaultValue={modal.row?.max_length}/></label>}<button className="settings-primary" disabled={busy}>Save client</button></form>}
  <button onClick={()=>setModal(null)}>Cancel</button></div></div>}
 </section>
}
