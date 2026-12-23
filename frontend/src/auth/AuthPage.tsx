import {useEffect,useState} from 'react';
import {Link,useLocation,useNavigate} from 'react-router-dom';
import {BookOpen,CheckCheck,ShieldCheck,Eye,EyeOff} from 'lucide-react';
import {auth} from './provider';
import {RecoveryForm} from './RecoveryForm';
import {ActionButton,Mark,ThemeToggle} from '../public/Common';
import {FormCard,FormField,TextInput,CheckField} from '../components/FormControls';

export function passwordError(password:string,confirm:string){
 if(password.length<10)return 'Use at least 10 characters.';
 if(password!==confirm)return 'Passwords must match.';
 return '';
}
export function AuthPage(){
 const {pathname}=useLocation(),nav=useNavigate();
 const register=pathname==='/register',forgot=pathname==='/forgot-password',reset=pathname==='/reset-password';
 const [name,N]=useState(''),[email,E]=useState(''),[password,P]=useState(''),[confirm,C]=useState('');
 const [show,S]=useState(false),[remember,R]=useState(false),[terms,T]=useState(false);
 const strength=Math.min(3,(password.length>=10?1:0)+(password.length>=14?1:0)+(/[0-9\W]/.test(password)?1:0));
 const [touched,B]=useState<Record<string,boolean>>({}),[error,F]=useState(''),[busy,W]=useState(false);
 const touch=(key:string)=>()=>B(v=>({...v,[key]:true}));
 const errors={
  name:register&&!name.trim()?'Enter your full name.':'',
  email:!/^\S+@\S+\.\S+$/.test(email)?'Enter a valid email address.':'',
  password:password.length<10?'Use at least 10 characters.':'',
  confirm:passwordError(password,confirm),
  terms:!terms?'Please agree to the terms.':''
 };
 useEffect(()=>{document.title=(reset?'Reset password':forgot?'Forgot password':register?'Sign up':'Log in')+' - VoiceGuard';},[forgot,register,reset]);
 async function submit(e:React.FormEvent){
  e.preventDefault();F('');
  B({name:true,email:true,password:true,confirm:true,terms:true});
  if(errors.email||!password||(register&&(errors.name||errors.password||errors.confirm||errors.terms)))return;
  W(true);
  try{
   if(register)await auth.register(name.trim(),email,password);
   else await auth.login(email,password,remember);
   const requested=sessionStorage.getItem('vg-return');
   sessionStorage.removeItem('vg-return');
   sessionStorage.setItem('vg-flash',register?'Account created':'Logged in successfully');
   const target=register?'/app/clients':requested&&requested.startsWith('/')&&!requested.startsWith('//')?requested:'/';
   nav(target,{replace:true});
  }catch(e){F(register?String(e instanceof Error?e.message:e):'Incorrect email or password');}
  finally{W(false);}
 }
 return <main className="auth-layout">
  <section className="auth-brand vg-frame">
   <Link to="/" className="vg-logo"><Mark/>VoiceGuard</Link>
   <div className="auth-brand-copy">
    <div className="auth-kicker">Brand content reviewer</div>
    <h1>Every word,<br/>on brand.</h1>
    <p>Review your drafts against each client’s brand guide.</p>
    <ul>{[[BookOpen,'Client-isolated brand guides'],[ShieldCheck,'Hard rules checked in code'],[CheckCheck,'AI tone review with quoted rules']].map(([Icon,label])=>{
      const I=Icon as typeof BookOpen;return <li key={String(label)}><I size={18} aria-hidden="true"/>{String(label)}</li>;
    })}</ul>
   </div>
  </section>
  <section className="auth-content">
   <header className="auth-switch"><ThemeToggle/>{!forgot&&!reset&&<><span>{register?'Already have an account?':'New to VoiceGuard?'}</span> <Link to={register?'/login':'/register'}>{register?'Log in':'Sign up'}</Link></>}</header>
   <FormCard>
    <h1>{reset?'Reset password':forgot?'Forgot password?':register?'Create your account':'Log in'}</h1>
    <p className="auth-sub">{reset?'Choose a new password for your account.':forgot?'Enter your email to request a reset link.':register?'Create a workspace for your client reviews.':'Access your VoiceGuard workspace.'}</p>
    {(forgot||reset)?<RecoveryForm reset={reset}/>:<form onSubmit={submit} noValidate>
     {register&&<FormField label="Full name" error={touched.name?errors.name:undefined}>
      <TextInput autoFocus autoComplete="name" value={name} onChange={e=>N(e.target.value)} onBlur={touch('name')} aria-invalid={!!(touched.name&&errors.name)}/>
     </FormField>}
     <FormField label="Email" error={touched.email?errors.email:undefined}>
      <TextInput autoFocus={!register} type="email" autoComplete="email" value={email} onChange={e=>E(e.target.value)} onBlur={touch('email')} aria-invalid={!!(touched.email&&errors.email)}/>
     </FormField>
     <FormField label="Password" error={register&&touched.password?errors.password:undefined}>
      <span className="password-input"><TextInput type={show?'text':'password'} autoComplete={register?'new-password':'current-password'} value={password} onChange={e=>P(e.target.value)} onBlur={touch('password')} aria-invalid={!!(register&&touched.password&&errors.password)}/>
       <button type="button" className="password-toggle" aria-label={show?'Hide password':'Show password'} aria-pressed={show} onClick={()=>S(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button>
      </span>
     </FormField>
     {register&&<>
      <div className="strength"><div className="strength-meter" role="meter" aria-label="Password strength" aria-valuemin={0} aria-valuemax={3} aria-valuenow={strength} data-strength={strength}>{[1,2,3].map(n=><span key={n} data-filled={n<=strength}/>)}</div><small>At least 10 characters</small></div>
      <FormField label="Confirm password" error={touched.confirm?errors.confirm:undefined}>
       <TextInput type={show?'text':'password'} autoComplete="new-password" value={confirm} onChange={e=>C(e.target.value)} onBlur={touch('confirm')} aria-invalid={!!(touched.confirm&&errors.confirm)}/>
      </FormField>
      <CheckField checked={terms} onChange={e=>T(e.target.checked)}>I agree to the <Link to="/terms">Terms</Link></CheckField>
      {touched.terms&&errors.terms&&<span role="alert" className="field-error">{errors.terms}</span>}
     </>}
     {!register&&<div className="auth-options"><CheckField checked={remember} onChange={e=>R(e.target.checked)}>Remember me</CheckField><Link to="/forgot-password">Forgot password?</Link></div>}
     {error&&<p className="field-error" role="alert" aria-live="polite">{error}</p>}
     <ActionButton type="submit" disabled={busy}>{busy?'Please wait…':register?'Create account':'Log in'}</ActionButton>
    </form>}
    {!forgot&&!reset&&<p className="auth-secondary">{register?'Already have an account?':'New to VoiceGuard?'} <Link to={register?'/login':'/register'}>{register?'Log in':'Create an account'}</Link></p>}
    <small>{import.meta.env.VITE_AUTH_MODE==='local'?'Accounts are stored in this browser only.':'Your workspace is stored on the server.'}</small>
   </FormCard>
   <footer className="auth-footer"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/">Back to home</Link></footer>
  </section>
 </main>;
}
