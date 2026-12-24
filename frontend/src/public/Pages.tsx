import type {Client} from '../services/api';
import { type FormEvent } from "react";
import {
  ArrowUpRight,
  BookOpen,
  CheckCheck,
  Layers,
  Mail,
  Plus,
  ScanText,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import { Button, Roll } from "./Common";
import "./pages.css";

function Band() {
  return <div className="vg-band" aria-hidden="true" />;
}

// Original line studies for the three demo voices and the wide studio panel.
function Study({ variant }: { variant: number }) {
  const wide = variant === 3;
  return (
    <svg
      className="vgp-art"
      aria-hidden="true"
      viewBox={wide ? "0 0 900 420" : "0 0 320 220"}
      preserveAspectRatio="xMidYMid slice"
    >
      <g fill="none" stroke="currentColor">
        {Array.from({ length: wide ? 86 : 48 }, (_, i) => {
          if (variant === 0)
            return (
              <ellipse
                key={i}
                cx="160"
                cy="110"
                rx="134"
                ry="55"
                transform={`rotate(${i * 3.75} 160 110)`}
              />
            );
          if (variant === 1)
            return (
              <path
                key={i}
                d={`M${i * 6 - 20} 240 l120 -120 v-55 l100 -100`}
                strokeWidth="3.2"
              />
            );
          if (variant === 2)
            return (
              <rect
                key={i}
                x={25 + i * 2.8}
                y={-25 + i * 2.8}
                width={270 - i * 5.6}
                height={270 - i * 5.6}
                transform={`rotate(${i * 2.4} 160 110)`}
                strokeWidth="2.4"
              />
            );
          return (
            <path
              key={i}
              d={`M-20 ${135 + i * 4} C190 ${-180 + i * 6} 235 ${650 - i * 5} 465 ${300 - i * 3} S700 ${-125 + i * 6} 950 ${160 + i * 4}`}
              strokeWidth="1.8"
            />
          );
        })}
      </g>
    </svg>
  );
}

export function ClientsPage({signedIn,clients,loading,error,onRetry}:{signedIn:boolean;clients:Client[];loading:boolean;error:string;onRetry:()=>void}) {
 if(!signedIn)return <>
  <section className="vg-frame vgp-section vgp-center vgp-clients-guest">
   <small>BUILT FOR MULTI-CLIENT TEAMS</small><h1>Every client has a voice.<br/>Keep each one consistent.</h1>
   <p>Bring brand guides, draft reviews, and clear edit history into one calm workspace.</p>
   <div className="vg-actions"><Button to="/login">Sign in to view clients</Button><Button secondary to="/#features">Explore features</Button></div>
  </section>
  <Band/>
  <section className="vg-frame vgp-section vgp-grid vgp-guest-benefits" aria-label="How VoiceGuard helps client teams">
   <article><BookOpen size={22}/><h3>One guide per client</h3><p>Keep each client’s terminology, tone, and claims in its own workspace.</p></article>
   <article><ScanText size={22}/><h3>Clear review notes</h3><p>See what needs attention and the brand rule behind each suggestion.</p></article>
   <article><ShieldCheck size={22}/><h3>History you can revisit</h3><p>Keep review decisions and draft changes together for the team.</p></article>
  </section>
 </>;
  return (
    <>
      <section className="vg-frame vgp-section vgp-center">
        <h1>Client workspaces</h1>
      </section>
      <Band />
      <section
        className="vg-frame vgp-section"
        aria-label="Your client workspaces"
      >
        {loading?<div className="vgp-client-loading" aria-busy="true" role="status"><span/><span/><span/>Loading your client workspaces…</div>:error?<div className="vgp-client-error" role="alert"><p>Could not load your client workspaces.</p><button type="button" onClick={onRetry}>Retry</button><Button secondary to="/app/clients">Open workspace</Button></div>:clients.length===0?<div className="vgp-client-empty"><p>You haven’t added a client yet.</p><Button to="/app/clients">Create your first client</Button></div>:<div className="vgp-account-clients">{clients.map(client=><article key={client.id}><div className="vgp-account-client-identity"><span>{client.name.slice(0,1).toUpperCase()}</span><div><h3>{client.name}</h3><small>{client.industry}</small></div></div><span className={'vgp-account-status '+client.guide_status.toLowerCase()}>{client.guide_status}</span><span>{client.rules_count} rules</span><span>{client.chunks_count} sections</span><span>{client.score===undefined?'—':`${Math.round(client.score)} score`}</span><Button secondary to={'/clients/'+client.id}>Open workspace</Button></article>)}</div>}
      </section>
    </>
  );
}

function LiveStats(){return null;}
export function AboutPage() {
  const tools = [
    [BookOpen, "Brand guides", "Turn written standards into checks."],
    [ScanText, "Tone review", "Find phrases that sound out of place."],
    [CheckCheck, "Verified rewrites", "Check revised copy against the rules."],
    [Undo2, "Version history", "Compare changes and restore drafts."],
  ] as const;
  const principles = [
    [
      Layers,
      "Keep clients separate",
      "Select a client before reviewing a draft. VoiceGuard looks for relevant guidance inside that client’s workspace.",
    ],
    [
      ShieldCheck,
      "Show the source",
      "Read the guide excerpt beside a suggestion so you can judge whether it fits the sentence.",
    ],
    [
      Undo2,
      "Leave the writer in control",
      "Edit a suggested fix, accept it as written or dismiss it. You decide what reaches your reader.",
    ],
  ] as const;
  return (
    <>
      <section className="vg-frame vgp-section">
        <div className="vgp-intro">
          <h1>
            One writing team,
            <br /> many brand voices
          </h1>
          <p>
            VoiceGuard helps writers switch between clients. It brings the right
            guide into the editor so the team can spend more time on the
            message.
          </p>
        </div>
        <Study variant={3} />
        <div className="vgp-four">
          {tools.map(([Icon, name, copy]) => (
            <div key={name}>
              <h3>
                <Icon size={18} />
                {name}
              </h3>
              <p>{copy}</p>
            </div>
          ))}
        </div>
      </section>
      <Band />
      <section
        className="vg-frame vgp-section vgp-stats"
        aria-label="Workspace statistics"
      >
        <LiveStats />
      </section>
      <Band />
      <section className="vg-frame vgp-section">
        <h2>What guides a review?</h2>
        <div className="vgp-grid vgp-principles">
          {principles.map(([Icon, title, description]) => (
            <article className="vgp-tile" key={title}>
              <Icon size={48} />
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>
      <Band />
      <section className="vg-frame vgp-section vgp-split">
        <div><h2>See a rule in context</h2><p>Open a client workspace to inspect its guide and review drafts against its rules.</p><Button to="/app/clients" secondary>Explore workspaces</Button></div>
      </section>
    </>
  );
}

const email = import.meta.env.VITE_CONTACT_EMAIL || "";
function prepareEmail(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  const body = ["Name", "Email", "Phone", "Company", "Message"]
    .filter((key) => data.get(key))
    .map((key) => key + ": " + data.get(key))
    .join("\r\n");
  window.location.href =
    "mailto:" +
    email +
    "?subject=VoiceGuard%20enquiry&body=" +
    encodeURIComponent(body);
}

export function ContactPage() {
  const questions = [
    [
      "Can I try a review first?",
      "Yes. Open a client workspace and choose an existing draft to review.",
    ],
    [
      "Which guide format should I use?",
      "Start with Markdown. Separate tone, naming and length rules under clear headings.",
    ],
    [
      "Can I compare earlier drafts?",
      "Open a saved draft in its workspace and use version history to compare edits.",
    ],
    [
      "Does this form send a message?",
      "When a contact address is configured, the form opens a draft in your email app.",
    ],
  ];
  return (
    <>
      <section className="vg-frame vgp-section vgp-center">
        <h1>Get in touch with VoiceGuard</h1>
      </section>
      <Band />
      <section className="vg-frame vgp-section vgp-split">
        {email?<form className="vgp-form" onSubmit={prepareEmail}>
          {["Name", "Email", "Phone", "Company"].map((field, i) => (
            <label key={field}>
              {field}
              {i > 1 ? " (optional)" : ""}
              <input
                type={["text", "email", "tel", "text"][i]}
                name={field}
                autoComplete={["name", "email", "tel", "organization"][i]}
                required={i < 2}
              />
            </label>
          ))}
          <label>
            Message
            <textarea
              name="Message"
              rows={5}
              required
              placeholder="Tell us about your writing workflow"
            />
          </label>
          <button className="vg-button" type="submit">
            <Roll>Prepare email draft</Roll>
            <ArrowUpRight size={16} />
          </button>
        </form>:<p>Contact information has not been configured.</p>}
        <aside className="vgp-aside">
          <p>
            Tell us how many brands you write for and where reviews take the
            most time. A sample rule is a useful starting point.
          </p>
          {email&&<div>
            <Mail size={17} /> {email}
          </div>}
        </aside>
      </section>
      <Band />
      <section className="vg-frame vgp-section vgp-split vgp-faq">
        <div>
          <h2>Questions about VoiceGuard</h2>
          <p>Start with the basics.</p>
        </div>
        <div>
          {questions.map(([q, a], i) => (
            <details key={q} open={i === 0}>
              <summary>
                {q}
                <Plus size={18} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}

export function NotFoundPage() {
  return (
    <section className="vg-frame vgp-section vgp-center vgp-missing">
      <span>404</span>
      <h1>Page not found</h1>
      <p>The link may be out of date or the page may have moved.</p>
      <Button to="/">Back home</Button>
    </section>
  );
}
