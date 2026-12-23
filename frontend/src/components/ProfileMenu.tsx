import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {ChevronUp,LogOut,UserRound} from 'lucide-react';

export function ProfileMenu({user,onLogout}:{user:{name:string;email:string};onLogout:()=>void}){
 const [open,setOpen]=useState(false);
 const root=useRef<HTMLDivElement>(null);
 const trigger=useRef<HTMLButtonElement>(null);
 const initials=user.name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(n=>n[0]).join('').toUpperCase()||'?';
 useEffect(()=>{
  if(!open)return;
  function outside(e:PointerEvent){if(!root.current?.contains(e.target as Node))setOpen(false);}
  function escape(e:KeyboardEvent){if(e.key==='Escape'){setOpen(false);trigger.current?.focus();}}
  document.addEventListener('pointerdown',outside);
  document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
 },[open]);
 return <div className="profile-menu" ref={root}>
  {open&&<div className="profile-popover" id="profile-options">
   <div className="profile-identity"><strong>{user.name}</strong><span>{user.email}</span></div>
   <Link to="/account" onClick={()=>setOpen(false)}><UserRound size={16}/> Account</Link>
   <button onClick={()=>{setOpen(false);onLogout();}}><LogOut size={16}/> Log out</button>
  </div>}
  <button ref={trigger} className="profile-trigger" aria-label={'Profile menu for '+user.name}
   aria-expanded={open} aria-controls={open?'profile-options':undefined} onClick={()=>setOpen(v=>!v)}>
   <span className="mini-avatar">{initials}</span>
   <span className="profile-name">{user.name}<small>{user.email}</small></span>
   <ChevronUp size={15} className={open?'profile-chevron open':'profile-chevron'}/>
  </button>
 </div>;
}
