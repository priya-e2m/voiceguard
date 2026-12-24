import type { DataApi } from './api';
import { diffText } from '../lib/diff';
import {authorizedFetch} from '../auth/provider';
import {limited} from './rateLimit';

const base = import.meta.env.VITE_API_URL || 'http://localhost:8000';
export class HttpError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
async function request<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const response = await authorizedFetch(base + path, {
    method, headers: body && !form ? {'Content-Type':'application/json'} : undefined,
    body: body === undefined ? undefined : form ? body : JSON.stringify(body)
  });
  if (!response.ok) {
    if(response.status===429)limited(Number(response.headers.get('Retry-After')));
    const detail = await response.text();
    throw new HttpError(detail || response.statusText, response.status);
  }
  return response.status===204?undefined as T:response.json();
}
const cp = (id:string) => '/clients/' + encodeURIComponent(id);
const dp = (c:string,d:string) => cp(c) + '/drafts/' + encodeURIComponent(d);
const score = (r:any) => Math.max(0,100-(r.suggestions||[]).reduce((n:number,s:any)=>n+(s.source==='code'?10:5),0));
function reviewMap(r:any) { return {...r, final_draft:r.final_draft ?? r.original_draft, score:score(r),warnings:r.warnings || []}; }
function draftMap(d:any) {
  const content=d.current_text ?? '';
  return {...d,content,score:d.latest_score ?? null,current_version:d.versions?.length ? Math.max(...d.versions.map((v:any)=>v.version_number)) : (d.version_count||1),
    last_reviewed_at:d.last_reviewed_at||null, archived_at:d.status==='archived'?d.updated_at:null,review_count:d.review_count||0,
    word_count:content.trim()?content.trim().split(/\s+/).length:0,char_count:content.length};
}
function versionMap(v:any) {return {...v,content:v.text,note:v.summary || v.change_type,author:'Writer',score:null};}
function ingestionMap(j:any) {return {...j,status:j.status==='completed'?'ready':j.status,progress:j.overall_progress,
  filename:j.filename,version:j.version,steps:j.steps.map((s:any)=>({...s,key:s.step_key,state:s.status}))};}
