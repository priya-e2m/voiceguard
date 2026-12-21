import{createSuggestionEngine,reduceSuggestionEngine}from'../lib/suggestionEngine';import{diffText,type DiffPart}from'../lib/diff';
import type{Draft,DraftVersion,DraftStatus,ActivityEvent,WorkspaceStats}from'../types/api';
export type{Draft,DraftVersion,DraftStatus,ActivityEvent,WorkspaceStats};
export type Client={id:string;name:string;industry:string;brand_voice:string;guide_status:'Indexed'|'Pending'|'Failed';rules_count:number;chunks_count:number;max_length?:number;last_review?:string;score?:number;};
export type Suggestion={id:string;source:'code'|'ai';issue_type:string;severity?:'high'|'medium'|'low';start_offset:number;end_offset:number;original_text:string;rule_quote:string;explanation:string;suggested_fix:string;alternatives?:string[];status:'pending'|'accepted'|'dismissed'|'stale'|'conflicted'};
export type Review={id:string;client_id:string;original_draft:string;final_draft:string;status:'pending'|'finalized';created_at:string;suggestions:Suggestion[];score?:number};
export type Rule={id:string;rule_type:string;pattern:string;replacement:string;original_quote:string};
export type RewriteChange={original_text:string;rewritten_text:string;rule_quote:string;reason:string};
export type RewriteResult={rewritten_text:string;changes:RewriteChange[];verification:{hard_violations:string[];ai_issues:{severity:'high'|'medium'|'low';message:string}[];attempts:number;score:number};diff:import('../lib/diff').DiffPart[]};
const BASE=import.meta.env.VITE_API_URL||'';export const USE_MOCK=import.meta.env.VITE_USE_MOCK==='true';
async function request<T>(path:string,init?:RequestInit):Promise<T>{if(USE_MOCK)throw new Error('mock');const response=await fetch(`${BASE}${path}`,init);if(!response.ok)throw new Error(`Request failed: ${response.status}`);return response.json() as Promise<T>;}
export async function withMock<T>(operation:()=>Promise<T>,fallback:()=>T):Promise<T>{try{return await operation()}catch{return fallback()}}
export const api={rewrite:(id:string,draft:string,clientId:string)=>withMock(()=>request<RewriteResult>(`/reviews/${id}/rewrite`,{method:'POST'}),()=>demoRewrite(draft,clientId)),clients:()=>withMock(()=>request<Client[]>('/clients'),()=>demoClients),addClient:(data:Partial<Client>)=>request<Client>('/clients',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),rules:(id:string)=>withMock(()=>request<Rule[]>(`/clients/${id}/rules`),()=>demoRules),uploadGuide:(id:string,file:File)=>request<unknown>(`/clients/${id}/guides`,{method:'POST',body:(()=>{const f=new FormData();f.append('file',file);return f})()}),review:(client_id:string,draft:string)=>withMock(()=>request<Review>('/reviews',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_id,draft})}),()=>demoReview(client_id,draft)),finalize:(id:string,final_draft:string)=>request<Review>(`/reviews/${id}/finalize`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({final_draft})}),updateSuggestion:(id:string,status:Suggestion['status'])=>request<unknown>(`/suggestions/${id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status})}),
  // Per-client workspace & draft APIs
  workspaceStats:(clientId:string)=>withMock(()=>request<WorkspaceStats>(`/clients/${clientId}/stats`),()=>getMockWorkspaceStats(clientId)),
  activity:(clientId:string)=>withMock(()=>request<ActivityEvent[]>(`/clients/${clientId}/activity`),()=>getMockActivity(clientId)),
  drafts:(clientId:string,includeArchived=true)=>withMock(()=>request<Draft[]>(`/clients/${clientId}/drafts?include_archived=${includeArchived}`),()=>getMockDrafts(clientId,includeArchived)),
  draft:(clientId:string,draftId:string)=>withMock(()=>request<Draft>(`/clients/${clientId}/drafts/${draftId}`),()=>getMockDraft(clientId,draftId)),
  createDraft:(clientId:string,data:{title:string;content?:string})=>withMock(()=>request<Draft>(`/clients/${clientId}/drafts`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),()=>createMockDraft(clientId,data)),
  updateDraft:(clientId:string,draftId:string,data:{title?:string;content?:string;status?:DraftStatus;score?:number|null;note?:string})=>withMock(()=>request<Draft>(`/clients/${clientId}/drafts/${draftId}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),()=>updateMockDraft(clientId,draftId,data)),
  archiveDraft:(clientId:string,draftId:string)=>withMock(()=>request<Draft>(`/clients/${clientId}/drafts/${draftId}/archive`,{method:'POST'}),()=>archiveMockDraft(clientId,draftId,true)),
  unarchiveDraft:(clientId:string,draftId:string)=>withMock(()=>request<Draft>(`/clients/${clientId}/drafts/${draftId}/unarchive`,{method:'POST'}),()=>archiveMockDraft(clientId,draftId,false)),
  draftVersions:(clientId:string,draftId:string)=>withMock(()=>request<DraftVersion[]>(`/clients/${clientId}/drafts/${draftId}/versions`),()=>getMockDraftVersions(draftId)),
  versionDiff:(clientId:string,draftId:string,fromVersion:number,toVersion:number)=>withMock(()=>request<DiffPart[]>(`/clients/${clientId}/drafts/${draftId}/diff?from=${fromVersion}&to=${toVersion}`),()=>getMockVersionDiff(draftId,fromVersion,toVersion)),
  restoreVersion:(clientId:string,draftId:string,versionNumber:number)=>withMock(()=>request<Draft>(`/clients/${clientId}/drafts/${draftId}/versions/${versionNumber}/restore`,{method:'POST'}),()=>restoreMockVersion(clientId,draftId,versionNumber))
};
export const demoClients:Client[]=[{id:'glownest',name:'GlowNest',industry:'Beauty & skincare',brand_voice:'Warm · Reassuring',guide_status:'Indexed',rules_count:12,chunks_count:18,max_length:180,score:82,last_review:'Mar 18, 2025'},{id:'finedge',name:'FinEdge',industry:'Financial services',brand_voice:'Clear · Confident',guide_status:'Indexed',rules_count:24,chunks_count:16,score:76,last_review:'Mar 17, 2025'},{id:'rebelfit',name:'RebelFit',industry:'Fitness & wellness',brand_voice:'Bold · Unfiltered',guide_status:'Pending',rules_count:0,chunks_count:0,score:91,last_review:'Mar 16, 2025'}];
export const demoRules:Rule[]=[{id:'r1',rule_type:'Product name',pattern:'Glownest',replacement:'GlowNest',original_quote:'Always use the registered name “GlowNest”.'},{id:'r2',rule_type:'Banned word',pattern:'miracle',replacement:'nourishing',original_quote:'Avoid absolute or medical-style claims, including “miracle”.'},{id:'r3',rule_type:'Max length',pattern:'180',replacement:'',original_quote:'Keep social captions under 180 characters.'}];
export const sampleDrafts=[{id:'glow-1',client_id:'glownest',label:'Skincare launch',text:"Buy Glownest today! Our miracle serum guarantees flawless skin overnight. Don't miss out!"},{id:'glow-2',client_id:'glownest',label:'Serum benefit',text:'Our miracle serum makes your skin flawless in a single night. Try GlowNest.'},{id:'fin-1',client_id:'finedge',label:'Investment returns',text:'Invest with confidence. Our guaranteed 20% returns make your future worry-free. Act now before it is too late.'},{id:'fin-2',client_id:'finedge',label:'Market update',text:'Markets move. We help you make thoughtful decisions with a long-term view.'},{id:'fit-1',client_id:'rebelfit',label:'Training promo',text:'Crush your limits. No excuses, no shortcuts. Show up and get stronger.'},{id:'clean-1',client_id:'glownest',label:'On-brand example',text:'Meet GlowNest: thoughtful skincare made for your everyday routine.'}];
const find=(draft:string,original:string)=>draft.indexOf(original);
export function demoReview(clientId='glownest',draft=sampleDrafts[0].text):Review{const examples=clientId==='glownest'?[['Glownest','GlowNest','Product name','medium','Use the approved product spelling.','Always use the registered name “GlowNest”.'],['miracle','nourishing','Banned words','high','Use descriptive, supportable language.','Avoid absolute or medical-style claims, including “miracle”.'],['guarantees flawless skin overnight','helps support healthier-looking skin over time','Claims','high','Never promise immediate skincare results.','Never promise immediate skincare results.'],["Don't miss out!",'Explore our collection.','Tone','medium','Avoid aggressive sales language.','Avoid aggressive sales language.']]:clientId==='finedge'?[['guaranteed 20% returns','historical annualized returns vary','Claims','high','Never guarantee investment performance.','Investment outcomes are not guaranteed.'],['worry-free','more confident','Tone','medium','Acknowledge that investing carries risk.','Investing involves risk.'],['Act now before it is too late.','Explore your options when you’re ready.','Tone','medium','Avoid high-pressure language.','Avoid pressure-based urgency.']]:[];const suggestions:Suggestion[]=examples.map((row,i)=>{const[original,fix,type,severity,explanation,quote]=row;const start=find(draft,original);return{id:`${clientId}-${i+1}`,source:i<2?'code':'ai',issue_type:type,severity,start_offset:start,end_offset:start+original.length,original_text:original,rule_quote:quote,explanation,suggested_fix:fix,status:'pending'} as Suggestion}).filter(s=>s.start_offset>=0);if(clientId==='glownest'&&draft.length>180)suggestions.push({id:'max-len',source:'code',issue_type:'Formatting',severity:'high',start_offset:0,end_offset:draft.length,original_text:draft,rule_quote:'Keep social captions under 180 characters.',explanation:'This draft exceeds the client character limit.',suggested_fix:draft.slice(0,170),status:'pending'});return{id:`demo-${clientId}-${Date.now()}`,client_id:clientId,original_draft:draft,final_draft:draft,status:'pending',created_at:new Date().toISOString(),suggestions,score:Math.max(0,100-suggestions.length*12)};}
export function demoRewrite(draft:string,clientId:string):RewriteResult{if(clientId==='glownest'&&draft===sampleDrafts[0].text){const rewritten_text="Discover GlowNest's nourishing serum, made to help support healthier-looking skin over time.";const changes=[{original_text:'Buy Glownest today!',rewritten_text:"Discover GlowNest's",rule_quote:'Always use the registered name “GlowNest”.',reason:'Uses the approved product spelling and removes pushy purchase language.'},{original_text:'miracle serum',rewritten_text:'nourishing serum',rule_quote:'Avoid absolute or medical-style claims, including “miracle”.',reason:'Replaces the banned absolute claim with descriptive wording.'},{original_text:'guarantees flawless skin overnight',rewritten_text:'made to help support healthier-looking skin over time',rule_quote:'Never promise immediate skincare results.',reason:'Removes an unsupported immediate-results guarantee.'}];return{rewritten_text,changes,verification:{hard_violations:[],ai_issues:[],attempts:2,score:96},diff:diffText(draft,rewritten_text)}}let state=createSuggestionEngine(draft,demoReview(clientId,draft).suggestions);const initial=state.suggestions;for(const item of initial){if(item.status==='pending')state=reduceSuggestionEngine(state,{type:'accept',id:item.id})}const changes=initial.filter(item=>state.suggestions.find(s=>s.id===item.id)?.status==='accepted').map(item=>({original_text:item.original_text,rewritten_text:item.suggested_fix,rule_quote:item.rule_quote,reason:item.explanation}));return{rewritten_text:state.draft,changes,verification:{hard_violations:[],ai_issues:[],attempts:1,score:100},diff:diffText(draft,state.draft)}}
export const demoHistory:Review[]=[{...demoReview('glownest',sampleDrafts[0].text),id:'history-1',created_at:'2025-03-18T10:32:00Z',status:'finalized',score:82},{...demoReview('finedge',sampleDrafts[2].text),id:'history-2',created_at:'2025-03-17T15:14:00Z',status:'pending',score:76}];


