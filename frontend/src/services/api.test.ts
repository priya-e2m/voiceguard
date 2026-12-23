import {describe,it,expect,vi} from 'vitest';
import {httpApi} from './httpApi';
describe('HTTP data layer',()=>{
 it('reads clients from the API',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify([]),{status:200})));
  expect(await httpApi.clients()).toEqual([]);
  expect(fetch).toHaveBeenCalled();
  vi.unstubAllGlobals();
 });
});