async function clientMap(c:any) {
  if (typeof c.guide_status === 'string' && typeof c.rules_count === 'number') {
    return {...c, guide_status:c.guide_status, rules_count:c.rules_count??0, chunks_count:c.chunks_count??0,
      score:c.score??undefined, last_review:c.last_review??undefined, max_length:c.max_length??undefined};
  }
  const [guides,rules,stats] = await Promise.all([request<any[]>(cp(c.id)+'/guides'),request<any[]>(cp(c.id)+'/rules'),request<any>(cp(c.id)+'/workspace')]);
  const active=guides.find(g=>g.is_active);
  const limit=rules.find(r=>r.rule_type==='max_length');
  return {...c,guide_status:active?'Indexed':'Pending',rules_count:rules.length,chunks_count:active?.chunks_count||0,
    score:stats.avg_score??undefined,last_review:stats.last_activity??undefined,
    max_length:limit&&Number.isFinite(Number(limit.pattern))?Number(limit.pattern):undefined};
}
export const httpApi: DataApi = {
  async setup(){return request("/setup");},
  async beginSetup(reset=false){return request(reset?"/setup/reset":"/setup","POST");},
  async guideText(c,g){return request(cp(c)+'/guides/'+g+'/text');},
  async globalStats(){return request("/stats");},
  async revision(){return request<string>("/data-revision");},
  async reviewDraft(c,d){return reviewMap(await request(dp(c,d)+"/review","POST"));},
  async reviews(c){return (await request<any[]>("/reviews"+(c?"?client_id="+encodeURIComponent(c):""))).map(reviewMap);},
  async clients(){ const rows=await request<any[]>('/clients'); return Promise.all(rows.map(clientMap)); },
  async getClient(c){return clientMap(await request(cp(c)));},
  async addClient(data){return clientMap(await request('/clients','POST',data));},
  async rules(c){return request(cp(c)+'/rules');},
  async uploadGuide(c,file){const form=new FormData();form.append('file',file);return request(cp(c)+'/guides','POST',form);},
  async review(c,draft){return reviewMap(await request('/reviews','POST',{client_id:c,draft}));},
  async rewrite(id,draft){const r:any=await request('/reviews/'+id+'/rewrite','POST',{final_draft:draft});
    return {...r,changes:r.changes.map((x:any)=>({original_text:x.original,rewritten_text:x.revised,rule_quote:x.rule_quote,reason:''})),
      verification:{...r.verification,hard_violations:Array(r.verification.hard_violations).fill('Hard-rule violation'),
        ai_issues:Array(r.verification.ai_issues).fill({severity:'medium',message:'AI issue detected'})},
      diff:diffText(draft,r.rewritten_text)};},
  async finalize(id,final_draft){return reviewMap(await request('/reviews/'+id+'/finalize','PATCH',{final_draft}));},
  async updateSuggestion(id,status){return request('/suggestions/'+id,'PATCH',{status});},
  async workspaceStats(c){const s:any=await request(cp(c)+'/workspace');return {client_id:c,total_drafts:s.active_drafts,active_drafts:s.active_drafts,
    in_review_drafts:s.in_review_drafts,finalized_drafts:s.finalized_drafts,archived_drafts:s.archived_drafts,average_score:s.avg_score,total_reviews:s.reviews_count,
    top_issue_types:s.top_issue_types,score_trend:s.score_trend};},
  async activity(c){const rows=await request<any[]>(cp(c)+'/activity');return rows.map(a=>({...a,type:a.event_type,actor:a.metadata?.writer_name||'Writer',summary:a.metadata?.summary||a.event_type}));},
  async drafts(c,include=true){let rows:any[]=[];for(let page=1;;page++){const batch=await request<any[]>(cp(c)+'/drafts?page='+page);rows.push(...batch);if(batch.length<20)break;}return rows.filter(d=>include||d.status!=='archived').map(draftMap);},
  async draft(c,d){return draftMap(await request(dp(c,d)));},
  async createDraft(c,data){return draftMap(await request(cp(c)+'/drafts','POST',{title:data.title,current_text:data.content||''}));},
  async updateDraft(c,d,data){return draftMap(await request(dp(c,d),'PATCH',{title:data.title,current_text:data.content,status:data.status,summary:data.note,change_type:data.change_type}));},
  async archiveDraft(c,d){return draftMap(await request(dp(c,d)+'/archive','POST'));},
  async unarchiveDraft(c,d){return draftMap(await request(dp(c,d),'PATCH',{status:'draft'}));},
  async draftVersions(c,d){return (await request<any[]>(dp(c,d)+'/versions')).map(versionMap);},
  async versionDiff(c,d,a,b){const [x,y]=await Promise.all([request<any>(dp(c,d)+'/versions/'+a),request<any>(dp(c,d)+'/versions/'+b)]);return diffText(x.text,y.text);},
  async restoreVersion(c,d,v){return draftMap(await request(dp(c,d)+'/versions/'+v+'/restore','POST'));},
  async getGuides(c){return (await request<any[]>(cp(c)+'/guides')).map(g=>({...g,active:g.is_active}));},
  async getIngestionStatus(c,g){const [job,guides]=await Promise.all([request<any>(cp(c)+'/guides/'+g+'/ingestion'),request<any[]>(cp(c)+'/guides')]);const guide=guides.find(x=>x.id===g);return ingestionMap({...job,filename:guide?.filename,version:guide?.version});},
  async retryIngestion(c,g,from_step){await request(cp(c)+'/guides/'+g+'/ingestion/retry','POST',{from_step});return this.getIngestionStatus(c,g);},
  async getGuideChunks(c,g){return (await request<any[]>(cp(c)+'/guides/'+g+'/chunks')).map(x=>({...x,section_title:x.section}));},
  async testRetrieval(c,query){return (await request<any[]>(cp(c)+'/retrieval-test','POST',{query})).map(x=>({...x,section_title:x.section}));}
};







