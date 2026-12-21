import { describe, expect, it } from 'vitest';
import {
  acceptSuggestion,
  createSuggestionEngine,
  dismissSuggestion,
  redoSuggestionAction,
  undoSuggestionAction,
  type TextSuggestion,
} from './suggestionEngine';

function suggestion(
  id: string,
  draft: string,
  original: string,
  fix: string,
  from = 0,
): TextSuggestion {
  const start = draft.indexOf(original, from);
  if (start < 0) throw new Error(`Missing test fixture text: ${original}`);
  return {
    id,
    start_offset: start,
    end_offset: start + original.length,
    original_text: original,
    suggested_fix: fix,
    status: 'pending',
  };
}

function acceptedBoth(order: readonly string[]): string {
  const draft = 'a red cat and a blue cat';
  let state = createSuggestionEngine(draft, [
    suggestion('red', draft, 'red', 'green'),
    suggestion('blue', draft, 'blue', 'gold'),
  ]);
  for (const id of order) state = acceptSuggestion(state, id);
  return state.draft;
}

describe('suggestionEngine', () => {
  it('accepts disjoint suggestions in either order with the same result', () => {
    expect(acceptedBoth(['red', 'blue'])).toBe('a green cat and a gold cat');
    expect(acceptedBoth(['blue', 'red'])).toBe('a green cat and a gold cat');
  });

  it('relocates stale offsets to the nearest exact occurrence before replacing', () => {
    const draft = 'one fix; target; target';
    const item: TextSuggestion = {
      id: 'target', start_offset: 0, end_offset: 6, original_text: 'target',
      suggested_fix: 'done', status: 'pending',
    };
    const state = acceptSuggestion(createSuggestionEngine(draft, [item]), 'target');
    expect(state.draft).toBe('one fix; done; target');
    expect(state.suggestions[0]?.start_offset).toBe(9);
    expect(state.suggestions[0]?.status).toBe('accepted');
  });

  it('marks a suggestion stale if its original text no longer exists', () => {
    const item: TextSuggestion = {
      id: 'missing', start_offset: 0, end_offset: 3, original_text: 'old',
      suggested_fix: 'new', status: 'pending',
    };
    const state = acceptSuggestion(createSuggestionEngine('different', [item]), 'missing');
    expect(state.draft).toBe('different');
    expect(state.suggestions[0]?.status).toBe('stale');
  });

  it('marks overlapping pending ranges conflicted when a replacement is accepted', () => {
    const draft = 'abcdef';
    const first: TextSuggestion = { id: 'first', start_offset: 1, end_offset: 4, original_text: 'bcd', suggested_fix: 'X', status: 'pending' };
    const second: TextSuggestion = { id: 'second', start_offset: 3, end_offset: 5, original_text: 'de', suggested_fix: 'Y', status: 'pending' };
    const state = acceptSuggestion(createSuggestionEngine(draft, [first, second]), 'first');
    expect(state.draft).toBe('aXef');
    expect(state.suggestions[1]?.status).toBe('conflicted');
  });

  it('supports two fixes in the same sentence and updates the later offset', () => {
    const draft = 'The color is bad and the fit is poor.';
    const state = createSuggestionEngine(draft, [
      suggestion('color', draft, 'bad', 'not ideal'),
      suggestion('fit', draft, 'poor', 'uncomfortable'),
    ]);
    const afterFirst = acceptSuggestion(state, 'color');
    const adjusted = afterFirst.suggestions.find((item) => item.id === 'fit');
    expect(adjusted).toBeDefined();
    expect(afterFirst.draft.slice(adjusted?.start_offset, adjusted?.end_offset)).toBe('poor');
    const afterSecond = acceptSuggestion(afterFirst, 'fit');
    expect(afterSecond.draft).toBe('The color is not ideal and the fit is uncomfortable.');
  });

  it('undoes and redoes accept and dismiss actions', () => {
    const draft = 'bad tone';
    const initial = createSuggestionEngine(draft, [suggestion('fix', draft, 'bad', 'good')]);
    const accepted = acceptSuggestion(initial, 'fix');
    expect(accepted.draft).toBe('good tone');
    expect(undoSuggestionAction(accepted).draft).toBe(draft);
    expect(redoSuggestionAction(undoSuggestionAction(accepted)).draft).toBe('good tone');

    const dismissed = dismissSuggestion(initial, 'fix');
    expect(dismissed.suggestions[0]?.status).toBe('dismissed');
    const undoneDismissal = undoSuggestionAction(dismissed);
    expect(undoneDismissal.suggestions[0]?.status).toBe('pending');
    expect(redoSuggestionAction(undoneDismissal).suggestions[0]?.status).toBe('dismissed');
  });

  it('preserves Unicode and curly-quote offsets through replacements', () => {
    const draft = 'She said, “café” is 👩🏽‍💻-friendly.';
    const state = createSuggestionEngine(draft, [
      suggestion('quote', draft, '“café”', '“tea”'),
      suggestion('emoji-word', draft, 'friendly', 'welcoming'),
    ]);
    const afterFirst = acceptSuggestion(state, 'quote');
    const later = afterFirst.suggestions.find((item) => item.id === 'emoji-word');
    expect(afterFirst.draft).toBe('She said, “tea” is 👩🏽‍💻-friendly.');
    expect(afterFirst.draft.slice(later?.start_offset, later?.end_offset)).toBe('friendly');
    expect(acceptSuggestion(afterFirst, 'emoji-word').draft).toBe('She said, “tea” is 👩🏽‍💻-welcoming.');
  });
});

it('updates an accepted suggestion range to span its replacement text',()=>{const draft='small claim';const state=createSuggestionEngine(draft,[suggestion('claim',draft,'small','substantially longer')]);const accepted=acceptSuggestion(state,'claim');const result=accepted.suggestions[0];expect(accepted.draft.slice(result?.start_offset,result?.end_offset)).toBe('substantially longer')});
