export type {Draft,DraftVersion,DraftStatus,ActivityEvent,WorkspaceStats,IngestionStep,IngestionStepKey,IngestionStepState,IngestionStatus,IngestionJob,GuideChunk,GuideVersion,RetrievalMatch} from '../types/api';
import type {Draft,DraftVersion,DraftStatus,ActivityEvent,WorkspaceStats,IngestionStatus,GuideChunk,GuideVersion,RetrievalMatch} from '../types/api';
import type {DiffPart} from '../lib/diff';
import {httpApi} from './httpApi';
export type Client={created_at:string;id:string;name:string;industry:string;brand_voice:string;guide_status:'Indexed'|'Pending'|'Failed';rules_count:number;chunks_count:number;max_length?:number;last_review?:string;score?:number};
export type Suggestion={id:string;source:'code'|'ai';issue_type:string;severity?:'high'|'medium'|'low';start_offset:number;end_offset:number;original_text:string;rule_quote:string;explanation:string;suggested_fix:string;alternatives?:string[];status:'pending'|'accepted'|'dismissed'|'stale'|'conflicted'};
export type Review={draft_id?:string|null;warnings?:string[];id:string;client_id:string;original_draft:string;final_draft:string;status:'pending'|'finalized';created_at:string;suggestions:Suggestion[];score?:number;cached?:boolean};
export type Rule={id:string;rule_type:string;pattern:string;replacement:string|null;original_quote:string};
export type RewriteChange={original_text:string;rewritten_text:string;rule_quote:string;reason:string};
export type RewriteResult={rewritten_text:string;changes:RewriteChange[];verification:{hard_violations:string[];ai_issues:{severity:'high'|'medium'|'low';message:string}[];attempts:number;score:number};diff:DiffPart[]};
export class RateLimitError extends Error {constructor(public retryAfter:number){super('Too many requests');}}
export type SetupState={version:number;clients:{name:string;status:string;stage:string;client_id?:string;error?:string}[]};
export interface DataApi {
 setup():Promise<SetupState|null>; beginSetup(reset?:boolean):Promise<SetupState>;
 guideText(c:string,g:string):Promise<{filename:string;text:string}>;
 globalStats():Promise<{clients:number;rules:number;reviews:number}>;
 reviewDraft(c:string,d:string):Promise<Review>; revision():Promise<string>; reviews(c?:string):Promise<Review[]>;
 clients():Promise<Client[]>; getClient(c:string):Promise<Client>; addClient(data:Partial<Client>):Promise<Client>;
 rules(c:string):Promise<Rule[]>; uploadGuide(c:string,file:File):Promise<unknown>;
 review(c:string,draft:string):Promise<Review>; rewrite(id:string,draft:string,c:string):Promise<RewriteResult>;
 finalize(id:string,draft:string):Promise<Review>; updateSuggestion(id:string,status:Suggestion['status']):Promise<unknown>;
 workspaceStats(c:string):Promise<WorkspaceStats>; activity(c:string):Promise<ActivityEvent[]>;
 drafts(c:string,include?:boolean):Promise<Draft[]>; draft(c:string,d:string):Promise<Draft>;
 createDraft(c:string,data:{title:string;content?:string}):Promise<Draft>;
 updateDraft(c:string,d:string,data:{title?:string;content?:string;status?:DraftStatus;score?:number|null;note?:string;change_type?:string}):Promise<Draft>;
 archiveDraft(c:string,d:string):Promise<Draft>; unarchiveDraft(c:string,d:string):Promise<Draft>;
 draftVersions(c:string,d:string):Promise<DraftVersion[]>; versionDiff(c:string,d:string,a:number,b:number):Promise<DiffPart[]>;
 restoreVersion(c:string,d:string,v:number):Promise<Draft>; getGuides(c:string):Promise<GuideVersion[]>;
 getIngestionStatus(c:string,g:string):Promise<IngestionStatus>; retryIngestion(c:string,g:string,step?:string):Promise<IngestionStatus>;
 getGuideChunks(c:string,g:string):Promise<GuideChunk[]>; testRetrieval(c:string,q:string):Promise<RetrievalMatch[]>;
}
import {invalidate} from './live';
const mutations = new Set(['beginSetup','addClient','uploadGuide','review','reviewDraft','rewrite','finalize','updateSuggestion','createDraft','updateDraft','archiveDraft','unarchiveDraft','restoreVersion','retryIngestion']);
export const api:DataApi = new Proxy(httpApi, {
 get(target,key,receiver){
  const value=Reflect.get(target,key,receiver);
  if(typeof value!=='function')return value;
  return (...args:unknown[])=>Promise.resolve(value.apply(target,args)).then(result=>{if(mutations.has(String(key)))invalidate();return result;});
 }
});





