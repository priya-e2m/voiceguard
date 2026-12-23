// @vitest-environment jsdom
import {afterEach,describe,expect,it,vi} from 'vitest';

const sdk=vi.hoisted(()=>({
 getSession:vi.fn(),refreshSession:vi.fn(),signOut:vi.fn(),
 onAuthStateChange:vi.fn(()=>({data:{subscription:{unsubscribe:vi.fn()}}}))
}));
vi.mock('@supabase/supabase-js',()=>({createClient:()=>({auth:sdk})}));
vi.stubEnv('VITE_SUPABASE_URL','https://example.supabase.co');
vi.stubEnv('VITE_SUPABASE_ANON_KEY','public-test-key');
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();localStorage.clear();});

describe('Supabase API requests',()=>{
 it('refreshes once after a 401 and sends the new bearer token',async()=>{
  const {authorizedFetch}=await import('./provider');
  sdk.getSession.mockResolvedValue({data:{session:{access_token:'old'}}});
  sdk.refreshSession.mockResolvedValue({data:{session:{access_token:'new'}}});
  const seen:string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(_url:unknown,init:RequestInit)=>{
   seen.push(new Headers(init.headers).get('authorization')||'');
   return {status:seen.length===1?401:200} as Response;
  }));
  await authorizedFetch('/clients');
  expect(seen).toEqual(['Bearer old','Bearer new']);
  expect(sdk.refreshSession).toHaveBeenCalledTimes(1);
 });
});