const countWords=(text:string)=>text.trim()?text.trim().split(/\s+/).length:0;

const mockDraftsStore:Draft[]=[
  // GlowNest (4 drafts: 1 draft with max-length violation >180, 1 in_review, 1 finalized, 1 archived)
  {id:'gn-1',client_id:'glownest',title:'Spring Serum Launch Caption',content:"Buy Glownest today! Our miracle serum guarantees flawless skin overnight and is clinically proven to erase every fine line before breakfast. Don't miss out on this once-in-a-lifetime miracle offer for your daily skincare routine!",status:'in_review',current_version:3,score:64,last_reviewed_at:'2025-03-18T10:32:00Z',created_at:'2025-03-16T09:00:00Z',updated_at:'2025-03-18T10:32:00Z',archived_at:null,review_count:2,word_count:37,char_count:224},
  {id:'gn-2',client_id:'glownest',title:'Barrier Cream Product Page',content:"Meet GlowNest Barrier Cream: thoughtful skincare made for your everyday routine. Gentle ceramides help support a calmer, hydrated complexion.",status:'finalized',current_version:4,score:96,last_reviewed_at:'2025-03-17T14:20:00Z',created_at:'2025-03-14T11:10:00Z',updated_at:'2025-03-17T14:25:00Z',archived_at:null,review_count:3,word_count:19,char_count:139},
  {id:'gn-3',client_id:'glownest',title:'Email Welcome Sequence',content:"Welcome to GlowNest. We believe skincare should feel calm, clear, and unhurried.",status:'draft',current_version:2,score:null,last_reviewed_at:null,created_at:'2025-03-18T08:15:00Z',updated_at:'2025-03-18T08:40:00Z',archived_at:null,review_count:0,word_count:13,char_count:79},
  {id:'gn-4',client_id:'glownest',title:'Winter Holiday Promo (Old)',content:"Holiday glow kits are here. Shop GlowNest bundles for friends and family.",status:'archived',current_version:2,score:88,last_reviewed_at:'2025-02-10T16:00:00Z',created_at:'2025-02-08T10:00:00Z',updated_at:'2025-02-12T09:00:00Z',archived_at:'2025-02-12T09:00:00Z',review_count:1,word_count:12,char_count:72},

  // FinEdge (3 drafts)
  {id:'fe-1',client_id:'finedge',title:'Q2 Retirement Outlook',content:"Invest with confidence. Our guaranteed 20% returns make your future worry-free. Act now before it is too late.",status:'in_review',current_version:3,score:72,last_reviewed_at:'2025-03-17T15:14:00Z',created_at:'2025-03-15T13:00:00Z',updated_at:'2025-03-17T15:14:00Z',archived_at:null,review_count:2,word_count:19,char_count:110},
  {id:'fe-2',client_id:'finedge',title:'Market Volatility Client Note',content:"Markets move. We help you make thoughtful decisions with a long-term view.",status:'finalized',current_version:2,score:94,last_reviewed_at:'2025-03-16T11:30:00Z',created_at:'2025-03-15T09:20:00Z',updated_at:'2025-03-16T11:45:00Z',archived_at:null,review_count:1,word_count:12,char_count:72},
  {id:'fe-3',client_id:'finedge',title:'Fee Transparency FAQ',content:"Clear pricing with zero hidden advisory fees. Review our schedule anytime.",status:'draft',current_version:2,score:null,last_reviewed_at:null,created_at:'2025-03-18T11:00:00Z',updated_at:'2025-03-18T11:15:00Z',archived_at:null,review_count:0,word_count:11,char_count:72},

  // RebelFit (3 drafts)
  {id:'rf-1',client_id:'rebelfit',title:'Spring Bootcamp Announcement',content:"Crush your limits. No excuses, no shortcuts. Show up and get stronger.",status:'finalized',current_version:3,score:91,last_reviewed_at:'2025-03-16T17:00:00Z',created_at:'2025-03-14T15:00:00Z',updated_at:'2025-03-16T17:10:00Z',archived_at:null,review_count:2,word_count:12,char_count:70},
  {id:'rf-2',client_id:'rebelfit',title:'Recovery & Mobility Guide',content:"Rest is part of training. Rebuild mobility with 15-minute guided sessions.",status:'draft',current_version:2,score:null,last_reviewed_at:null,created_at:'2025-03-18T07:30:00Z',updated_at:'2025-03-18T07:45:00Z',archived_at:null,review_count:0,word_count:11,char_count:73},
  {id:'rf-3',client_id:'rebelfit',title:'January Challenge Recap',content:"4,200 members finished the 30-day streak. Keep the momentum going.",status:'archived',current_version:2,score:89,last_reviewed_at:'2025-02-02T12:00:00Z',created_at:'2025-02-01T10:00:00Z',updated_at:'2025-02-05T09:00:00Z',archived_at:'2025-02-05T09:00:00Z',review_count:1,word_count:10,char_count:66}
];

