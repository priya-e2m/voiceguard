import {useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {z} from 'zod';
import {UserRound,KeyRound,Database,Trash2} from 'lucide-react';
import {auth,authRequest,changed,supabase} from '../auth/provider';
import {ActionButton} from '../public/Common';
import {FormField,TextInput} from '../components/FormControls';
import './account.css';

export function AccountPage({user}:{user:{name:string;email:string}}){
 const nav=useNavigate();
 const [error,E]=useState(''),[notice,N]=useState(''),[busy,B]=useState(false),[confirm,C]=useState(''),[deleting,D]=useState(false);
 async function run(fn:()=>Promise<void>){
  B(true);E('');N('');try{await fn();}catch(e){E(String(e instanceof Error?e.message:e));}finally{B(false);}
 }
 function download(data:unknown){
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='voiceguard-data.json';a.click();URL.revokeObjectURL(url);
 }
 return <section className="account-page">
   <div className="account-heading"><div className="settings-eyebrow">Workspace</div><h1>Account</h1><p>Manage your profile, security and workspace data.</p></div>
   {error&&<p className="account-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
   <section className="account-section"><div className="account-section-title"><UserRound size={18}/><div><h2>Profile</h2><p>{user.email}</p></div></div>
   <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void run(async()=>{
    const {error}=await supabase.auth.updateUser({data:{name:String(f.get('name'))}});
    if(error)throw Error(error.message);
    N('Profile updated');changed();
   });}}>
    <FormField label="Name"><TextInput name="name" defaultValue={user.name} required/></FormField>
    <ActionButton type="submit" disabled={busy}>Save name</ActionButton>
   </form>
   </section>
   <section className="account-section"><div className="account-section-title"><KeyRound size={18}/><div><h2>Password</h2><p>Update your account password.</p></div></div>
   <form onSubmit={e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);void run(async()=>{
    await auth.changePassword(String(f.get('current')),String(f.get('next')));form.reset();N('Password changed');
   });}}>
    <FormField label="Current password"><TextInput name="current" type="password" autoComplete="current-password" required/></FormField>
    <FormField label="New password"><TextInput name="next" type="password" autoComplete="new-password" minLength={10} required/></FormField>
    <ActionButton type="submit" disabled={busy}>Change password</ActionButton>
   </form>
   </section>
   <section className="account-section"><div className="account-section-title"><Database size={18}/><div><h2>Workspace data</h2><p>Download or restore a JSON backup.</p></div></div>
   <div className="account-actions">
    <button onClick={()=>void run(async()=>download(await authRequest('/settings/export')))}>Export my data</button>
    <label className="account-upload">Import JSON <input type="file" accept=".json,application/json" onChange={e=>{
     const file=e.target.files?.[0];if(file)void run(async()=>{
      const data=z.object({clients:z.array(z.record(z.string(),z.unknown()))}).parse(JSON.parse(await file.text()));
      await authRequest('/settings/import','POST',data);N('Import complete');
     });e.target.value='';
    }}/></label>
   </div>
   </section>
   <section className="account-section"><div className="account-section-title"><Trash2 size={18}/><div><h2>Delete account</h2><p>Deleting your account permanently removes your clients and their data.</p></div></div>
   {deleting?<div className="account-actions"><label>Type DELETE <input value={confirm} onChange={e=>C(e.target.value)}/></label>
    <button disabled={confirm!=='DELETE'||busy} onClick={()=>void run(async()=>{await auth.deleteAccount();nav('/',{replace:true});})}>Delete permanently</button>
    <button onClick={()=>{D(false);C('');}}>Cancel</button></div>:<button onClick={()=>D(true)}>Delete my account</button>}
   </section>
  </section>;
}
