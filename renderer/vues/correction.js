// Un seul passage en saisie. Les actions qui consomment son texte attendent le même accusé de sauvegarde.
import { api, notice } from '../ui.js';

let draft = null;

export function commitCorrection() {
  const edit = draft;
  if (!edit) return true;
  if (edit.pending) return edit.pending;
  if (edit.field.value.trim() === edit.row.texte.trim()) {
    edit.close(edit.row);
    return true;
  }
  edit.field.readOnly = true;
  edit.pending = (async () => {
    try {
      const transcription = await api.corrigerTexte(edit.item.id, {
        type: 'edit', id: edit.row.id, texte: edit.field.value, version: edit.version, revision: edit.revision
      });
      edit.item.transcription = transcription;
      edit.close(transcription.segments.find(row => row.id === edit.row.id) || edit.row);
      edit.saved(transcription);
      return true;
    } catch (error) {
      edit.field.readOnly = false;
      edit.field.focus({ preventScroll: true });
      notice(error.message);
      return false;
    } finally {
      edit.pending = null;
    }
  })();
  return edit.pending;
}

export function afterCorrection(action) {
  return (...args) => {
    const saved = commitCorrection();
    if (saved === true) return action(...args);
    return saved.then(ok => { if (ok) return action(...args); });
  };
}

function caretOnText(passage, event, word) {
  const range = document.createRange();
  range.selectNodeContents(passage);
  const position = document.caretPositionFromPoint?.(event.clientX, event.clientY);
  if (position && passage.contains(position.offsetNode)) {
    range.setEnd(position.offsetNode, position.offset);
  } else {
    const point = document.caretRangeFromPoint?.(event.clientX, event.clientY);
    if (point && passage.contains(point.startContainer)) range.setEnd(point.startContainer, point.startOffset);
    else if (word) range.setEndBefore(word);
    else return 0;
  }
  // Les fragments du moteur peuvent porter une espace initiale que le texte éditable a déjà retirée.
  return Math.max(0, range.toString().length - (passage.textContent.length - passage.textContent.trimStart().length));
}

export function bindPassageReading({ segments, item, video, anonymous, renderWords, saved, signal }) {
  const player = video.closest('.player');
  let playback, opening = 0, tabbing = false;
  signal.addEventListener('abort', () => clearTimeout(playback), { once: true });

  async function open(passage, time, caret) {
    clearTimeout(playback);
    if (anonymous || passage.contains(draft?.field || null)) return;
    const request = ++opening;
    if (!await commitCorrection() || signal.aborted || request !== opening || !passage.isConnected) return;
    const row = item.transcription.segments.find(segment => segment.id === passage.dataset.segment);
    if (!row) return;
    video.pause();
    video.currentTime = time;
    const field = document.createElement('textarea');
    field.setAttribute('aria-label', 'Corriger ce passage');
    field.value = row.texte;
    const edit = {
      item, row, field, saved, version: item.transcription.version || 'legacy',
      revision: item.transcription.correction?.revision || 0,
      close(updated) {
        const refocus = document.activeElement === field;
        draft = null;
        passage.innerHTML = renderWords(updated);
        if (refocus) passage.focus({ preventScroll: true });
      }
    };
    draft = edit;
    passage.replaceChildren(field);
    field.focus({ preventScroll: true });
    const offset = Math.min(caret, field.value.length);
    field.setSelectionRange(offset, offset);
    field.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    field.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !edit.pending) {
        event.preventDefault();
        edit.close(row);
      }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        commitCorrection();
      }
    });
  }

  const outside = node => draft && !draft.field.contains(node) && !player.contains(node);
  document.addEventListener('pointerdown', () => { tabbing = false; }, { capture: true, signal });
  document.addEventListener('keydown', event => { tabbing = event.key === 'Tab'; }, { capture: true, signal });
  document.addEventListener('focusin', event => {
    if (tabbing && outside(event.target)) commitCorrection();
  }, { signal });
  document.addEventListener('click', event => {
    // Pour un autre passage, attendre de distinguer l’écoute du double-clic de correction.
    if (outside(event.target) && !event.target.closest('.passage')) commitCorrection();
  }, { capture: true, signal });

  segments.addEventListener('click', event => {
    const target = event.target.closest('[data-seek]');
    if (!target || event.target.closest('textarea') || event.detail > 1 || !getSelection().isCollapsed) return;
    clearTimeout(playback);
    playback = setTimeout(async () => {
      if (!await commitCorrection() || signal.aborted) return;
      video.currentTime = Number(target.dataset.seek);
      video.play().catch(() => {});
    }, target.closest('.passage') ? 250 : 0);
  });
  segments.addEventListener('dblclick', event => {
    const passage = event.target.closest('.passage');
    if (!passage || event.target.closest('textarea') || anonymous) return;
    const word = event.target.closest('.timed-word');
    const caret = caretOnText(passage, event, word);
    event.preventDefault();
    getSelection()?.removeAllRanges();
    open(passage, Number((word || passage).dataset.seek), caret);
  });
  segments.addEventListener('keydown', event => {
    const passage = event.target.closest('.passage');
    if (passage && !event.target.matches('textarea') && (event.key === 'Enter' || event.key === 'F2')) {
      event.preventDefault();
      open(passage, Number(passage.dataset.seek), 0);
    }
  });
}
