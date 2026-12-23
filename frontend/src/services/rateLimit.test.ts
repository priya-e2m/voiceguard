// @vitest-environment jsdom
import {expect,it,vi} from 'vitest';
import {limited,RateLimitError} from './rateLimit';

it('broadcasts the retry countdown and stops the request',()=>{
 const listener=vi.fn((_event:Event)=>{});
 window.addEventListener('vg-rate-limit',listener);
 try{
  expect(()=>limited(42)).toThrow(RateLimitError);
  expect(listener).toHaveBeenCalledOnce();
  expect((listener.mock.calls[0][0] as CustomEvent).detail).toBe(42);
 }finally{window.removeEventListener('vg-rate-limit',listener);}
});
