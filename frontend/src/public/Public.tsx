import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Button, Clock, Footer, Nav } from './Common'
import './public.css'
import { Sections } from './Sections'
import { AboutPage, ClientsPage, ContactPage, NotFoundPage } from './Pages'

function Home({signedIn}:{signedIn:boolean}){
  return <>
    <section className="vg-frame vg-hero">
      <h1><span>VOICEGUARD®</span><br/>{['Every','word,','on brand.'].map((word,i)=><span key={word} style={{animationDelay:i*50+'ms'}}>{word}{i<2?' ':''}</span>)}</h1>
      <p>VoiceGuard checks your drafts against each client’s brand guide and suggests edits for tone, terminology, and claims.</p>
      <div className="vg-actions">
        {signedIn ? <><Button to="/app/clients">Open workspace</Button><Button secondary to="/review">Review a draft</Button></> : <><Button to="/review">Start reviewing</Button><Button secondary to="/#features">Explore features</Button></>}
      </div>
    </section>
    <div className="vg-band"/>
    <div className="vg-meta vg-frame"><span>Brand content reviewer</span><span>Remote-first</span><Clock/></div>
    <div className="vg-band"/>
    <Sections/>
  </>
}

export function Public({signedIn=false,onLogout}:{signedIn?:boolean;onLogout?:()=>void}){
  const {pathname,hash,key}=useLocation()
  useEffect(()=>{
    document.title='VoiceGuard — Brand voice, protected';
    const id=requestAnimationFrame(()=>{
      if(hash) document.getElementById(hash.slice(1))?.scrollIntoView()
      else window.scrollTo(0,0)
    })
    return ()=>cancelAnimationFrame(id)
  },[key,hash])
  const Page=({'/clients':ClientsPage,'/about':AboutPage,'/contact':ContactPage} as Record<string,()=>React.ReactNode>)[pathname]??NotFoundPage
  return <div className="vg-public">
    <Nav signedIn={signedIn} onLogout={onLogout}/><div className="vg-band"/><main key={pathname}>{pathname==='/'?<Home signedIn={signedIn}/>:<Page/>}</main>
    <div className="vg-band"/><Footer/>
  </div>
}

export function PublicInfo({page,signedIn,onLogout}:{page:string;signedIn:boolean;onLogout:()=>void}){
 const privacy=page==='/privacy';
 useEffect(()=>{document.title=(privacy?'Privacy':'Terms')+' - VoiceGuard';},[privacy]);
 return <div className="vg-public"><Nav signedIn={signedIn} onLogout={onLogout}/><div className="vg-band"/>
  <main className="vg-frame vg-hero"><h1>{privacy?'Privacy':'Terms'}</h1>
   <p>{privacy?'VoiceGuard stores account and workspace data on the server. Your clients and their data are scoped to your account. Guide and draft content may be sent to the configured Gemini service for review.':'Use VoiceGuard to review content you have permission to process. Review suggested edits before applying them. You can export or delete your workspace data in Account.'}</p>
   <Button secondary to="/">Back to home</Button>
  </main><div className="vg-band"/><Footer/></div>;
}



