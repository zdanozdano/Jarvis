// Zlecenia dla Claude Code w chmurze (zaplanowane zadanie z wyzwalaczem API na claude.ai/code/routines).
// Zmienne środowiska:
//   CLAUDE_ROUTINE_URL   – „Fire URL” zadania (…/v1/claude_code/routines/trig_…/fire)
//   CLAUDE_ROUTINE_TOKEN – token API tego zadania
// Jarvis nigdy nie wysyła zlecenia sam z siebie: najpierw propozycja, potem „tak” szefa (sprawdzane w kodzie).

let fetchImpl = (...a) => fetch(...a);
export const _setFetch = (f) => (fetchImpl = f);

export const delegateEnabled = () => Boolean(process.env.CLAUDE_ROUTINE_URL && process.env.CLAUDE_ROUTINE_TOKEN);

export function buildPayload({ task, repo }) {
  return [
    `Repozytorium: ${repo || '(nie wskazano – zapytaj szefa w podsumowaniu)'}`,
    '',
    String(task || '').trim(),
    '',
    '(Zlecenie przygotował Jarvis, asystent szefa, i wysłał je po zgodzie szefa.)',
  ].join('\n');
}

/** Wysyła zlecenie. Zwraca { sessionId, url }. */
export async function fireRoutine({ task, repo }) {
  if (!delegateEnabled()) throw new Error('Brak CLAUDE_ROUTINE_URL / CLAUDE_ROUTINE_TOKEN w ustawieniach serwera.');
  const res = await fetchImpl(process.env.CLAUDE_ROUTINE_URL.trim(), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.CLAUDE_ROUTINE_TOKEN.trim()}`,
      'anthropic-beta': 'experimental-cc-routine-2026-04-01',
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ text: buildPayload({ task, repo }) }),
  });
  let body = null;
  try { body = await res.json(); } catch { /* pusta odpowiedź */ }
  if (res.status === 401 || res.status === 403) throw new Error('Claude Code odrzucił token zlecenia (sprawdź CLAUDE_ROUTINE_TOKEN w Renderze).');
  if (res.status === 429) throw new Error('Limit zleceń dla Claude Code na tę godzinę – spróbuj za chwilę.');
  if (!res.ok) throw new Error(`Claude Code nie przyjął zlecenia (${res.status}${body?.error?.message ? `: ${body.error.message}` : ''}).`);
  return { sessionId: body?.claude_code_session_id || null, url: body?.claude_code_session_url || null };
}

/** Zapisuje zlecenie w historii (ostatnie 50). */
export function logDelegation(store, entry, now = new Date()) {
  const s = store.state;
  s.delegations ||= [];
  s.delegations.push({ ...entry, at: now.toISOString() });
  if (s.delegations.length > 50) s.delegations.splice(0, s.delegations.length - 50);
  store.save();
}