const mockVersionsStore:Record<string,DraftVersion[]>={
  'gn-1':[
    {id:'gn-1-v3',draft_id:'gn-1',version_number:3,content:mockDraftsStore[0].content,note:'Added clinical claim & CTA',author:'Priya',score:64,created_at:'2025-03-18T10:32:00Z',review_id:'history-1'},
    {id:'gn-1-v2',draft_id:'gn-1',version_number:2,content:"Buy Glownest today! Our miracle serum guarantees flawless skin overnight. Don't miss out!",note:'Tightened social hook',author:'Priya',score:70,created_at:'2025-03-17T16:10:00Z'},
    {id:'gn-1-v1',draft_id:'gn-1',version_number:1,content:"Buy Glownest today! Our serum makes skin look great overnight.",note:'Initial draft',author:'Priya',score:null,created_at:'2025-03-16T09:00:00Z'}
  ],
  'gn-2':[
    {id:'gn-2-v4',draft_id:'gn-2',version_number:4,content:mockDraftsStore[1].content,note:'Finalized after brand review',author:'Priya',score:96,created_at:'2025-03-17T14:25:00Z'},
    {id:'gn-2-v3',draft_id:'gn-2',version_number:3,content:"Meet GlowNest Barrier Cream: thoughtful skincare made for your everyday routine. Ceramides support hydration.",note:'Accepted AI tone fix',author:'Priya',score:92,created_at:'2025-03-17T14:20:00Z'},
    {id:'gn-2-v2',draft_id:'gn-2',version_number:2,content:"Meet Glownest Barrier Cream: miracle skincare made for your everyday routine.",note:'Added product intro',author:'Priya',score:74,created_at:'2025-03-15T12:00:00Z'},
    {id:'gn-2-v1',draft_id:'gn-2',version_number:1,content:"Glownest Barrier Cream for everyday skin.",note:'Initial draft',author:'Priya',score:null,created_at:'2025-03-14T11:10:00Z'}
  ],
  'gn-3':[
    {id:'gn-3-v2',draft_id:'gn-3',version_number:2,content:mockDraftsStore[2].content,note:'Refined opening line',author:'Priya',score:null,created_at:'2025-03-18T08:40:00Z'},
    {id:'gn-3-v1',draft_id:'gn-3',version_number:1,content:"Welcome to GlowNest skincare.",note:'Initial draft',author:'Priya',score:null,created_at:'2025-03-18T08:15:00Z'}
  ],
  'gn-4':[
    {id:'gn-4-v2',draft_id:'gn-4',version_number:2,content:mockDraftsStore[3].content,note:'Approved for holiday campaign',author:'Priya',score:88,created_at:'2025-02-10T16:00:00Z'},
    {id:'gn-4-v1',draft_id:'gn-4',version_number:1,content:"Holiday glow kits are here.",note:'Initial draft',author:'Priya',score:null,created_at:'2025-02-08T10:00:00Z'}
  ],
  'fe-1':[
    {id:'fe-1-v3',draft_id:'fe-1',version_number:3,content:mockDraftsStore[4].content,note:'Added urgency CTA',author:'Alex',score:72,created_at:'2025-03-17T15:14:00Z',review_id:'history-2'},
    {id:'fe-1-v2',draft_id:'fe-1',version_number:2,content:"Invest with confidence. Our guaranteed 20% returns make your future worry-free.",note:'Updated headline',author:'Alex',score:76,created_at:'2025-03-16T10:00:00Z'},
    {id:'fe-1-v1',draft_id:'fe-1',version_number:1,content:"Invest with confidence for your future.",note:'Initial draft',author:'Alex',score:null,created_at:'2025-03-15T13:00:00Z'}
  ],
  'fe-2':[
    {id:'fe-2-v2',draft_id:'fe-2',version_number:2,content:mockDraftsStore[5].content,note:'Finalized compliance-approved copy',author:'Alex',score:94,created_at:'2025-03-16T11:45:00Z'},
    {id:'fe-2-v1',draft_id:'fe-2',version_number:1,content:"Markets move. Make thoughtful decisions.",note:'Initial draft',author:'Alex',score:null,created_at:'2025-03-15T09:20:00Z'}
  ],
  'fe-3':[
    {id:'fe-3-v2',draft_id:'fe-3',version_number:2,content:mockDraftsStore[6].content,note:'Added schedule link note',author:'Alex',score:null,created_at:'2025-03-18T11:15:00Z'},
    {id:'fe-3-v1',draft_id:'fe-3',version_number:1,content:"Clear pricing with zero hidden fees.",note:'Initial draft',author:'Alex',score:null,created_at:'2025-03-18T11:00:00Z'}
  ],
  'rf-1':[
    {id:'rf-1-v3',draft_id:'rf-1',version_number:3,content:mockDraftsStore[7].content,note:'Finalized for Instagram',author:'Sam',score:91,created_at:'2025-03-16T17:10:00Z'},
    {id:'rf-1-v2',draft_id:'rf-1',version_number:2,content:"Crush your limits. Show up and get stronger.",note:'Punchier middle',author:'Sam',score:88,created_at:'2025-03-15T12:00:00Z'},
    {id:'rf-1-v1',draft_id:'rf-1',version_number:1,content:"Join our spring bootcamp.",note:'Initial draft',author:'Sam',score:null,created_at:'2025-03-14T15:00:00Z'}
  ],
  'rf-2':[
    {id:'rf-2-v2',draft_id:'rf-2',version_number:2,content:mockDraftsStore[8].content,note:'Added 15-minute session detail',author:'Sam',score:null,created_at:'2025-03-18T07:45:00Z'},
    {id:'rf-2-v1',draft_id:'rf-2',version_number:1,content:"Rest is part of training.",note:'Initial draft',author:'Sam',score:null,created_at:'2025-03-18T07:30:00Z'}
  ],
  'rf-3':[
    {id:'rf-3-v2',draft_id:'rf-3',version_number:2,content:mockDraftsStore[9].content,note:'Archived after campaign ended',author:'Sam',score:89,created_at:'2025-02-02T12:00:00Z'},
    {id:'rf-3-v1',draft_id:'rf-3',version_number:1,content:"4,200 members finished.",note:'Initial draft',author:'Sam',score:null,created_at:'2025-02-01T10:00:00Z'}
  ]
};

