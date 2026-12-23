import {describe,it,expect,vi} from 'vitest';
import {httpApi} from './httpApi';
vi.mock('../auth/provider',()=>({authorizedFetch:(input:RequestInfo|URL,init:RequestInit)=>fetch(input,init)}));
describe('HTTP data layer',()=>{
 it('reads clients from the API',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify([]),{status:200})));
  expect(await httpApi.clients()).toEqual([]);
  expect(fetch).toHaveBeenCalled();
  vi.unstubAllGlobals();
 });
});
