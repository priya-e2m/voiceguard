import {auth,type User} from './auth/provider';
import {AuthPage} from './auth/AuthPage';
import {Toast} from './components/Toast';
import {SettingsPage} from './settings/SettingsPage';
import {AccountPage} from './account/AccountPage';
import {ProfileMenu} from './components/ProfileMenu';
import './auth/auth.css';
import {startLive,useRevision} from './services/live';
import {WorkspaceSetup,EmptyWorkspace} from './components/WorkspaceSetup';
import React from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Link,
  Route,
  Routes,
  useParams,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock3,
  Feather,
  FileText,
  History,
  PenTool,
  Plus,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  Search,
  Undo2,
  Redo2,
  Sun,
  Moon,
  Copy,
  Upload,
  AlertTriangle,
  CheckCircle2,
  PanelRight,
  SlidersHorizontal,
  Eye,
  Heart,
  Keyboard,
  Download,
} from "lucide-react";
import {
  type Rule,
  RateLimitError,
  type Client,
  type Review,
  type Suggestion,
  type RewriteResult,
  api,
} from "./services/api";
import "./style.css";
import "./tokens.css";
import "./app-theme.css";
import "./editor.css";
import "./workspace.css";
import { Public, PublicInfo } from "./public/Public";
import { Mark, Roll } from "./public/Common";
import { Navigate } from "react-router-dom";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { DiffView, downloadText } from "./components/DiffView";
import {
  createSuggestionEngine,
  reduceSuggestionEngine,
  type SuggestionEngineState,
} from "./lib/suggestionEngine";
import { brandScore, scoreBreakdown } from "./lib/score";
import { ClientSidebarTree } from "./components/ClientSidebarTree";
import { ClientWorkspaceView } from "./components/ClientWorkspaceView";
import { DraftWorkspaceView } from "./components/DraftWorkspaceView";
import { AuthPageSkeleton, ClientsGridSkeleton, HistoryTableSkeleton } from "./components/loading/Skeletons";
import { useSkeletonLoading } from "./components/loading/useSkeletonLoading";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "./lib/queryKeys";
import { UserQueryProvider, useQueryUserId } from "./lib/queryProvider";
import { OfflineBanner } from "./components/OfflineBanner";
import { TopProgressBar } from "./components/TopProgressBar";
import { setLoadingSource } from "./lib/loadingBar";
import geistLatinFont from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import spaceGroteskLatinFont from "@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2?url";

