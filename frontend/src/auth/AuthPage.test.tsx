// @vitest-environment jsdom
import {afterEach,describe,expect,it,vi} from 'vitest';
import {render,screen,cleanup,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {MemoryRouter} from 'react-router-dom';
import {AuthPage} from './AuthPage';
import {auth,supabase} from './provider';
vi.mock('./provider',()=>({auth:{login:vi.fn(),register:vi.fn()},supabase:{auth:{
 getSession:vi.fn(),resetPasswordForEmail:vi.fn(),updateUser:vi.fn()
}}}));
afterEach(()=>{cleanup();vi.clearAllMocks();sessionStorage.clear();});
function page(path:string){return render(<MemoryRouter initialEntries={[path]}><AuthPage/></MemoryRouter>);}
describe('authentication forms',()=>{
 it('validates registration on blur and submit',async()=>{
  const user=userEvent.setup();page('/register');
  await user.type(screen.getByLabelText('Password',{exact:true}),'short');
  await user.tab();
  expect(screen.getByText('Use at least 10 characters.')).toBeTruthy();
  await user.click(screen.getByRole('button',{name:'Create account'}));
  expect(auth.register).not.toHaveBeenCalled();
 });
 it('toggles password visibility',async()=>{
  const user=userEvent.setup();page('/login');
  const field=screen.getByLabelText('Password',{exact:true}) as HTMLInputElement;
  expect(field.type).toBe('password');
  await user.click(screen.getByRole('button',{name:'Show password'}));
  expect(field.type).toBe('text');
  await user.click(screen.getByRole('button',{name:'Hide password'}));
  expect(field.type).toBe('password');
 });
 it('shows loading and a generic login error',async()=>{
  let reject!:(e:Error)=>void;
  vi.mocked(auth.login).mockReturnValue(new Promise((_,r)=>{reject=r;}));
  const user=userEvent.setup();page('/login');
  await user.type(screen.getByLabelText('Email'),'test@example.com');
  await user.type(screen.getByLabelText('Password',{exact:true}),'test-password');
  await user.click(screen.getByRole('button',{name:'Log in'}));
  expect((screen.getByRole('button',{name:'Please wait…'}) as HTMLButtonElement).disabled).toBe(true);
  reject(Error('Account not found'));
  await waitFor(()=>expect(screen.getByRole('alert').textContent).toBe('Incorrect email or password'));
 });
 it('explains recovery options',()=>{
  page('/forgot-password');
  expect(screen.getByLabelText('Email')).toBeTruthy();
  expect(screen.getByRole('button',{name:'Send reset link'})).toBeTruthy();
 });
 it('requests a reset link without revealing account existence',async()=>{
  vi.mocked(supabase.auth.resetPasswordForEmail).mockResolvedValue({data:{},error:null});
  const user=userEvent.setup();page('/forgot-password');
  await user.type(screen.getByLabelText('Email'),'test@example.com');
  await user.click(screen.getByRole('button',{name:'Send reset link'}));
  expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith('test@example.com',{redirectTo:location.origin+'/reset-password'});
  expect(screen.getByRole('status').textContent).toContain('If an account exists');
 });
 it('rejects missing recovery sessions',async()=>{
  vi.mocked(supabase.auth.getSession).mockResolvedValue({data:{session:null},error:null});
  page('/reset-password');
  expect((await screen.findByRole('alert')).textContent).toContain('invalid');
 });
 it('submits matching new passwords with a recovery session',async()=>{
  vi.mocked(supabase.auth.getSession).mockResolvedValue({data:{session:{}}} as never);
  vi.mocked(supabase.auth.updateUser).mockResolvedValue({data:{user:null},error:null} as never);
  const user=userEvent.setup();page('/reset-password');
  await screen.findByLabelText('New password');
  await user.type(screen.getByLabelText('New password'),'long-password-123');
  await user.type(screen.getByLabelText('Confirm password'),'long-password-123');
  await user.click(screen.getByRole('button',{name:'Reset password'}));
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({password:'long-password-123'});
 });
});