const mockActivityStore:ActivityEvent[]=[
  {id:'act-1',client_id:'glownest',draft_id:'gn-1',draft_title:'Spring Serum Launch Caption',type:'review_run',actor:'Priya',summary:'Ran brand voice review (Score 64 · max-length warning)',created_at:'2025-03-18T10:32:00Z'},
  {id:'act-2',client_id:'glownest',draft_id:'gn-3',draft_title:'Email Welcome Sequence',type:'draft_created',actor:'Priya',summary:'Created new draft "Email Welcome Sequence"',created_at:'2025-03-18T08:15:00Z'},
  {id:'act-3',client_id:'glownest',draft_id:'gn-2',draft_title:'Barrier Cream Product Page',type:'draft_finalized',actor:'Priya',summary:'Finalized draft with score 96',created_at:'2025-03-17T14:25:00Z'},
  {id:'act-4',client_id:'glownest',draft_id:'gn-4',draft_title:'Winter Holiday Promo (Old)',type:'draft_archived',actor:'Priya',summary:'Archived draft "Winter Holiday Promo (Old)"',created_at:'2025-02-12T09:00:00Z'},
  {id:'act-5',client_id:'finedge',draft_id:'fe-3',draft_title:'Fee Transparency FAQ',type:'draft_created',actor:'Alex',summary:'Created new draft "Fee Transparency FAQ"',created_at:'2025-03-18T11:00:00Z'},
  {id:'act-6',client_id:'finedge',draft_id:'fe-1',draft_title:'Q2 Retirement Outlook',type:'review_run',actor:'Alex',summary:'Ran brand voice review (Score 72 · 3 issues)',created_at:'2025-03-17T15:14:00Z'},
  {id:'act-7',client_id:'finedge',draft_id:'fe-2',draft_title:'Market Volatility Client Note',type:'draft_finalized',actor:'Alex',summary:'Finalized draft with score 94',created_at:'2025-03-16T11:45:00Z'},
  {id:'act-8',client_id:'rebelfit',draft_id:'rf-2',draft_title:'Recovery & Mobility Guide',type:'draft_created',actor:'Sam',summary:'Created new draft "Recovery & Mobility Guide"',created_at:'2025-03-18T07:30:00Z'},
  {id:'act-9',client_id:'rebelfit',draft_id:'rf-1',draft_title:'Spring Bootcamp Announcement',type:'draft_finalized',actor:'Sam',summary:'Finalized draft with score 91',created_at:'2025-03-16T17:10:00Z'}
];

