import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, Menu, X, Sun, Moon } from 'lucide-react'

export function Mark() {
  return <svg viewBox="0 0 36 32" width="32" height="29" fill="currentColor" aria-hidden="true">
    <path d="M0 4h8l8 16-4 8zm11 0h8l2 4-4 8zm4 25L27 4h8L23 29z"/>
  </svg>
}

export function Roll({children}:{children: ReactNode}) {
  return <span className="vg-roll"><span>{children}</span><span aria-hidden="true">{children}</span></span>
}
export function Button({to, secondary, children}:{to:string;secondary?:boolean;children:ReactNode}) {
  const cls='vg-button'+(secondary?' vg-outline':'')
  const content=<><Roll>{children}</Roll>{secondary && <ArrowUpRight size={15}/>}</>
  return /^(https?:|mailto:)/.test(to) ? <a className={cls} href={to}>{content}</a> : <Link className={cls} to={to}>{content}</Link>
}

export function Clock(){
  const [now,setNow]=useState(()=>new Date())
  useEffect(()=>{const id=setInterval(()=>setNow(new Date()),1000);return ()=>clearInterval(id)},[])
  return <time dateTime={now.toISOString()}>{now.toLocaleTimeString('en-US')}</time>
}

export function Nav({signedIn=false,onLogout}:{signedIn?:boolean;onLogout?:()=>void}){
  const [open,setOpen]=useState(false)
  const location=useLocation()
  useEffect(()=>{setOpen(false)},[location])
  const goHome=(event:MouseEvent<HTMLAnchorElement>)=>{
    if(location.pathname==='/'&&!location.hash){event.preventDefault();window.scrollTo({top:0,behavior:'smooth'});}
  }
  return <nav className="vg-nav vg-frame" aria-label="Main" onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
    <Link to="/" className="vg-logo" onClick={goHome}><Mark/>VoiceGuard</Link>
    <button type="button" className="vg-menu" aria-expanded={open} aria-controls="vg-links" aria-label="Menu" onClick={()=>setOpen(!open)}>{open?<X/>:<Menu/>}</button>
    <div id="vg-links" className={open?'vg-links is-open':'vg-links'}>
      <Link to="/" onClick={goHome}>Home</Link><Link to="/#features">Features</Link><Link to="/contact">Contact</Link>
      <Button to={signedIn?'/app/clients':'/login'}>{signedIn?'Open workspace':'Open app'}</Button>
      {signedIn&&<><Link to="/settings">Manage clients</Link><button type="button" onClick={onLogout}>Log out</button></>}
    </div>
  </nav>
}

export function ActionButton({children,disabled,type='button'}:{children:ReactNode;disabled?:boolean;type?:'button'|'submit'}){
  return <button type={type} className="vg-button" disabled={disabled}><Roll>{children}</Roll></button>
}

export function ThemeToggle(){
 const [dark,setDark]=useState(()=>localStorage.getItem('vg-dark')===null?window.matchMedia('(prefers-color-scheme: dark)').matches:localStorage.getItem('vg-dark')==='true');
 return <button type="button" aria-label="Toggle dark mode" aria-pressed={dark} onClick={()=>{
  const next=!dark;setDark(next);localStorage.setItem('vg-dark',String(next));
  document.documentElement.classList.toggle('dark',next);
 }}>{dark?<Sun size={18}/>:<Moon size={18}/>}</button>;
}
export function Marquee(){
  return <div className="vg-marquee" aria-hidden="true">{[0,1].map(n=><div key={n}>{[0,1,2,3].map(i=><span key={i}><Mark/>VOICEGUARD®</span>)}</div>)}</div>
}
export function Footer(){
  return <footer className="vg-frame vg-footer">
    <div className="vg-last"><h2>Ready to keep every client on brand?</h2><Button to="/review">Open app</Button></div>
    <div className="vg-footlinks">
      <Link className="vg-logo" to="/"><Mark/>VoiceGuard</Link>
      <div><b>Pages</b><Link to="/" onClick={event=>{if(location.pathname==='/'&&!location.hash){event.preventDefault();window.scrollTo({top:0,behavior:'smooth'});}}}>Home</Link><Link to="/clients">Clients</Link><Link to="/about">About</Link><Link to="/contact">Contact</Link></div>
      <div><b>Sections</b><Link to="/#features">Features</Link><Link to="/#faq">FAQ</Link></div>
      <div><b>Socials</b><a href={'https://www.linkedin.com/sharing/share-offsite/?url='+encodeURIComponent(location.origin)}>Share on LinkedIn ↗</a><a href={'https://twitter.com/intent/tweet?text='+encodeURIComponent('VoiceGuard — Every word, on brand. '+location.origin)}>Share on X ↗</a></div>
    </div><Marquee/>
  </footer>
}
