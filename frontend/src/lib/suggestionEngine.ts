export type SuggestionStatus = 'pending' | 'accepted' | 'dismissed' | 'stale' | 'conflicted';

export interface TextSuggestion {
  readonly id: string;
  readonly start_offset: number;
  readonly end_offset: number;
  readonly original_text: string;
  readonly suggested_fix: string;
  readonly status: SuggestionStatus;
}

export interface SuggestionEngineState<S extends TextSuggestion = TextSuggestion> {
  readonly draft: string;
  readonly suggestions: readonly S[];
  readonly past: readonly EngineSnapshot<S>[];
  readonly future: readonly EngineSnapshot<S>[];
}

interface EngineSnapshot<S extends TextSuggestion> {
  readonly draft: string;
  readonly suggestions: readonly S[];
}

export type SuggestionEngineAction =
  | { readonly type: 'accept'; readonly id: string }
  | { readonly type: 'dismiss'; readonly id: string }
  | { readonly type: 'undo' }
  | { readonly type: 'redo' };

export function createSuggestionEngine<S extends TextSuggestion>(
  draft: string,
  suggestions: readonly S[],
): SuggestionEngineState<S> {
  return { draft, suggestions: suggestions.map((suggestion) => ({ ...suggestion })), past: [], future: [] };
}

function snapshot<S extends TextSuggestion>(state: SuggestionEngineState<S>): EngineSnapshot<S> {
  return { draft: state.draft, suggestions: state.suggestions };
}

function nearestOccurrence(draft: string, text: string, oldOffset: number): number {
  if (text.length === 0) return -1;
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  let from = 0;
  while (from <= draft.length - text.length) {
    const found = draft.indexOf(text, from);
    if (found < 0) break;
    const distance = Math.abs(found - oldOffset);
    if (distance < bestDistance || (distance === bestDistance && found < best)) {
      best = found;
      bestDistance = distance;
    }
    from = found + 1;
  }
  return best;
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function transition<S extends TextSuggestion>(
  state: SuggestionEngineState<S>,
  id: string,
  status: 'accepted' | 'dismissed' | 'stale',
): SuggestionEngineState<S> {
  const targetIndex = state.suggestions.findIndex((suggestion) => suggestion.id === id);
  if (targetIndex < 0 || state.suggestions[targetIndex]?.status !== 'pending') return state;
  const target = state.suggestions[targetIndex];
  if (!target) return state;
  const start = target.start_offset;
  const end = target.end_offset;
  const validRange = Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start && end <= state.draft.length;
  const actualStart = validRange && state.draft.slice(start, end) === target.original_text
    ? start
    : nearestOccurrence(state.draft, target.original_text, start);

  if (status === 'accepted' && actualStart < 0) status = 'stale';
  const actualEnd = actualStart < 0 ? end : actualStart + target.original_text.length;
  const nextDraft = status === 'accepted'
    ? state.draft.slice(0, actualStart) + target.suggested_fix + state.draft.slice(actualEnd)
    : state.draft;
  const delta = status === 'accepted' ? target.suggested_fix.length - target.original_text.length : 0;

  const nextSuggestions = state.suggestions.map((suggestion, index): S => {
    if (index === targetIndex) {
      const resolvedEnd = status === 'accepted' ? actualStart + target.suggested_fix.length : actualEnd;
      const resolved = actualStart >= 0 ? { ...suggestion, start_offset: actualStart, end_offset: resolvedEnd } : suggestion;
      return { ...resolved, status } as S;
    }
    if (status !== 'accepted' || suggestion.status !== 'pending' || actualStart < 0) return suggestion;
    const otherStart = suggestion.start_offset;
    const otherEnd = suggestion.end_offset;
    if (rangesOverlap(actualStart, actualEnd, otherStart, otherEnd)) {
      return { ...suggestion, status: 'conflicted' } as S;
    }
    if (otherStart >= actualEnd) {
      return { ...suggestion, start_offset: otherStart + delta, end_offset: otherEnd + delta } as S;
    }
    return suggestion;
  });
  return {
    draft: nextDraft,
    suggestions: nextSuggestions,
    past: [...state.past, snapshot(state)],
    future: [],
  };
}

export function reduceSuggestionEngine<S extends TextSuggestion>(
  state: SuggestionEngineState<S>,
  action: SuggestionEngineAction,
): SuggestionEngineState<S> {
  switch (action.type) {
    case 'accept':
      return transition(state, action.id, 'accepted');
    case 'dismiss':
      return transition(state, action.id, 'dismissed');
    case 'undo': {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return {
        draft: previous.draft,
        suggestions: previous.suggestions,
        past: state.past.slice(0, -1),
        future: [...state.future, snapshot(state)],
      };
    }
    case 'redo': {
      const next = state.future[state.future.length - 1];
      if (!next) return state;
      return {
        draft: next.draft,
        suggestions: next.suggestions,
        past: [...state.past, snapshot(state)],
        future: state.future.slice(0, -1),
      };
    }
  }
}

export function acceptSuggestion<S extends TextSuggestion>(state: SuggestionEngineState<S>, id: string): SuggestionEngineState<S> {
  return reduceSuggestionEngine(state, { type: 'accept', id });
}

export function dismissSuggestion<S extends TextSuggestion>(state: SuggestionEngineState<S>, id: string): SuggestionEngineState<S> {
  return reduceSuggestionEngine(state, { type: 'dismiss', id });
}

export function undoSuggestionAction<S extends TextSuggestion>(state: SuggestionEngineState<S>): SuggestionEngineState<S> {
  return reduceSuggestionEngine(state, { type: 'undo' });
}

export function redoSuggestionAction<S extends TextSuggestion>(state: SuggestionEngineState<S>): SuggestionEngineState<S> {
  return reduceSuggestionEngine(state, { type: 'redo' });
}