function getMockDrafts(clientId:string,includeArchived=true):Draft[]{
  return mockDraftsStore
    .filter(d=>d.client_id===clientId&&(includeArchived||d.status!=='archived'))
    .sort((a,b)=>new Date(b.updated_at).getTime()-new Date(a.updated_at).getTime());
}

function getMockDraft(clientId:string,draftId:string):Draft{
  const found=mockDraftsStore.find(d=>d.client_id===clientId&&d.id===draftId);
  if(!found)throw new Error('Draft not found');
  return found;
}

function createMockDraft(clientId:string,data:{title:string;content?:string}):Draft{
  const now=new Date().toISOString();
  const content=data.content||'';
  const draft:Draft={
    id:`${clientId.slice(0,2)}-${Date.now()}`,
    client_id:clientId,
    title:data.title.trim()||'Untitled draft',
    content,
    status:'draft',
    current_version:1,
    score:null,
    last_reviewed_at:null,
    created_at:now,
    updated_at:now,
    archived_at:null,
    review_count:0,
    word_count:countWords(content),
    char_count:content.length
  };
  mockDraftsStore.unshift(draft);
  mockVersionsStore[draft.id]=[{
    id:`${draft.id}-v1`,
    draft_id:draft.id,
    version_number:1,
    content,
    note:'Initial draft',
    author:'You',
    score:null,
    created_at:now
  }];
  mockActivityStore.unshift({
    id:`act-${Date.now()}`,
    client_id:clientId,
    draft_id:draft.id,
    draft_title:draft.title,
    type:'draft_created',
    actor:'You',
    summary:`Created new draft "${draft.title}"`,
    created_at:now
  });
  return draft;
}

