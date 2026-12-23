// @vitest-environment jsdom
import {afterEach,describe,expect,it,vi} from 'vitest';
import {HttpAuthProvider,authRequest} from './provider';

const response=(status:number,body:unknown)=>({status,ok:status>=200&&status<300,json:async()=>body}) as Response;
afterEach(()=>{vi.unstubAllGlobals();localStorage.clear();});

describe('authenticated requests',()=>{
 it('sends one authorization header and retries with the refreshed token',async()=>{
  const seen:string[]=[];
  const fetchMock=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
   const path=String(input);
   if(path.endsWith('/auth/login'))return response(200,{access_token:'old',user:{id:'1',name:'A',email:'a@example.com'}});
   if(path.endsWith('/auth/refresh'))return response(200,{access_token:'new'});
   seen.push(new Headers(init?.headers).get('authorization')||'');
   return seen.length===1?response(401,{detail:'Invalid or expired session'}):response(200,[]);
  });
  vi.stubGlobal('fetch',fetchMock);
  await new HttpAuthProvider().login('a@example.com','password123');
  expect(await authRequest('/settings/clients')).toEqual([]);
  expect(seen).toEqual(['Bearer old','Bearer new']);
 });
});
