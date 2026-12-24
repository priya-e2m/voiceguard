import {type Client} from '../services/api';
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  FileText,
  Hash,
  Layers,
  Plus,
  ShieldCheck,
  Sparkles,
  Type,
} from "lucide-react";
import { Button } from "./Common";
import "./sections.css";

export function RevealText({ children }: { children: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const target = ref.current!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const paint = () => {
      frame = 0;
      const top = target.getBoundingClientRect().top;
      const fraction = reduce.matches
        ? 1
        : Math.max(
            0,
            (window.innerHeight * 0.94 - top) / (window.innerHeight * 0.42),
          );
      const words = target.querySelectorAll("span");
      words.forEach((word, i) => {
        word.style.opacity = String(
          0.65 +
            0.35 *
              Math.min(1, Math.max(0, fraction * (words.length + 3) - i) / 3),
        );
      });
    };
    const update = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    paint();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    reduce.addEventListener("change", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      reduce.removeEventListener("change", update);
    };
  }, []);
  return (
    <p ref={ref} className="vgs-manifesto">
      {children.split(" ").map((word, i) => (
        <span key={i}>{word} </span>
      ))}
    </p>
  );
}

export function StatBlock({ value, label }: { value: string; label: string }) {
  return (
    <div className="vgs-stat">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function ListRow({client}:{client:Client}) {
 return <Link className="vgs-client" to={'/clients/'+client.id}><span>{new Date(client.created_at).getFullYear()}</span><strong>{client.name}</strong><span>{client.industry}</span><ArrowUpRight size={24}/></Link>;
}
type Item={title:string;tags?:string[];content:ReactNode};
export function Accordion({
  items,
  numbered = false,
}: {
  items: Item[];
  numbered?: boolean;
}) {
  const [open, setOpen] = useState(numbered ? 0 : -1);
  const id = useId();
  return (
    <div className="vgs-stack">
      {items.map(({ title, tags, content }, i) => {
        const expanded = i === open;
        const panel = id + "-panel-" + i;
        return (
          <div key={title} className="vgs-item">
            <h3>
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={panel}
                onClick={() => setOpen(expanded ? -1 : i)}
              >
                {numbered && <small>0{i + 1}</small>}
                <span>
                  {title}
                  {tags && (
                    <span className="vgs-tags">
                      {tags.map((tag) => (
                        <span key={tag}>{tag}</span>
                      ))}
                    </span>
                  )}
                </span>
                <Plus size={21} strokeWidth={1.4} aria-hidden="true" />
              </button>
            </h3>
            <div className="vgs-fold" id={panel} aria-hidden={!expanded}>
              <div>{content}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Diagram({ index }: { index: number }) {
  const nodes = [FileText, Layers, Type, Hash];
  if (!index)
    return (
      <div className="vgs-graph" aria-hidden="true">
        <svg
          width="100%"
          height="100%"
          viewBox="0 0 400 240"
          preserveAspectRatio="none"
          fill="none"
        >
          {["#ca6c6c", "#60a289", "#6997de", "#707070"].map((stroke, i) => (
            <path
              key={i}
              stroke={stroke}
              strokeDasharray="2 3"
              d={`M 160 ${36 + i * 56} C 260 ${36 + i * 56} 245 120 340 120`}
            />
          ))}
        </svg>
        {nodes.map((Icon, i) => (
          <span key={i}>
            <Icon size={16} />
            {
              [
                "Brand guide.md",
                "Voice & tone",
                "Product names",
                "Character limits",
              ][i]
            }
          </span>
        ))}
        <i>
          <ShieldCheck size={30} strokeWidth={1.5} />
        </i>
      </div>
    );
  const example = [
    null,
    ["Product spelling", "Product name in draft", "Product name from guide", "Name checked"],
    [
      "Sales language",
      "Buy now before it’s gone!",
      "Explore the collection.",
      "Tone adjusted",
    ],
    [
      "Original draft",
      "Original promotional wording",
      "Revised wording",
      "Hard rules checked",
    ],
  ][index]!;
  return (
    <div className="vgs-paper" aria-hidden="true">
      <div>
        <Type size={14} /> {example[0]}
      </div>
      <s>{example[1]}</s>
      <div>
        <Sparkles size={14} /> Suggested edit
      </div>
      <ins>{example[2]}</ins>
      <small>
        <Check size={14} /> {example[3]}
      </small>
    </div>
  );
}

const capabilities = [
  {
    title: "Brand guide ingestion",
    tags: ["Markdown", "Chunking", "Embeddings", "Rule extraction"],
    heading: "Give your guide a working role",
    text: "Upload a Markdown guide to a client workspace. VoiceGuard divides it into sections, indexes them for search and extracts the rules a draft needs to follow.",
  },
  {
    title: "Hard rule checks",
    tags: ["Banned words", "Product names", "Length limits"],
    heading: "Catch the details readers notice",
    text: "Find the exact spelling, phrase or extra character that breaks a rule. Review the highlighted text beside the original instruction.",
  },
  {
    title: "AI tone review",
    tags: ["Tone", "Claims", "Sales language"],
    heading: "See how a line might sound",
    text: "Compare the draft with relevant passages from the selected guide. Check a claim or a pushy call to action, then edit the suggestion in your own words.",
  },
  {
    title: "Verified rewrite",
    tags: ["Rewrite", "Re-check", "Score"],
    heading: "Check the revision before it goes out",
    text: "Compare both versions side by side. See the new score and any remaining issues after the rewrite goes through another review.",
  },
];

const questions = [
  [
    "Can I manage several clients?",
    "Yes. Choose a client workspace to open its drafts, guide and rules. Reviews use the selected client’s guide.",
  ],
  [
    "What should I put in a brand guide?",
    "Start with approved spellings, phrases to avoid and length limits. Add examples of the tone you want under clear Markdown headings.",
  ],
  [
    "How does the workspace work?",
    "Workspace data is stored in PostgreSQL and shared through the API.",
  ],
  [
    "Can I keep my original wording?",
    "Yes. You can dismiss a suggestion, edit the proposed fix or keep your draft when you preview a rewrite.",
  ],
  [
    "Does a rewrite replace my draft automatically?",
    "No. Preview the changes and review the checks first. You decide whether to apply the new version.",
  ],
];

export function Sections({signedIn,clients,loading,error,onRetry}:{signedIn:boolean;clients:Client[];loading:boolean;error:string;onRetry:()=>void}) {
  return (
    <div className="vgs-sections">
      <section className="vg-frame vgs-block" id="clients">
        <div className="vgs-head">
          <h2>Clients</h2>
          <Button secondary to={signedIn?'/app/clients':'/login'}>
            {signedIn?'Manage clients':'Sign in'}
          </Button>
        </div>
        {!signedIn ? <div className="vgs-clients-guest">
          <div><strong>Your client voices, all in one place.</strong><p>Keep every brand guide and draft review organized in its own workspace.</p></div>
          <Button to="/login">Sign in to see your clients</Button>
        </div> : loading ? <div className="vgs-clients-loading" role="status" aria-busy="true"><span/><span/><span/>Loading client workspaces…</div> : error ? <div className="vgs-clients-empty" role="alert"><p>Could not load your clients.</p><button type="button" onClick={onRetry}>Retry</button></div> : clients.length===0 ? <div className="vgs-clients-empty"><p>You haven’t added a client yet.</p><Button to="/app/clients">Create your first client</Button></div> : clients.map((client) => (
          <ListRow key={client.id} client={client}/>
        ))}
      </section>
      <div className="vg-band" />
      <section className="vg-frame vgs-block" id="features">
        <h2>Capabilities</h2>
        <Accordion
          numbered
          items={capabilities.map(({ title, tags, heading, text }, index) => ({
            title,
            tags,
            content: (
              <div className="vgs-detail">
                <div className="vgs-art">
                  <Diagram index={index} />
                </div>
                <div className="vgs-description">
                  <h4>{heading}</h4>
                  <p>{text}</p>
                </div>
              </div>
            ),
          }))}
        />
      </section>
      <div className="vg-band" />
      <section className="vg-frame vgs-block" id="faq">
        <h2>Frequently asked questions</h2>
        <Accordion
          items={questions.map(([title, text]) => ({
            title,
            content: <p>{text}</p>,
          }))}
        />
      </section>
    </div>
  );
}