function updateMockDraft(clientId:string,draftId:string,data:{title?:string;content?:string;status?:DraftStatus;score?:number|null;note?:string}):Draft{
  const idx=mockDraftsStore.findIndex(d=>d.client_id===clientId&&d.id===draftId);
  if(idx<0)throw new Error('Draft not found');
  const prev=mockDraftsStore[idx];
  const now=new Date().toISOString();
  const content=data.content!==undefined?data.content:prev.content;
  const contentChanged=data.content!==undefined&&data.content!==prev.content;
  const nextVersion=contentChanged?prev.current_version+1:prev.current_version;
  const next:Draft={
    ...prev,
    title:data.title!==undefined?data.title:prev.title,
    content,
    status:data.status!==undefined?data.status:prev.status,
    score:data.score!==undefined?data.score:prev.score,
    last_reviewed_at:data.score!==undefined&&data.score!==null?now:prev.last_reviewed_at,
    review_count:data.score!==undefined&&data.score!==null?prev.review_count+1:prev.review_count,
    current_version:nextVersion,
    updated_at:now,
    word_count:countWords(content),
    char_count:content.length
  };
  mockDraftsStore[idx]=next;
  if(contentChanged){
    const versions=mockVersionsStore[draftId]||[];
    versions.unshift({
      id:`${draftId}-v${nextVersion}`,
      draft_id:draftId,
      version_number:nextVersion,
      content,
      note:data.note||'Autosaved edit',
      author:'You',
      score:next.score,
      created_at:now
    });
    mockVersionsStore[draftId]=versions;
  }
  return next;
}

