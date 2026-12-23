import {useEffect,useState} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {authRequest} from './provider';
import {ActionButton} from '../public/Common';
import {FormField,TextInput} from '../components/FormControls';

export function RecoveryForm({reset}:{reset:boolean}){
 const {search,hash}=useLocation();
 const [token]=useState(()=>new URLSearchParams(hash.slice(1)).get('token')||new URLSearchParams(search).get('token')||'');
 useEffect(()=>{
  if(reset&&token&&window.location.pathname==='/reset-password')
   window.history.replaceState(window.history.state,'',window.location.pathname);
 },[reset,token]);
 const [email,E]=useState(''),[password,P]=useState(''),[confirm,C]=useState('');
 const [error,F]=useState(''),[busy,B]=useState(false),[done,D]=useState(false);
 async function submit(e:React.FormEvent){
  e.preventDefault();F('');
  if(reset&&password.length<10){F('Use at least 10 characters.');return;}
  if(reset&&password!==confirm){F('Passwords must match.');return;}
  if(!reset&&!/^\S+@\S+\.\S+$/.test(email)){F('Enter a valid email address.');return;}
  B(true);
  try{
   await authRequest(reset?'/auth/reset-password':'/auth/forgot-password','POST',
     reset?{token,password}:{email:email.trim()});
   D(true);
  }catch(e){F(e instanceof Error?e.message:'Request failed. Please try again.');}
  finally{B(false);}
 }
 if(done)return <div className="auth-recovery" role="status">
  <p>{reset?'Your password has been updated.':'If an account exists for this email, a reset link has been sent.'}</p>
  <Link to="/login">Back to log in</Link>
 </div>;
 if(reset&&!token)return <div className="auth-recovery" role="alert">
  <p>This reset link is missing or invalid.</p><Link to="/forgot-password">Request a new link</Link>
 </div>;
 return <><form onSubmit={submit} noValidate>
  {reset?<>
   <FormField label="New password"><TextInput autoFocus type="password" autoComplete="new-password" value={password} onChange={e=>P(e.target.value)}/></FormField>
   <small>At least 10 characters</small>
   <FormField label="Confirm password"><TextInput type="password" autoComplete="new-password" value={confirm} onChange={e=>C(e.target.value)}/></FormField>
  </>:<FormField label="Email"><TextInput autoFocus type="email" autoComplete="email" value={email} onChange={e=>E(e.target.value)}/></FormField>}
  {error&&<p className="field-error" role="alert">{error}</p>}
  <ActionButton type="submit" disabled={busy}>{busy?'Please wait…':reset?'Reset password':'Send reset link'}</ActionButton>
 </form><Link to="/login">Back to log in</Link></>;
}
