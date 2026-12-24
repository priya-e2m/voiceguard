import { useState } from 'react';
import { ChevronDown, ChevronRight, Folder, FolderOpen } from 'lucide-react';
import {api,type Client} from '../services/api';
import {invalidate,useLiveData} from '../services/live';
import { Skeleton, SkeletonRegion } from './ui/Skeleton';
import { useSkeletonLoading } from './loading/useSkeletonLoading';

interface ClientSidebarTreeProps {
  clients: Client[];
  activeClientId?: string;
  onSelectClient: (clientId: string) => void;
  onSelectDraft: (clientId:string,draftId:string)=>void;
}

function TreeDrafts({clientId,onSelect}:{clientId:string;onSelect:(id:string)=>void}){
  const {data,error}=useLiveData(()=>api.drafts(clientId,false),[clientId]);
  const {showSkeleton,timedOut}=useSkeletonLoading(!data&&!error);
  if(error||timedOut){const detail=error||'Draft list loading timed out';return <small role="alert">Workspace unavailable. <button className="textbtn" onClick={invalidate}>Retry</button><button className="textbtn" onClick={()=>void navigator.clipboard?.writeText(detail)}>Copy details</button></small>;}
  if(!data)return showSkeleton?<SkeletonRegion className="vg-tree-skeleton">{Array.from({length:2},(_,i)=><Skeleton key={i} width={i?'68%':'82%'} height="0.7rem"/>)}</SkeletonRegion>:null;
  if(!data.length)return <small>No drafts yet</small>;
  return <div className="tree-children">{data.map(d=><button key={d.id} className="tree-item" onClick={()=>onSelect(d.id)}>{d.title}</button>)}</div>;
}

export function ClientSidebarTree({
  clients,
  activeClientId,
  onSelectClient,
  onSelectDraft,
}: ClientSidebarTreeProps) {
  const [expanded, setExpanded] = useState(true);
  const [open,setOpen]=useState<string|null>(null);

  return (
    <div className="sidebar-tree">
      <button
        className="tree-toggle"
        onClick={() => setExpanded((e) => !e)}
        aria-expanded={expanded}
      >
        {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span>CLIENT FOLDERS</span>
      </button>

      {expanded && (
        <div className="tree-list">
          {clients.map((c) => {
            const isActive = c.id === activeClientId;
            return (
              <div key={c.id}><button
                className={isActive ? 'tree-item active' : 'tree-item'}
                aria-expanded={open===c.id}
                onClick={() => {setOpen(open===c.id?null:c.id);onSelectClient(c.id);}}
              >
                {isActive ? <FolderOpen size={14} /> : <Folder size={14} />}
                <span className="tree-name">{c.name}</span>
                {c.score !== undefined && (
                  <span className="tree-score">{c.score}</span>
                )}
              </button>{open===c.id&&<TreeDrafts clientId={c.id} onSelect={id=>onSelectDraft(c.id,id)}/>}</div>
            );
          })}
        </div>
      )}
    </div>
  );
}