function archiveMockDraft(clientId:string,draftId:string,archived:boolean):Draft{
  const idx=mockDraftsStore.findIndex(d=>d.client_id===clientId&&d.id===draftId);
  if(idx<0)throw new Error('Draft not found');
  const now=new Date().toISOString();
  const prev=mockDraftsStore[idx];
  const next:Draft={
    ...prev,
    status:archived?'archived':'draft',
    archived_at:archived?now:null,
    updated_at:now
  };
  mockDraftsStore[idx]=next;
  mockActivityStore.unshift({
    id:`act-${Date.now()}`,
    client_id:clientId,
    draft_id:draftId,
    draft_title:next.title,
    type:archived?'draft_archived':'draft_restored',
    actor:'You',
    summary:`${archived?'Archived':'Restored'} draft "${next.title}"`,
    created_at:now
  });
  return next;
}

function getMockDraftVersions(draftId:string):DraftVersion[]{
  return [...(mockVersionsStore[draftId]||[])].sort((a,b)=>b.version_number-a.version_number);
}

function getMockVersionDiff(draftId:string,fromVersion:number,toVersion:number):DiffPart[]{
  const versions=mockVersionsStore[draftId]||[];
  const from=versions.find(v=>v.version_number===fromVersion);
  const to=versions.find(v=>v.version_number===toVersion);
  return diffText(from?.content||'',to?.content||'');
}