for (const href of [geistLatinFont, spaceGroteskLatinFont]) {
  if (document.querySelector(`link[rel="preload"][href="${href}"]`)) continue;
  const preload = document.createElement("link");
  preload.rel = "preload";
  preload.as = "font";
  preload.type = "font/woff2";
  preload.crossOrigin = "anonymous";
  preload.href = href;
  document.head.append(preload);
}
type Snap = { text: string; items: Suggestion[] };
function HighlightedDraft({
  text,
  items,
  onSelect,
}: {
  text: string;
  items: Suggestion[];
  onSelect: (id: string) => void;
}) {
  const ranges = items
    .filter((x) => x.status === "pending" || x.status === "accepted")
    .filter((x) => x.start_offset >= 0 && x.end_offset <= text.length)
    .sort((a, b) => a.start_offset - b.start_offset);
  const out: React.ReactNode[] = [];
  let pos = 0;
  ranges.forEach((s) => {
    if (s.start_offset < pos) return;
    if (s.start_offset > pos) out.push(text.slice(pos, s.start_offset));
    out.push(
      <mark
        key={s.id}
        tabIndex={0}
        title={`${s.rule_quote}\n${s.explanation}\nSuggested: ${s.suggested_fix}`}
        className={`${s.status === "accepted" ? "accepted-mark" : s.source === "ai" ? "ai-mark" : "code-mark"} sev-${s.severity || "medium"}`}
        onClick={() => onSelect(s.id)}
      >
        {text.slice(s.start_offset, s.end_offset)}
      </mark>,
    );
    pos = s.end_offset;
  });
  out.push(text.slice(pos));
  return (
    <div className="highlighted" aria-label="Reviewed draft">
      {out}
    </div>
  );
}
function RuleTester({ rule }: { rule: Rule }) {
  const [text, setText] = React.useState("");
  let matched = false;
  try {
    matched = new RegExp(rule.pattern, "i").test(text);
  } catch {
    matched = text.toLowerCase().includes(rule.pattern.toLowerCase());
  }
  return (
    <div className="ruleline">
      <b>{rule.rule_type}</b>
      <span>{rule.pattern}</span>
      <span>→ {rule.replacement}</span>
      <blockquote>{rule.original_quote}</blockquote>
      <input
        placeholder="Test this rule"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <span className={matched ? "rule-match" : "rule-no-match"}>
        {matched ? "Match found" : "No match"}
      </span>
    </div>
  );
}
function App({user}:{user:User}) {
  const [page, setPage] = React.useState("review");
  const [selectedHistory, setSelectedHistory] = React.useState<Review | null>(
    null,
  );
  const loadedHistoryRoute = React.useRef<string | null>(null);
  const revision=useRevision();
  const queryUserId=useQueryUserId();
  const queryClient=useQueryClient();
  const fetchedClients=React.useRef<Client[]>([]);
  const clientsQuery=useQuery({
    queryKey:queryKeys.clients(queryUserId),
    queryFn:async()=>{
      const rows=await api.clients();
      fetchedClients.current=rows;
      return rows.map(({id,name,industry,created_at,guide_status,rules_count,chunks_count,max_length,score})=>
        ({id,name,industry,created_at,guide_status,rules_count,chunks_count,max_length,score}));
    },
    staleTime:30_000,
    refetchOnMount:'always',
    meta:{persist:true},
  });
  const [clients, setClients] = React.useState<Client[]>([]);
  const [clientsLoaded,setClientsLoaded]=React.useState(false);
  const [clientError,setClientError]=React.useState('');
  const [clientRetry,setClientRetry]=React.useState(0);
  const {showSkeleton:showClientsSkeleton,timedOut:clientsTimedOut}=useSkeletonLoading(!clientsLoaded && clients.length===0);
  const [rules, setRules] = React.useState<Rule[]>([]);
  const historyQuery=useQuery({
    queryKey:queryKeys.history(queryUserId),
    queryFn:()=>api.reviews(),
    staleTime:30_000,
    // Review text and suggestions remain in memory only.
    meta:{persist:false},
  });
  const history=historyQuery.data??[];
  const {showSkeleton:showHistorySkeleton,timedOut:historyTimedOut}=useSkeletonLoading(historyQuery.isLoading);
  const [otherReview,setOtherReview]=React.useState<Review|null>(null);
  React.useEffect(()=>{if(revision>0)void queryClient.invalidateQueries({queryKey:queryKeys.history(queryUserId)});},[queryClient,queryUserId,revision]);
  React.useEffect(()=>{
    if(revision>0)void queryClient.invalidateQueries({queryKey:queryKeys.clients(queryUserId)});
  },[revision,queryClient,queryUserId]);
  React.useEffect(()=>{
    if(clientsQuery.dataUpdatedAt&&clientsQuery.data){
      const list=fetchedClients.current.length?fetchedClients.current:clientsQuery.data.map(c=>({...c,brand_voice:''}));
      setClients(list as Client[]);
      setClientsLoaded(true);
      setClientError('');
      setClient(prev=>list.some(c=>c.id===prev)?prev:'');
    }else if(clientsQuery.isError&&!clientsQuery.data){
      setClientsLoaded(true);
      setClientError(clientsQuery.error instanceof Error?clientsQuery.error.message:'Could not load clients');
    }
  },[clientsQuery.data,clientsQuery.dataUpdatedAt,clientsQuery.error,clientsQuery.isError]);
  React.useEffect(()=>{
    if(clientRetry>0)void clientsQuery.refetch();
  },[clientRetry]);
  const [client,setClient]=React.useState("");
  const [draft,setDraft]=React.useState("");
  const [availableDrafts,setAvailableDrafts]=React.useState<import('./types/api').Draft[]>([]);
  React.useEffect(()=>{if(!client){setAvailableDrafts([]);return;}let live=true;api.drafts(client,false).then(d=>{if(live)setAvailableDrafts(d)}).catch(()=>{});return()=>{live=false}},[client,revision]);
  const [review, setReview] = React.useState<Review | null>(null);
  const [rewriteResult, setRewriteResult] =
    React.useState<RewriteResult | null>(null);
  const [compareRewriteResult, setCompareRewriteResult] =
    React.useState<RewriteResult | null>(null);
  const [rewriteLoading, setRewriteLoading] = React.useState(false);
  const [rewriteStep, setRewriteStep] = React.useState(0);
  const [rewriteTab, setRewriteTab] = React.useState<
    "Rewritten" | "Diff" | "Changes"
  >("Rewritten");
  const [engine, setEngine] =
    React.useState<SuggestionEngineState<Suggestion> | null>(null);
  const [undo, setUndo] = React.useState<Snap[]>([]);
  const [redo, setRedo] = React.useState<Snap[]>([]);
  const [query, setQuery] = React.useState("");
  const [clientQuery, setClientQuery] = React.useState("");
  const [clientSort, setClientSort] = React.useState("Name");
  const [historyClient, setHistoryClient] = React.useState("All clients");
  const [historyStatus, setHistoryStatus] = React.useState("All statuses");
  const [srcFilter, setSrcFilter] = React.useState("All");
  const [statusFilter, setStatusFilter] = React.useState("All");
  const [sort, setSort] = React.useState("Position in text");
  const [toast, setToast] = React.useState("");
  const [modal, setModal] = React.useState(false);
  const [guide, setGuide] = React.useState(false);
  const [compare, setCompare] = React.useState(false);
  const [secondClient, setSecondClient] = React.useState("");
  const [preview, setPreview] = React.useState("With accepted changes");
  const [dark, setDark] = React.useState(
    localStorage.getItem("vg-dark")===null?window.matchMedia('(prefers-color-scheme: dark)').matches:localStorage.getItem("vg-dark")==="true",
  );
  const [recovered, setRecovered] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const [shortcuts, setShortcuts] = React.useState(false);
  const [focusId, setFocusId] = React.useState("");
  const [activeDraftId, setActiveDraftId] = React.useState<string | null>(null);
  const [rateLimitSec, setRateLimitSec] = React.useState(0);
  React.useEffect(()=>{
    const onLimit=(event:Event)=>{
      const seconds=(event as CustomEvent<number>).detail;
      setRateLimitSec(seconds);
      setToast(`Too many requests, try again in ${seconds} seconds`);
    };
    window.addEventListener('vg-rate-limit',onLimit);
    return()=>window.removeEventListener('vg-rate-limit',onLimit);
  },[]);
  const [guideStep, setGuideStep] = React.useState<
    "idle" | "uploading" | "extracting" | "embedding" | "ready" | "failed"
  >("idle");
  React.useEffect(() => {
    if (rateLimitSec <= 0) return;
    const t = setTimeout(
      () => setRateLimitSec((s) => Math.max(0, s - 1)),
      1000,
    );
    return () => clearTimeout(t);
  }, [rateLimitSec]);
  const loc = useLocation(),
    navigate = useNavigate();
  const knownClients=React.useRef<Set<string>>(new Set());
  React.useEffect(()=>{
    if(!clientsLoaded)return;
    const next=new Set(clients.map(c=>c.id));
    const id=loc.pathname.match(/^\/clients\/([^/]+)/)?.[1];
    if(id&&knownClients.current.has(id)&&!next.has(id))navigate('/app/clients',{replace:true});
    knownClients.current=next;
  },[clients,clientsLoaded,loc.pathname,navigate]);
  React.useEffect(() => {
    const p = loc.pathname;
    if (!p.startsWith("/history/")) loadedHistoryRoute.current = null;
    const draftMatch = p.match(/^\/clients\/([^/]+)\/drafts\/([^/]+)$/);
    const clientMatch = p.match(/^\/clients\/([^/]+)$/);
    if (draftMatch) {
      setClient(draftMatch[1]);
      setActiveDraftId(draftMatch[2]);
      setPage("draftWorkspace");
    } else if (p.startsWith("/clients/") && p.endsWith("/guide")) {
      const cid = p.split("/")[2];
      if (cid) setClient(cid);
      setPage("guide");
    } else if (clientMatch) {
      setClient(clientMatch[1]);
      setActiveDraftId(null);
      setPage("clientWorkspace");
    } else if (p.startsWith("/history/")) {
      const id = decodeURIComponent(p.slice("/history/".length));
      const found = history.find((h) => h.id === id);
      if (found) {
        if (loadedHistoryRoute.current !== id) {
          loadedHistoryRoute.current = id;
          setSelectedHistory(found);
          const currentDraft = found.final_draft || found.original_draft;
          setDraft(currentDraft);
          setReview(found);
          setEngine(createSuggestionEngine(currentDraft, found.suggestions));
          setUndo([]);
          setRedo([]);
          setFocusId(found.suggestions.find((suggestion) => suggestion.status === "pending")?.id || "");
        }
        const matchingClient = clients.find(
          (c) => c.id.replace(/^client_/, "") === found.client_id.replace(/^client_/, ""),
        );
        if (matchingClient) setClient(matchingClient.id);
        setPage("review");
      } else {
        setPage("detail");
      }
    } else if (p === "/history") setPage("history");
    else if (p === "/app/clients") setPage("clients");
    else if (p === "/review" || p === "/") setPage("review");
  }, [loc.pathname,history,clients]);
  const activeClient = clients.find((c) => c.id === client) || clients[0];
  React.useEffect(() => {
    if (activeClient?.id) {
      api
        .rules(activeClient.id)
        .then((list) => {
          if (Array.isArray(list)) setRules(list);
        })
        .catch(() => {});
    }
  }, [activeClient?.id,revision]);
  React.useEffect(() => {
    localStorage.setItem("vg-dark", String(dark));
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  const items = review?.suggestions || [];
  const counts = React.useMemo(
    () => ({
      pending: items.filter((s) => s.status === "pending").length,
      accepted: items.filter((s) => s.status === "accepted").length,
      dismissed: items.filter((s) => s.status === "dismissed").length,
      stale: items.filter(
        (s) => s.status === "stale" || s.status === "conflicted",
      ).length,
    }),
    [items],
  );
  const shown = items
    .filter(
      (s) =>
        (srcFilter === "All" ||
          s.source === (srcFilter === "Code" ? "code" : "ai")) &&
        (statusFilter === "All" ||
          s.status.toLowerCase() === statusFilter.toLowerCase()) &&
        `${s.original_text} ${s.issue_type} ${s.rule_quote}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "Position in text"
        ? a.start_offset - b.start_offset
        : sort === "Severity"
          ? { high: 0, medium: 1, low: 2 }[a.severity || "medium"] -
            { high: 0, medium: 1, low: 2 }[b.severity || "medium"]
          : a.issue_type.localeCompare(b.issue_type),
    );
  function notify(s: string) {
    setToast(s);
    setTimeout(() => setToast(""), 3500);
  }
  function snapshot() {
    if (review)
      setUndo((v) =>
        [...v, { text: draft, items: review.suggestions }].slice(-30),
      );
    setRedo([]);
  }
  function act(
    s: Suggestion,
    status: "accepted" | "dismissed",
    fix = s.suggested_fix,
  ) {
    const base = engine || createSuggestionEngine(draft, items);
    const prepared = {
      ...base,
      suggestions: base.suggestions.map((x) =>
        x.id === s.id ? { ...x, suggested_fix: fix } : x,
      ),
    };
    const next = reduceSuggestionEngine(prepared, {
      type: status === "accepted" ? "accept" : "dismiss",
      id: s.id,
    });
    if (next === base) return;
    const actual=next.suggestions.find(x=>x.id===s.id);
    if(actual?.status==='accepted'||actual?.status==='dismissed')
      void api.updateSuggestion(s.id,actual.status).catch(e=>notify(String(e)));
    setEngine(next);
    setDraft(next.draft);
    setReview((r) =>
      r
        ? { ...r, final_draft: next.draft, suggestions: [...next.suggestions] }
        : r,
    );
    if (next.suggestions.find((x) => x.id === s.id)?.status === "stale")
      notify("Suggestion is stale: the original text could not be found.");
    else
      notify(
        status === "accepted"
          ? "Suggestion accepted · Undo available"
          : "Suggestion dismissed · Undo available",
      );
  }
  function restore(s: Suggestion) {
    if (s.status === "accepted") {
      undoOne();
      return;
    }
    snapshot();
    const next = items.map((x) =>
      x.id === s.id ? { ...x, status: "pending" as const } : x,
    );
    setReview((r) => (r ? { ...r, suggestions: next } : r));
    setEngine(createSuggestionEngine(draft, next));
  }
  function undoOne() {
    if (engine) {
      const next = reduceSuggestionEngine(engine, { type: "undo" });
      setEngine(next);
      setDraft(next.draft);
      setReview((r) =>
        r
          ? {
              ...r,
              final_draft: next.draft,
              suggestions: [...next.suggestions],
            }
          : r,
      );
      return;
    }
    const prev = undo[undo.length - 1];
    if (!prev) return;
    setRedo((v) => [...v, { text: draft, items }]);
    setDraft(prev.text);
    setReview((r) =>
      r ? { ...r, final_draft: prev.text, suggestions: prev.items } : r,
    );
    setUndo((v) => v.slice(0, -1));
  }
  function redoOne() {
    if (engine) {
      const next = reduceSuggestionEngine(engine, { type: "redo" });
      setEngine(next);
      setDraft(next.draft);
      setReview((r) =>
        r
          ? {
              ...r,
              final_draft: next.draft,
              suggestions: [...next.suggestions],
            }
          : r,
      );
      return;
    }
    const next = redo[redo.length - 1];
    if (!next) return;
    setUndo((v) => [...v, { text: draft, items }]);
    setDraft(next.text);
    setReview((r) =>
      r ? { ...r, final_draft: next.text, suggestions: next.items } : r,
    );
    setRedo((v) => v.slice(0, -1));
  }
  React.useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? redoOne() : undoOne();
        return;
      }
      if (["INPUT", "TEXTAREA"].includes((e.target as HTMLElement).tagName))
        return;
      const pending = items.filter((s) => s.status === "pending");
      if (e.key === "?") {
        setShortcuts(true);
      }
      if (e.key.toLowerCase() === "a" && pending[0])
        act(pending[0], "accepted");
      if (e.key.toLowerCase() === "d" && pending[0])
        act(pending[0], "dismissed");
      if (e.key.toLowerCase() === "u") undoOne();
      if (e.key.toLowerCase() === "j" || e.key.toLowerCase() === "k") {
        const i = pending.findIndex((s) => s.id === focusId);
        setFocusId(
          pending[
            Math.max(
              0,
              Math.min(pending.length - 1, i + (e.key === "j" ? 1 : -1)),
            )
          ]?.id || "",
        );
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [items, focusId, undo, redo, draft]);
  async function startReview(d = draft, c = client) {
    if(!c){notify("Select a client to review this draft.");return;}
    setDraft(d);
    setClient(c);
    setPage("review");
    setLoadingSource('review', 1);
    try {
      const r = await api.review(c, d);
      setReview(r);
      setEngine(createSuggestionEngine(d, r.suggestions));
      setUndo([]);
      setRedo([]);
      setFocusId(r.suggestions[0]?.id || "");
      requestAnimationFrame(() => {
        document
          .querySelector(".suggestions")
          ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : "Review failed");
    } finally {
      setLoadingSource('review', 0);
    }
  }
  async function saveFinalDraft() {
    if (!review || !draft.trim()) return;
    try {
      const saved = await api.finalize(review.id, draft);
      setReview((current) => current?.id === saved.id
        ? { ...saved, score: current.score }
        : current);
      notify("Final draft saved · View in history");
    } catch (error) {
      notify(`Could not save final draft: ${error instanceof Error ? error.message : "Please try again."}`);
    }
  }
  async function rewriteDraft() {
    if (!review) return;
    setRewriteResult(null);
    setCompareRewriteResult(null);
    setRewriteTab("Rewritten");
    setRewriteLoading(true);
    setLoadingSource('rewrite', 1);
    try {
      setRewriteStep(0);
      await new Promise((r) => setTimeout(r, 350));
      setRewriteStep(1);
      await new Promise((r) => setTimeout(r, 350));
      setRewriteStep(2);
      const primary = await api.rewrite(review.id, draft, client);
      let secondary: RewriteResult | null = null;
      if (compare) {
        const comparison=await api.review(secondClient,draft);
        secondary=await api.rewrite(comparison.id,draft,secondClient);
      }
      setRewriteStep(3);
      setRewriteResult(primary);
      setCompareRewriteResult(secondary);
    } catch (error) {
      if (error instanceof RateLimitError) {
        setRateLimitSec(error.retryAfter);
        notify(`Too many requests, try again in ${error.retryAfter} seconds`);
      } else {
        notify(
          `Rewrite failed: ${error instanceof Error ? error.message : "Unknown error"}. Please try again.`,
        );
      }
    } finally {
      setLoadingSource('rewrite', 0);
      setTimeout(() => setRewriteLoading(false), 450);
    }
  }
  async function handleGuideUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setGuideStep("uploading");
    try {
      const res = (await api.uploadGuide(activeClient.id, file)) as {
        status?: string;
      };
      if (res?.status === "pending") {
        setGuideStep("extracting");
        const poll = setInterval(async () => {
          try {
            const c = await api.getClient(activeClient.id);
            const st = c.guide_status?.toLowerCase();
            if (st === "indexed") {
              clearInterval(poll);
              setGuideStep("ready");
              notify("Guide indexed and ready");
            } else if (st === "failed") {
              clearInterval(poll);
              setGuideStep("failed");
              notify("Guide indexing failed");
            } else {
              setGuideStep((prev) =>
                prev === "extracting" ? "embedding" : prev,
              );
            }
          } catch {
            clearInterval(poll);
            setGuideStep("failed");
          }
        }, 2000);
      } else {
        setGuideStep("ready");
        notify("Guide uploaded · extracting rules…");
      }
    } catch {
      setGuideStep("failed");
      notify("Guide upload failed");
    }
  }
  function useRewrite(result: RewriteResult, clientId = client) {
    const revised =
      review?.suggestions.map((s) => {
        const pos = result.rewritten_text.indexOf(s.suggested_fix);
        return {
          ...s,
          status: "accepted" as const,
          start_offset: pos >= 0 ? pos : s.start_offset,
          end_offset: pos >= 0 ? pos + s.suggested_fix.length : s.start_offset,
        };
      }) || [];
    setDraft(result.rewritten_text);
    setClient(clientId);
    setReview((r) =>
      r
        ? {
            ...r,
            final_draft: result.rewritten_text,
            suggestions: revised,
            score: result.verification.score,
          }
        : r,
    );
    setEngine(createSuggestionEngine(result.rewritten_text, revised));
    setRewriteResult(null);
    setCompareRewriteResult(null);
    notify("Rewrite applied · suggestions marked accepted");
  }
  function bulk(action: "accept" | "dismiss", codeOnly = false) {
    if (!review) return;
    const todo = items.filter(
      (s) => s.status === "pending" && (!codeOnly || s.source === "code"),
    );
    if (!todo.length) return;
    if (
      !window.confirm(
        `${action === "accept" ? "Accept" : "Dismiss"} ${todo.length} suggestions? You can undo this action.`,
      )
    )
      return;
    let state = engine || createSuggestionEngine(draft, items);
    for (const item of todo) {
      state = reduceSuggestionEngine(state, { type: action, id: item.id });
    }
    for(const item of state.suggestions){
      if(todo.some(t=>t.id===item.id)&&(item.status==='accepted'||item.status==='dismissed'))
        void api.updateSuggestion(item.id,item.status).catch(e=>notify(String(e)));
    }
    setEngine(state);
    setDraft(state.draft);
    setReview((r) =>
      r
        ? {
            ...r,
            final_draft: state.draft,
            suggestions: [...state.suggestions],
          }
        : r,
    );
    notify(
      `${todo.length} suggestions ${action === "accept" ? "accepted" : "dismissed"}`,
    );
  }
  const requestedClient=loc.pathname.match(/^\/clients\/([^/]+)/)?.[1];
  if(clientsLoaded&&requestedClient&&!clients.some(c=>c.id===requestedClient))return <Navigate to="/app/clients" replace/>;
  const utilityPage=loc.pathname==='/settings'||loc.pathname==='/account';
  return (
    <div className="app">
      <aside className="side">
        <Link className="brand" to="/">
          <span className="brandmark">
            <Mark />
          </span>
          <span>VoiceGuard</span>
        </Link>
        <div className="navlabel">WORKSPACE</div>
        <button
          className={
            page === "clients" ||
            page === "clientWorkspace" ||
            page === "draftWorkspace"
              ? "nav active"
              : "nav"
          }
          onClick={() => navigate("/app/clients")}
        >
          <Users size={16} /> Clients
        </button>
        <button
          className={page === "review" ? "nav active" : "nav"}
          onClick={() => navigate("/review")}
        >
          <PenTool size={16} /> Draft review
        </button>
        <button
          className={page === "history" ? "nav active" : "nav"}
          onClick={() => navigate("/history")}
        >
          <History size={16} /> History
        </button>
        <button className={loc.pathname==='/settings'?'nav active':'nav'} onClick={()=>navigate('/settings')}><SlidersHorizontal size={16}/> Manage clients</button>
        <ClientSidebarTree
          clients={clients}
          activeClientId={
            page === "clientWorkspace" || page === "draftWorkspace"
              ? client
              : undefined
          }
          onSelectClient={(cid) => navigate(`/clients/${cid}`)}
          onSelectDraft={(cid,did)=>navigate(`/clients/${cid}/drafts/${did}`)}
        />
        <div className="sidebottom">
          <ProfileMenu user={user} onLogout={()=>void auth.logout()}/>
          <button aria-label="Toggle dark mode" onClick={() => setDark(!dark)}>
            {dark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </aside>
      <main className="main">
        <header>
          <span className="crumb">
            <button type="button" className="crumb-link" onClick={() => navigate('/app/clients')}>Workspace</button>
            <span>/</span>
            {utilityPage ? (loc.pathname==='/settings'?'Manage clients':'Account') : page === "review"
              ? "Draft review"
              : page === "clients"
                ? "Clients"
                : page === "clientWorkspace" || page === "draftWorkspace"
                  ? <><button type="button" className="crumb-link" onClick={() => navigate('/app/clients')}>Clients</button><span>/</span>{activeClient?.name}{page === "draftWorkspace" ? " / Draft" : ""}</>
                    : "Review history"}
          </span>
          <div className="header-right">

            <span className="live-dot" /> Autosaved
            <Link to="/account" className="avatar" aria-label="Open account">{user.name.trim().split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase()}</Link>
          </div>
        </header>
        {!clientsLoaded ? (showClientsSkeleton ? <ClientsGridSkeleton/> : clientsTimedOut ? <div className="content"><div className="empty-state" role="alert"><b>Could not load clients</b><span>The request took too long. Please try again.</span><button onClick={()=>setClientRetry(v=>v+1)}>Retry</button><button onClick={()=>void navigator.clipboard?.writeText('Client list request timed out')}>Copy details</button></div></div> : null) : clientError ? <div className="content"><div className="empty-state" role="alert"><b>Could not load clients</b><span>{clientError}</span><button onClick={()=>{setClientError('');setClientsLoaded(false);setClientRetry(v=>v+1)}}>Retry</button><button onClick={()=>void navigator.clipboard?.writeText(clientError)}>Copy details</button></div></div> : utilityPage ? <div className="content utility-content">{loc.pathname==='/settings' ? <SettingsPage user={user} logout={()=>void auth.logout()}/> : <AccountPage user={user}/>}</div> : !activeClient ? <EmptyWorkspace/> : <>
        {recovered && (
          <div className="recover">
            <CheckCircle2 size={15} /> Draft recovered from this browser
            <button onClick={() => setRecovered(false)}>Dismiss</button>
          </div>
        )}
        {page === "clientWorkspace" ? (
          <ClientWorkspaceView
            client={activeClient}
            rules={rules}
            onBackToClients={() => navigate("/app/clients")}
            onOpenDraft={(d) =>
              navigate(`/clients/${activeClient.id}/drafts/${d.id}`)
            }
            onNotify={notify}
          />
        ) : page === "draftWorkspace" && activeDraftId ? (
          <DraftWorkspaceView
            client={activeClient}
            draftId={activeDraftId}
            onBackToWorkspace={() => navigate(`/clients/${activeClient.id}`)}
            onNotify={notify}
          />
        ) : page === "clients" ? (
          <section className="content">
            <div className="title-row">
              <div>
                <div className="eyebrow">YOUR WORKSPACE</div>
                <h1>Clients</h1>
                <p className="sub">
                  Brand guides and voice standards, all in one place.
                </p>
              </div>
              <button className="primary" onClick={() => setModal(true)}>
                <Roll>
                  <Plus size={16} /> Add client
                </Roll>
              </button>
            </div>
            <div className="client-controls">
              <label>
                <Search size={15} />
                <input
                  placeholder="Search clients"
                  value={clientQuery}
                  onChange={(e) => setClientQuery(e.target.value)}
                />
              </label>
              <select
                className="sort-select"
                value={clientSort}
                onChange={(e) => setClientSort(e.target.value)}
              >
                <option>Name</option>
                <option>Brand score</option>
              </select>
              <button onClick={() => setCollapsed(!collapsed)}>
                <SlidersHorizontal size={15} /> {collapsed ? "Grid" : "List"}
              </button>
            </div>
            <div className={collapsed ? "client-list grid" : "client-list"}>
              {clients
                .filter((c) =>
                  c.name.toLowerCase().includes(clientQuery.toLowerCase()),
                )
                .sort((a, b) =>
                  clientSort === "Brand score"
                    ? (b.score || 0) - (a.score || 0)
                    : a.name.localeCompare(b.name),
                )
                .map((c) => (
                  <article className="client-row" key={c.id}>
                    <div className="client-logo">{c.name.slice(0, 1)}</div>
                    <div className="client-name">
                      <b>{c.name}</b>
                      <small>
                        {c.industry} · {c.brand_voice}
                      </small>
                    </div>
                    <span className={"badge " + c.guide_status.toLowerCase()}>
                      <i />
                      {c.guide_status}
                    </span>
                    <span className="metric">
                      <b>{c.rules_count}</b> rules
                    </span>
                    <span className="metric">
                      <b>{c.chunks_count}</b> sections
                    </span>
                    <span className="metric">
                      <b>{c.score}</b> score
                    </span>
                    <button
                      className="textbtn"
                      onClick={() => navigate(`/clients/${c.id}`)}
                    >
                      Open workspace <ArrowUpRight size={14} />
                    </button>
                    <button
                      className="textbtn"
                      onClick={() => {
                        setClient(c.id);
                        navigate("/review");
                      }}
                    >
                      Review draft <ArrowUpRight size={14} />
                    </button>
                    <Link
                      className="textbtn"
                      to={`/clients/${c.id}/guide`}
                      onClick={() => setPage("guide")}
                    >
                      Guide
                    </Link>
                  </article>
                ))}
            </div>
          </section>
        ) : page === "history" ? (
          <section className="content">
            <div className="eyebrow">YOUR WORKSPACE</div>
            <h1>Review history</h1>
            <p className="sub">
              A record of drafts reviewed against your brand guides.
            </p>
            <div className="history-filters">
              <select
                value={historyClient}
                onChange={(e) => setHistoryClient(e.target.value)}
              >
                <option>All clients</option>
                {clients.map((c) => (
                  <option key={c.id}>{c.name}</option>
                ))}
              </select>
              <select
                value={historyStatus}
                onChange={(e) => setHistoryStatus(e.target.value)}
              >
                <option>All statuses</option>
                <option>pending</option>
                <option>finalized</option>
              </select>
              <input type="date" aria-label="Filter history after date" />
            </div>
            <div className="history" aria-busy={historyQuery.isFetching||undefined}>
              {showHistorySkeleton?<HistoryTableSkeleton/>:historyTimedOut||historyQuery.isError?<div className="empty-state" role="alert"><b>Could not load review history</b><span>{historyQuery.error instanceof Error?historyQuery.error.message:historyTimedOut?'The request took too long.':''}</span><button onClick={()=>void historyQuery.refetch()}>Retry</button><button onClick={()=>void navigator.clipboard?.writeText(historyQuery.error instanceof Error?historyQuery.error.message:'Review history request timed out')}>Copy details</button></div>:history.length===0?<div className="empty-state"><b>No reviews yet</b><span>Completed reviews will appear here.</span></div>:history
                .filter(
                  (h) =>
                    (historyClient === "All clients" ||
                      clients.find(
                        (c) =>
                          c.id.replace(/^client_/, "") ===
                          h.client_id.replace(/^client_/, ""),
                      )?.name === historyClient) &&
                    (historyStatus === "All statuses" ||
                      h.status === historyStatus),
                )
                .map((h) => (
                  <div className="histrow" key={h.id}>
                    <span>
                      {
                        clients.find(
                          (c) =>
                            c.id.replace(/^client_/, "") ===
                            h.client_id.replace(/^client_/, ""),
                        )?.name
                      }
                    </span>
                    <span>{new Date(h.created_at).toLocaleDateString()}</span>
                    <span>{h.suggestions.length} suggestions</span>
                    <span className="badge indexed">
                      <i />
                      {h.status}
                    </span>
                    <span>Score {h.score}</span>
                    <button
                      className="textbtn"
                      onClick={() => navigate(`/history/${encodeURIComponent(h.id)}`)}
                    >
                      Open <ArrowUpRight size={14} />
                    </button>
                  </div>
                ))}
            </div>
          </section>
        ) : page === "detail" ? (
          <section className="content history-detail-page">
            <button className="quiet" onClick={() => navigate("/history")}>
              ← Review history
            </button>
            <div className="title-row">
              <div>
                <div className="eyebrow">REVIEW DETAIL</div>
                <h1>
                  {clients.find(
                    (c) =>
                      c.id.replace(/^client_/, "") ===
                      selectedHistory?.client_id.replace(/^client_/, ""),
                  )?.name || "Client"}{" "}
                  · draft comparison
                </h1>
                <p className="sub">
                  {selectedHistory
                    ? new Date(selectedHistory.created_at).toLocaleString()
                    : ""}{" "}
                  · Score{" "}
                  {selectedHistory?.score ??
                    brandScore(selectedHistory?.suggestions || [])}
                </p>
              </div>
              <div>
                <button
                  className="textbtn"
                  onClick={() => {
                    if (selectedHistory)
                      void navigator.clipboard
                        .writeText(selectedHistory.final_draft)
                        .then(() => notify("Final text copied"));
                  }}
                >
                  <Copy size={14} /> Copy final text
                </button>
                <button
                  className="textbtn"
                  onClick={() =>
                    selectedHistory &&
                    downloadText(
                      "brand-voice-final.txt",
                      selectedHistory.final_draft,
                    )
                  }
                >
                  <Download size={14} /> Download .txt
                </button>
                <button
                  className="textbtn"
                  onClick={() =>
                    selectedHistory &&
                    downloadText(
                      "brand-voice-final.md",
                      selectedHistory.final_draft,
                    )
                  }
                >
                  <Download size={14} /> Download .md
                </button>
              </div>
            </div>
            <div className="history-detail">
              <div className="editor">
                <div className="panehead">
                  <b>Original vs final</b>
                </div>
                <DiffView
                  before={selectedHistory?.original_draft || ""}
                  after={selectedHistory?.final_draft || ""}
                />
              </div>
              <div className="suggestions">
                <div className="panehead">
                  <b>Suggestions & cited rules</b>
                </div>
                {(selectedHistory?.suggestions || []).map((s) => (
                  <article className="suggestion" key={s.id}>
                    <div className="suggesthead">
                      <span>{s.issue_type}</span>
                      <span className="statuschip">{s.status}</span>
                    </div>
                    <div className="original">
                      {s.original_text} → {s.suggested_fix}
                    </div>
                    <blockquote>{s.rule_quote}</blockquote>
                  </article>
                ))}
              </div>
            </div>
            <button
              className="primary history-rereview"
              onClick={() =>
                selectedHistory &&
                startReview(
                  selectedHistory.original_draft,
                  clients.find(
                    (c) => c.name.toLowerCase() === selectedHistory.client_id,
                  )?.id ?? selectedHistory.client_id,
                )
              }
            >
              Re-review with current guide
            </button>
          </section>
        ) : page === "guide" ? (
          <section className="content">
            <button className="quiet" onClick={() => navigate("/app/clients")}>
              ← Clients
            </button>
            <div className="title-row">
              <div>
                <div className="eyebrow">{activeClient.name} / GUIDE</div>
                <h1>Brand guide</h1>
                <p className="sub">Upload a guide or browse extracted rules.</p>
              </div>
              <label className="primary upload">
                <Upload size={15} /> Upload guide
                <input
                  type="file"
                  accept=".md,.txt,.pdf"
                  onChange={handleGuideUpload}
                />
              </label>
            </div>
            {guideStep !== "idle" && (
              <div
                className="guide-upload-steps"
                style={{
                  display: "flex",
                  gap: 8,
                  alignItems: "center",
                  marginBottom: 12,
                  fontSize: 13,
                }}
              >
                <span>
                  {guideStep === "uploading" ? "● Uploading" : "✓ Uploading"}
                </span>
                <span>→</span>
                <span>
                  {guideStep === "extracting"
                    ? "● Extracting rules"
                    : guideStep === "embedding" || guideStep === "ready"
                      ? "✓ Extracting rules"
                      : "○ Extracting rules"}
                </span>
                <span>→</span>
                <span>
                  {guideStep === "embedding"
                    ? "● Embedding"
                    : guideStep === "ready"
                      ? "✓ Embedding"
                      : "○ Embedding"}
                </span>
                <span>→</span>
                <span>
                  {guideStep === "ready"
                    ? "✓ Ready"
                    : guideStep === "failed"
                      ? "✕ Failed"
                      : "○ Ready"}
                </span>
              </div>
            )}
            <div className="guidebox">
              <div className="panehead">
                <b>Extracted rules</b>
                <span>{rules.length} rules</span>
              </div>
              {rules.map((r) => (
                <RuleTester key={r.id} rule={r} />
              ))}
            </div>
          </section>
        ) : (
          <section className="content review">
            {loc.pathname.startsWith("/history/") && (
              <button className="quiet history-review-back" onClick={() => navigate("/history")}>
                ← Review history
              </button>
            )}
            <div className="title-row">
              <div>
                <div className="eyebrow">
                  {loc.pathname.startsWith("/history/") ? "HISTORY REVIEW" : "DRAFT REVIEW"}{" "}
                  <span className="demo">
                    {review ? "IN REVIEW" : "NEW DRAFT"}
                  </span>
                </div>
                <h1>{loc.pathname.startsWith("/history/") ? `${activeClient?.name || "Client"} review` : "Make every word sound like you."}</h1>
                <p className="sub">
                  {loc.pathname.startsWith("/history/")
                    ? "Continue this review: accept or decline suggestions, then rewrite the draft in brand voice."
                    : "Review a draft against your client’s brand voice."}
                </p>
              </div>
              <div className="clientselect">
                <select
                  value={client}
                  onChange={(e) => setClient(e.target.value)}
                >
                  <option value="">Select client</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.industry}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </div>
            </div>
            {client&&<div className="client-context">
              <span className="client-logo">{activeClient.name[0]}</span>
              <b>{activeClient.name}</b>
              <span>{activeClient.industry}</span>
              <span className="demo">{activeClient.brand_voice}</span>
              <span className="rules-checked">
                Rules checked: {activeClient.rules_count} hard rules ·{" "}
                {activeClient.chunks_count} guide sections
              </span>
              {review && (
                <span className="score-chip">
                  Brand score <b>{brandScore(items)}</b>
                  <span
                    className="score-ring"
                    style={{
                      background: `conic-gradient(#6370dc ${brandScore(items) * 3.6}deg,#e8eaf0 0deg)`,
                    }}
                  >
                    <i />
                  </span>
                </span>
              )}
              {review?.warnings?.includes("Demo reviewer") && (
                <span className="demo" role="status">
                  Demo reviewer
                </span>
              )}
              {review?.warnings
                ?.filter((w) => w !== "Demo reviewer")
                .map((w) => (
                  <span key={w} role="status">
                    {w}
                  </span>
                ))}
              {review?.cached && <span className="demo">Instant result</span>}
              <button className="textbtn" onClick={() => setCompare(!compare)}>
                ⇄ Compare clients
              </button>
            </div>}
            {compare && (
              <div className="comparebar">
                <select
                  value={secondClient}
                  onChange={(e) => {setSecondClient(e.target.value);setOtherReview(null)}}
                >
                  {clients
                    .filter((c) => c.id !== client)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
                <button
                  className="primary"
                  onClick={()=>{void api.review(secondClient,draft).then(setOtherReview).catch(e=>notify(String(e)))} }
                >
                  Compare same draft
                </button>
                <span>
                  {activeClient.name}: {items.length} issues ·{" "}
                  {clients.find((c) => c.id === secondClient)?.name}:{" "}
                  {otherReview?.suggestions.length ?? "—"}{" "}
                  issues
                </span>
                <div className="compare-results">
                  <div>
                    <b>{activeClient.name}</b>
                    {items.map((x) => (
                      <small key={x.id}>
                        {x.issue_type}: {x.original_text}
                      </small>
                    ))}
                  </div>
                  <div>
                    <b>{clients.find((c) => c.id === secondClient)?.name}</b>
                    {(otherReview?.suggestions || []).map((x) => (
                      <small key={x.id}>
                        {x.issue_type}: {x.original_text}
                      </small>
                    ))}
                  </div>
                </div>
              </div>
            )}
            <div className="toolbar">
              <div className="progress-copy">
                <b>{counts.accepted} accepted</b> ·{" "}
                <b>{counts.pending} pending</b> ·{" "}
                <b>{counts.dismissed} dismissed</b>
                {counts.stale > 0 && (
                  <span> · {counts.stale} needs attention</span>
                )}
              </div>
              <div className="progress">
                <i
                  style={{
                    width: `${items.length ? (counts.accepted / items.length) * 100 : 0}%`,
                  }}
                />
                <i
                  style={{
                    width: `${items.length ? (counts.pending / items.length) * 100 : 0}%`,
                  }}
                />
                <i
                  style={{
                    width: `${items.length ? (counts.dismissed / items.length) * 100 : 0}%`,
                  }}
                />
              </div>
              <button
                className="iconbtn"
                aria-label="Undo"
                onClick={undoOne}
                disabled={!undo.length}
              >
                <Undo2 size={16} />
              </button>
              <button
                className="iconbtn"
                aria-label="Redo"
                onClick={redoOne}
                disabled={!redo.length}
              >
                <Redo2 size={16} />
              </button>
              <button
                className="textbtn"
                onClick={() => bulk("accept", true)}
                disabled={!counts.pending}
              >
                Accept code fixes
              </button>
              <button
                className="textbtn"
                onClick={() => bulk("accept")}
                disabled={!counts.pending}
              >
                Accept all
              </button>
              <button
                className="textbtn"
                onClick={() => bulk("dismiss")}
                disabled={!counts.pending}
              >
                Dismiss all
              </button>
              <button
                className="primary"
                onClick={() => startReview()}
                disabled={!(draft || "").trim() || !client || rateLimitSec > 0}
                title={!client ? "Select a client first" : ""}
              >
                <Roll>
                  <Sparkles size={15} /> Review draft
                </Roll>
              </button>
              <button
                className="primary rewrite-action"
                onClick={() => void rewriteDraft()}
                disabled={!review || rewriteLoading || rateLimitSec > 0}
              >
                <Roll>
                  <Sparkles size={15} />
                  {rewriteLoading ? "Rewriting…" : "Rewrite in brand voice"}
                </Roll>
              </button>
            </div>
            {rewriteLoading && (
              <div className="overlay rewrite-progress">
                <div className="modal">
                  <div className="eyebrow">BRAND VOICE REWRITE</div>
                  <h2>Rewriting your draft</h2>
                  <ol>
                    {[
                      "Rewriting",
                      "Checking hard rules",
                      "Checking tone",
                      "Verified",
                    ].map((step, i) => (
                      <li
                        className={
                          i < rewriteStep
                            ? "done"
                            : i === rewriteStep
                              ? "current"
                              : ""
                        }
                        key={step}
                      >
                        {i < rewriteStep ? "✓" : i === rewriteStep ? "◌" : "○"}{" "}
                        {step}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            )}
            {rewriteResult && !rewriteLoading && (
              <div className="overlay rewrite-overlay">
                <div className="rewrite-modal">
                  <button
                    className="close"
                    aria-label="Close rewrite preview"
                    onClick={() => {
                      setRewriteResult(null);
                      setCompareRewriteResult(null);
                    }}
                  >
                    <X size={18} />
                  </button>
                  <div className="eyebrow">BRAND VOICE REWRITE</div>
                  <h2>Review your rewrite</h2>
                  <div className="rewrite-tabs">
                    {(["Rewritten", "Diff", "Changes"] as const).map((tab) => (
                      <button
                        className={rewriteTab === tab ? "selected" : ""}
                        onClick={() => setRewriteTab(tab)}
                        key={tab}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                  <div
                    className={compareRewriteResult ? "rewrite-columns" : ""}
                  >
                    {[
                      {
                        name: activeClient.name,
                        result: rewriteResult,
                        clientId: client,
                      },
                      ...(compareRewriteResult
                        ? [
                            {
                              name:
                                clients.find((c) => c.id === secondClient)
                                  ?.name || secondClient,
                              result: compareRewriteResult,
                              clientId: secondClient,
                            },
                          ]
                        : []),
                    ].map(({ name, result, clientId: resultClient }) => (
                      <section className="rewrite-column" key={resultClient}>
                        <div className="verify-line">
                          <span
                            className={
                              result.verification.hard_violations.length ===
                                0 &&
                              result.verification.ai_issues.filter(
                                (x) => x.severity === "high",
                              ).length === 0
                                ? "verified"
                                : "partial"
                            }
                          >
                            {result.verification.hard_violations.length === 0 &&
                            result.verification.ai_issues.filter(
                              (x) => x.severity === "high",
                            ).length === 0
                              ? `Verified · 0 hard-rule violations · 0 AI issues · Score ${result.verification.score}`
                              : "Partially verified"}
                          </span>
                          <small>
                            Attempts: {result.verification.attempts}
                          </small>
                        </div>
                        {(result.verification.hard_violations.length > 0 ||
                          result.verification.ai_issues.length > 0) && (
                          <ul className="rewrite-issues">
                            {result.verification.hard_violations.map((x, i) => (
                              <li key={`h${i}`}>{x}</li>
                            ))}
                            {result.verification.ai_issues.map((x, i) => (
                              <li key={`a${i}`}>
                                {x.severity}: {x.message}
                              </li>
                            ))}
                          </ul>
                        )}
                        {rewriteTab === "Rewritten" ? (
                          <div className="rewrite-copy">
                            <h3>{name}</h3>
                            <p>{result.rewritten_text}</p>
                          </div>
                        ) : rewriteTab === "Diff" ? (
                          <div className="rewrite-diff">
                            <h3>{name}</h3>
                            <DiffView
                              before={draft}
                              after={result.rewritten_text}
                            />
                          </div>
                        ) : (
                          <div className="rewrite-changes">
                            <h3>{name} · Changes</h3>
                            {result.changes.map((change, i) => (
                              <article key={i}>
                                <div>
                                  <s>{change.original_text}</s> →{" "}
                                  <b>{change.rewritten_text}</b>
                                </div>
                                <blockquote>“{change.rule_quote}”</blockquote>
                                <small>{change.reason}</small>
                              </article>
                            ))}
                          </div>
                        )}
                        <button
                          className="primary use-rewrite"
                          onClick={() => useRewrite(result, resultClient)}
                        >
                          <Roll>Use this rewrite</Roll>
                        </button>
                      </section>
                    ))}
                  </div>
                  <div className="rewrite-footer">
                    <button
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(rewriteResult.rewritten_text)
                          .then(() => notify("Rewrite copied"))
                      }
                    >
                      <Copy size={14} /> Copy
                    </button>
                    <button onClick={() => void rewriteDraft()}>
                      <Sparkles size={14} /> Regenerate
                    </button>
                    <button
                      onClick={() => {
                        setRewriteResult(null);
                        setCompareRewriteResult(null);
                      }}
                    >
                      Keep my draft
                    </button>
                  </div>
                </div>
              </div>
            )}
            <div className="workspace">
              <section className="editor">
                <div className="panehead">
                  <b>Draft</b>
                  <div className="pane-actions">
                    <select
                      value={preview}
                      onChange={(e) => setPreview(e.target.value)}
                    >
                      <option>Original</option>
                      <option>With accepted changes</option>
                      <option>Diff</option>
                    </select>
                    {review && (
                      <button
                        className="quiet"
                        onClick={() => {
                          if (
                            window.confirm(
                              "Editing will discard the current review and its suggestions. Continue?",
                            )
                          )
                            setReview(null);
                          setEngine(null);
                        }}
                      >
                        Edit draft
                      </button>
                    )}
                  </div>
                </div>
                {review ? (
                  <HighlightedDraft
                    text={
                      (preview === "Original"
                        ? review.original_draft
                        : review.final_draft) ||
                      review.original_draft ||
                      ""
                    }
                    items={review.suggestions}
                    onSelect={(id) => {
                      setFocusId(id);
                      document
                        .getElementById(`s-${id}`)
                        ?.scrollIntoView({
                          behavior: "smooth",
                          block: "center",
                        });
                    }}
                  />
                ) : (
                  <textarea
                    className="draft-input"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Paste or write a draft to review…"
                    aria-label="Draft text"
                  />
                )}
                <div className="editorfoot">
                  <span>
                    {(draft || "").length} characters ·{" "}
                    {(draft || "").trim()
                      ? (draft || "").trim().split(/\s+/).length
                      : 0}{" "}
                    words{" "}
                    {activeClient.max_length && (
                      <span
                        className={
                          draft.length > activeClient.max_length
                            ? "limit-red"
                            : draft.length > activeClient.max_length * 0.9
                              ? "limit-amber"
                              : ""
                        }
                      >
                        {" "}
                        · {draft.length}/{activeClient.max_length} max
                      </span>
                    )}
                  </span>
                  <div>
                    <select className="sample-select" value="" onChange={e=>{const d=availableDrafts.find(d=>d.id===e.target.value);if(d){setDraft(d.content);setReview(null);setEngine(null)}}}>
                      <option value="">Start from an existing draft</option>
                      {availableDrafts.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}
                    </select>
                    <button
                      onClick={() => {
                        setDraft("");
                        setReview(null);
                      }}
                    >
                      Reset
                    </button>
                    <button
                      onClick={() =>
                        navigator.clipboard
                          .writeText(review?.final_draft || draft)
                          .then(() => notify("Draft copied"))
                      }
                    >
                      <Copy size={13} /> Copy
                    </button>
                    <button
                      onClick={() => void saveFinalDraft()}
                      disabled={!review || !draft.trim()}
                    >
                      Save final draft
                    </button>
                  </div>
                </div>
              </section>
              <section className="suggestions">
                <div className="panehead sticky-head">
                  <b>
                    Suggestions{" "}
                    <span className="tinycount">{shown.length}</span>
                  </b>
                  <button
                    className="quiet"
                    onClick={() => setShortcuts(true)}
                    aria-label="Keyboard shortcuts"
                  >
                    <Keyboard size={14} /> ?
                  </button>
                  <div className="filters">
                    <select
                      value={srcFilter}
                      onChange={(e) => setSrcFilter(e.target.value)}
                    >
                      <option>All</option>
                      <option>Code</option>
                      <option>AI</option>
                    </select>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                    >
                      <option>All</option>
                      <option>Pending</option>
                      <option>Accepted</option>
                      <option>Dismissed</option>
                    </select>
                    <select
                      value={sort}
                      onChange={(e) => setSort(e.target.value)}
                    >
                      <option>Position in text</option>
                      <option>Severity</option>
                      <option>Type</option>
                    </select>
                  </div>
                  <label className="searchbox">
                    <Search size={13} />
                    <input
                      placeholder="Search suggestions"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </label>
                </div>
                {shown.length === 0 ? (
                  <div className="empty">
                    <Heart size={21} />
                    <b>
                      {!review
                        ? "Not reviewed yet"
                        : items.length
                          ? "No matching suggestions"
                          : "Looks on-brand"}
                    </b>
                    <span>
                      {!review
                        ? "Review your draft to see suggestions."
                        : items.length
                          ? "Try another filter."
                          : "Nothing to flag in this draft."}
                    </span>
                  </div>
                ) : (
                  shown.map((s) => (
                    <article
                      id={`s-${s.id}`}
                      key={s.id}
                      className={`suggestion ${s.status} ${focusId === s.id ? "focus-card" : ""}`}
                      onMouseEnter={() => setFocusId(s.id)}
                    >
                      <div className="suggesthead">
                        <span
                          className={s.source === "ai" ? "ai tag" : "code tag"}
                        >
                          {s.source === "ai" ? "AI check" : "Code check"}
                        </span>
                        <span>
                          <i className={`severity ${s.severity || "medium"}`} />
                          {s.issue_type}
                        </span>
                      </div>
                      {s.status === "accepted" || s.status === "dismissed" ? (
                        <div className="resolvedline">
                          <span className={`statuschip ${s.status}`}>
                            {s.status === "accepted" ? "Accepted" : "Dismissed"}
                          </span>
                          <span>
                            <s>{s.original_text}</s> →{" "}
                            {s.status === "accepted"
                              ? s.suggested_fix
                              : s.original_text}
                          </span>
                          <button onClick={() => restore(s)}>
                            {s.status === "accepted" ? "Undo" : "Restore"}
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="original">“{s.original_text}”</div>
                          <div className="rule">
                            <b>Rule from brand guide</b>
                            <blockquote>{s.rule_quote}</blockquote>
                            <button
                              className="quiet"
                              onClick={() => setGuide(true)}
                            >
                              View in guide
                            </button>
                          </div>
                          <p className="explanation">{s.explanation}</p>
                          <label className="fix-edit">
                            Suggested fix{" "}
                            <textarea
                              value={s.suggested_fix}
                              onChange={(e) =>
                                setReview((r) =>
                                  r
                                    ? {
                                        ...r,
                                        suggestions: r.suggestions.map((x) =>
                                          x.id === s.id
                                            ? {
                                                ...x,
                                                suggested_fix: e.target.value,
                                              }
                                            : x,
                                        ),
                                      }
                                    : r,
                                )
                              }
                            />
                          </label>
                          <div className="actions">
                            <button
                              className="accept"
                              onClick={() => act(s, "accepted")}
                            >
                              <Check size={14} /> Accept
                            </button>
                            <button onClick={() => act(s, "dismissed")}>
                              <X size={14} /> Dismiss
                            </button>
                            <button
                              title="Ignore this rule for this review"
                              onClick={() => act(s, "dismissed")}
                            >
                              Ignore rule
                            </button>
                          </div>
                        </>
                      )}
                    </article>
                  ))
                )}
              </section>
            </div>
          </section>
        )}
        {guide && (
          <div className="drawer">
            <button className="close" onClick={() => setGuide(false)}>
              <X />
            </button>
            <div className="eyebrow">{activeClient.name} · BRAND GUIDE</div>
            <h2>Guide section</h2>
            <blockquote>
              {items.find((s) => s.id === focusId)?.rule_quote ||
                ""}
            </blockquote>
            <p>
              Keep copy accurate and aligned with the client's documented
              standards.
            </p>
          </div>
        )}
        {modal && (
          <div className="overlay">
            <div className="modal">
              <button className="close" onClick={() => setModal(false)}>
                <X size={18} />
              </button>
              <h2>Add a client</h2>
              <p className="sub">Start by adding a brand to your workspace.</p>
              <input id="cn" placeholder="Client name" />
              <input id="ci" placeholder="Industry" />
              <input id="cv" placeholder="Brand voice" />
              <button
                className="primary"
                onClick={() => {
                  const el = (id: string) =>
                    (
                      document.getElementById(id) as HTMLInputElement
                    ).value.trim();
                  const name = el("cn");
                  if (!name || !el("ci") || !el("cv")) {
                    notify("Please complete all client fields.");
                    return;
                  }
                  void api.addClient({name,industry:el("ci"),brand_voice:el("cv")}).then(()=>{setModal(false);notify("Client added")}).catch(e=>notify(String(e))); 
                }}
              >
                <Roll>Add client</Roll>
              </button>
            </div>
          </div>
        )}
        {shortcuts && (
          <div className="overlay">
            <div className="modal">
              <button className="close" onClick={() => setShortcuts(false)}>
                <X size={18} />
              </button>
              <h2>Keyboard shortcuts</h2>
              <p>J / K · Next or previous issue</p>
              <p>A · Accept &nbsp; D · Dismiss &nbsp; U · Undo</p>
              <p>⌘/Ctrl Z · Undo &nbsp; ⇧⌘/Ctrl Z · Redo</p>
              <button className="primary" onClick={() => setShortcuts(false)}>
                Done
              </button>
            </div>
          </div>
        )}
        {toast && (
          <Toast message={toast}/>
        )}
        </>}
      </main>
    </div>
  );
}
function DemoRedirect({ slug }: { slug: string }) {
  const [id, setId] = React.useState<string | null>(null);
  const [missing, setMissing] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    api
      .clients()
      .then((rows) => {
        if (!live) return;
        const match = rows.find((c) => c.name.toLowerCase() === slug);
        if (match) setId(match.id);
        else setMissing(true);
      })
      .catch(() => {
        if (live) setMissing(true);
      });
    return () => {
      live = false;
    };
  }, [slug]);
  if (missing) return <Navigate replace to="/app/clients" />;
  return id ? (
    <Navigate replace to={"/clients/" + id} />
  ) : <AuthPageSkeleton />;
}
function VoiceGuardRoutes() {
  const location=useLocation();
  const [user,setUser]=React.useState<User|null|undefined>(undefined);
  const [flash,setFlash]=React.useState('');
  React.useEffect(()=>{
    const dark=localStorage.getItem('vg-dark');
    document.documentElement.classList.toggle('dark',dark===null?window.matchMedia('(prefers-color-scheme: dark)').matches:dark==='true');
  },[]);
  React.useEffect(()=>{
    if(!user)return;
    const message=sessionStorage.getItem('vg-flash');
    if(!message)return;
    sessionStorage.removeItem('vg-flash');setFlash(message);
  },[user?.id,location.pathname]);
  React.useEffect(()=>{
    if(!flash)return;
    const timer=setTimeout(()=>setFlash(''),3500);return()=>clearTimeout(timer);
  },[flash]);
  React.useEffect(()=>{
    let live=true;
    const refresh=()=>{void auth.currentUser().then(u=>{if(live)setUser(u);});};
    refresh();
    const off=auth.onAuthChange(()=>{setUser(undefined);refresh();});
    const timer=window.setInterval(refresh,60000);
    return()=>{live=false;off();clearInterval(timer);};
  },[]);
  const {pathname}=location;
  React.useEffect(()=>user?startLive(user.id):undefined,[user?.id]);
  if(user===undefined)return <AuthPageSkeleton/>;
  if(pathname==='/reset-password')return <AuthPage key={pathname}/>;
  if(['/login','/register','/forgot-password'].includes(pathname))
    return user?<Navigate to={sessionStorage.getItem('vg-return')||'/'} replace/>:<AuthPage key={pathname}/>;
  if(pathname==='/privacy'||pathname==='/terms')return <PublicInfo signedIn={!!user} onLogout={()=>void auth.logout()} page={pathname}/>;
  const protectedRoute=/^\/(review|app\/clients|history(\/[^/]+)?|clients\/[^/]+(\/guide|\/drafts\/[^/]+)?|setup|settings|account)$/.test(pathname);
  if(protectedRoute&&!user){
    sessionStorage.setItem('vg-return',pathname+location.search);return <Navigate to="/login" replace/>;
  }
  if(pathname==='/setup')return <WorkspaceSetup/>;
  if(protectedRoute&&user)return <UserQueryProvider key={user.id} userId={user.id}><App user={user}/><Toast message={flash}/></UserQueryProvider>;
  return <><Public signedIn={!!user} onLogout={()=>void auth.logout()}/><Toast message={flash}/></>;
}

function LoadingRouteBridge() {
  const location = useLocation();
  const previousKey = React.useRef(location.key);
  React.useEffect(() => {
    if (previousKey.current === location.key) return;
    previousKey.current = location.key;
    setLoadingSource('router', 1);
    const timer = window.setTimeout(() => setLoadingSource('router', 0), 0);
    return () => { window.clearTimeout(timer); setLoadingSource('router', 0); };
  }, [location.key]);
  return null;
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <LoadingRouteBridge />
      <TopProgressBar />
      <OfflineBanner />
      <ErrorBoundary>
        <Routes>
          <Route path="*" element={<VoiceGuardRoutes />} />
        </Routes>
      </ErrorBoundary>
    </BrowserRouter>
  </React.StrictMode>,
);
