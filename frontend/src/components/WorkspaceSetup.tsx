import {useEffect,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {api,type SetupState} from '../services/api';
import type {IngestionStatus} from '../types/api';
import {IngestionTracker} from './IngestionTracker';
import {invalidate} from '../services/live';
import {FolderPlus,Archive,ArrowRight} from 'lucide-react';
import './workspace-setup.css';

export function WorkspaceSetup(){
  const navigate=useNavigate();
  const [state,setState]=useState<SetupState|null>(null);
  const [jobs,setJobs]=useState<Record<string,IngestionStatus>>({});
  const [error,setError]=useState('');
  useEffect(()=>{
    let live=true;
    async function poll(){
      try{
        const s=await api.setup();
        if(!live)return;
        setState(s);
        if(!s)return;
        const entries=await Promise.all(s.clients.filter(c=>c.client_id).map(async c=>{
          try{
            const [g]=await api.getGuides(c.client_id!);
            return g?[c.client_id!,await api.getIngestionStatus(c.client_id!,g.id)] as const:null;
          }catch{return null;}
        }));
        if(live)setJobs(Object.fromEntries(entries.filter(x=>x!==null)));
      }catch(e){if(live)setError(String(e));}
    }
    void poll();
    const timer=setInterval(poll,2000);
    return()=>{live=false;clearInterval(timer);};
  },[]);
  useEffect(()=>{
    if(state?.clients.length&&state.clients.every(c=>c.status==='completed'))
      navigate('/app/clients',{replace:true});
  },[state,navigate]);
  return <main className="content">
    <h1>Setting up your workspace</h1>
    <p>Preparing guides and drafts.</p>
    {error&&<p role="alert">{error}</p>}
    {state?.clients.map(c=><section key={c.name}>
      <h2>{c.name}</h2><p>{c.stage} · {c.status}</p>
      <IngestionTracker ingestion={c.client_id?jobs[c.client_id]||null:null}/>
      {c.error&&<p role="alert">{c.error}</p>}
    </section>)}
    {(state?.clients.some(c=>c.status==='failed')||!state)&&
      <button onClick={()=>void api.beginSetup().then(setState).catch(e=>setError(String(e)))}>
        {state?'Retry failed clients':'Start setup'}
      </button>}
    <button onClick={()=>navigate('/app/clients')}>Open workspace</button>
  </main>;
}

export function EmptyWorkspace(){
  const navigate=useNavigate();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function create(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(busy)return;
    const f=new FormData(e.currentTarget);
    setBusy(true);setError('');
    try{
      await api.addClient({name:String(f.get('name')).trim(),industry:String(f.get('industry')).trim(),brand_voice:String(f.get('voice')).trim()});
      invalidate();navigate('/app/clients');
    }catch(err){setError(err instanceof Error?err.message:'Could not create the client.');}
    finally{setBusy(false);}
  }
  return <section className="content empty-workspace">
    <div className="empty-workspace-heading">
      <span className="settings-eyebrow">Workspace</span>
      <h1>No active clients</h1>
      <p>Create a client to start reviewing drafts, or restore an archived client.</p>
    </div>
    <div className="empty-workspace-panel">
      <div className="empty-workspace-panel-title"><FolderPlus size={20}/><div><h2>Create a client</h2><p>Set up the client’s basic brand details.</p></div></div>
      <form onSubmit={e=>void create(e)}>
        <div className="empty-workspace-fields">
          <label>Client name<input name="name" placeholder="e.g. Acme Studio" maxLength={255} required/></label>
          <label>Industry<input name="industry" placeholder="e.g. Design" maxLength={255} required/></label>
        </div>
        <label>Brand voice<textarea name="voice" placeholder="Describe the tone and style of this brand" rows={3} required/></label>
        {error&&<p role="alert" className="empty-workspace-error">{error}</p>}
        <button type="submit" className="empty-workspace-primary" disabled={busy}>{busy?'Creating…':'Create client'} <ArrowRight size={16}/></button>
      </form>
    </div>
    <div className="empty-workspace-links">
      <button onClick={()=>navigate('/settings')}><Archive size={16}/> Manage clients</button>
      <button onClick={()=>navigate('/setup')}>Load demo workspace <ArrowRight size={16}/></button>
    </div>
  </section>;
}