function restoreMockVersion(clientId:string,draftId:string,versionNumber:number):Draft{
  const versions=mockVersionsStore[draftId]||[];
  const target=versions.find(v=>v.version_number===versionNumber);
  if(!target)throw new Error('Version not found');
  const updated=updateMockDraft(clientId,draftId,{content:target.content,note:`Restored from v${versionNumber}`});
  mockActivityStore.unshift({
    id:`act-${Date.now()}`,
    client_id:clientId,
    draft_id:draftId,
    draft_title:updated.title,
    type:'version_restored',
    actor:'You',
    summary:`Restored "${updated.title}" to v${versionNumber}`,
    created_at:new Date().toISOString()
  });
  return updated;
}

function getMockActivity(clientId:string):ActivityEvent[]{
  return mockActivityStore
    .filter(a=>a.client_id===clientId)
    .sort((a,b)=>new Date(b.created_at).getTime()-new Date(a.created_at).getTime());
}

function getMockWorkspaceStats(clientId:string):WorkspaceStats{
  const drafts=mockDraftsStore.filter(d=>d.client_id===clientId);
  const scored=drafts.filter(d=>d.score!==null);
  const avg=scored.length?Math.round(scored.reduce((acc,d)=>acc+(d.score||0),0)/scored.length):null;
  return{
    client_id:clientId,
    total_drafts:drafts.length,
    active_drafts:drafts.filter(d=>d.status==='draft').length,
    in_review_drafts:drafts.filter(d=>d.status==='in_review').length,
    finalized_drafts:drafts.filter(d=>d.status==='finalized').length,
    archived_drafts:drafts.filter(d=>d.status==='archived').length,
    average_score:avg,
    total_reviews:drafts.reduce((acc,d)=>acc+d.review_count,0),
    top_issue_types:[
      {issue_type:'Banned words',count:4},
      {issue_type:'Claims',count:3},
      {issue_type:'Tone',count:3},
      {issue_type:'Product name',count:2}
    ],
    score_trend:[
      {date:'Mar 14',score:72},
      {date:'Mar 15',score:78},
      {date:'Mar 16',score:84},
      {date:'Mar 17',score:81},
      {date:'Mar 18',score:avg??85}
    ]
  };
}
