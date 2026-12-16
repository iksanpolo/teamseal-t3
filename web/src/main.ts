import './styles.css';
import { createQaClient, type BatchResult } from './qa.ts';
import { parseLiveSnapshot, type LiveSnapshot } from './traction.ts';
import { cardUrl, checkUrl, createBuilderCode, makeCard, readCard, readCheckCode, shareLinks, telegramInvite, type Card } from './card.ts';
import { downloadCard } from './card-image.ts';
import { downloadProof, liveProof, qaProof } from './proof.ts';
import { startLiveOnboarding } from './live-onboarding.ts';

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const text = (id: string, value: string | number) => { byId(id).textContent = String(value); };
const input = (id: string) => byId<HTMLInputElement>(id);
const button = (id: string) => byId<HTMLButtonElement>(id);
const showTime = (id: string, stamp?: string) => {
  const time = byId<HTMLTimeElement>(id);
  time.textContent = stamp ?? '—';
  if (stamp) time.dateTime = stamp;
  else time.removeAttribute('datetime');
};
const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.';
const qa = createQaClient();
const sealForm = byId<HTMLFormElement>('seal-form');
const sealButton = sealForm.querySelector('button')!;
const matchForm = byId<HTMLFormElement>('match-form');
const matchButton = matchForm.querySelector('button')!;
let sealing = false;
let instantCode: string | null = null;

function renderQa() {
  const { did, credits } = qa.profile;
  const mandate = qa.mandate;
  text('profile-status', did ? `DID status: Sealed in QA · ${did} · revision ${qa.revision}` : 'DID status: Not sealed');
  text('qa-balance', credits);
  text('grant-status', { 'not-issued': 'Not issued', active: 'Active · QA', revoked: 'Revoked · QA' }[mandate.status]);
  text('mandate-functions', mandate.functions.join(', '));
  text('mandate-paths', mandate.profilePaths.length);
  text('mandate-egress', mandate.egressHosts.length);
  matchButton.disabled = mandate.status !== 'active' || !credits || sealing;
  button('revoke').disabled = mandate.status !== 'active' || sealing;
  button('reseal').disabled = !did || sealing;
  button('enable-grant').hidden = mandate.status !== 'revoked';
  button('enable-grant').disabled = mandate.status !== 'revoked' || sealing;
  button('instant-check').disabled = !instantCode || matchButton.disabled;
  button('instant-seal').hidden = !instantCode || !!did;
  if (instantCode) text('instant-hint', !did ? 'Seal a synthetic QA profile above to check this code.' : mandate.status === 'revoked' ? 'The current QA grant is revoked.' : !credits ? 'No QA credits remaining.' : 'Run one simulated check for one demo credit. No real identity is resolved.');
  const snapshot = qa.snapshot();
  text('qa-dids', snapshot.hashedUniqueDids);
  text('qa-checks', snapshot.totalMatchChecks);
  text('qa-credits', snapshot.creditsConsumed);
  showTime('qa-time', snapshot.snapshotUtc);
}

sealForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (sealing) return;
  sealing = true;
  sealButton.disabled = true;
  renderQa();
  try {
    await qa.seal(input('did').value.trim());
    renderResults({ ranked: [], skipped: [] });
    text('mandate-feedback', '');
    text('seal-feedback', 'QA profile sealed.');
    text('match-feedback', qa.profile.credits ? 'One demo credit per completed check.' : 'No QA credits remaining for this profile.');
  } catch (error) { text('seal-feedback', message(error)); }
  finally { sealing = false; sealButton.disabled = false; renderQa(); }
});

function renderResults({ ranked, skipped }: BatchResult, publicCode?: string) {
  byId('ranked-rows').replaceChildren(...ranked.map((row, index) => {
    const tr = document.createElement('tr');
    for (const value of [index + 1, publicCode ?? row.did, row.score]) {
      tr.insertCell().textContent = String(value);
    }
    return tr;
  }));
  byId('ranked-table').hidden = !ranked.length;
  byId('skipped-lines').replaceChildren(...skipped.map(row => {
    const li = document.createElement('li');
    li.textContent = `Line ${row.line}: ${row.reason}`;
    return li;
  }));
  byId('skipped-lines').hidden = !skipped.length;
}

function runBatch(value: string, publicCode?: string) {
  if (sealing) return;
  try {
    const result = qa.batch(value);
    renderResults(result, publicCode);
    const n = result.ranked.length;
    text('match-feedback', `${n} completed · ${n} QA credits debited · ${result.skipped.length} skipped.${qa.profile.credits ? '' : ' No QA credits remaining.'}`);
  } catch (error) {
    renderResults({ ranked: [], skipped: [] });
    text('match-feedback', message(error));
  }
  renderQa();
}

matchForm.addEventListener('submit', event => {
  event.preventDefault();
  runBatch(byId<HTMLTextAreaElement>('peer').value);
});
button('instant-check').addEventListener('click', () => {
  if (instantCode) runBatch(`did:example:${instantCode}`, instantCode);
});
button('instant-seal').addEventListener('click', () => input('did').focus());
button('revoke').addEventListener('click', () => {
  qa.revoke();
  renderQa();
  text('mandate-feedback', 'Grant revoked. No more QA checks can run for this profile until explicitly enabled.');
});
button('reseal').addEventListener('click', () => {
  qa.reseal();
  renderResults({ ranked: [], skipped: [] });
  text('match-feedback', 'One demo credit per completed check.');
  renderQa();
  text('mandate-feedback', `Profile resealed at revision ${qa.revision}. Grant and credits unchanged.`);
});
button('enable-grant').addEventListener('click', () => {
  qa.enableGrant();
  renderQa();
  text('mandate-feedback', 'QA grant enabled with check-match access only.');
});

const liveUrl: string | undefined = import.meta.env.VITE_TRACTION_URL;
let loading = false;
let liveSnapshot: LiveSnapshot | null = null;
async function refreshLive() {
  if (!liveUrl || loading) return;
  loading = true;
  liveSnapshot = null;
  button('export-live').disabled = true;
  button('refresh-live').disabled = true;
  text('live-state', 'Loading live snapshot');
  text('live-note', 'Requesting public aggregate data.');
  for (const id of ['live-dids', 'live-checks', 'live-credits']) text(id, '—');
  text('credit-coverage', '');
  showTime('live-time');
  try {
    const response = await fetch(liveUrl, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Snapshot request failed.');
    const snapshot = parseLiveSnapshot(await response.json());
    text('live-state', 'Live snapshot');
    text('live-note', 'Public aggregate from the configured live source.');
    showTime('live-time', snapshot.snapshotUtc);
    text('live-dids', snapshot.hashedUniqueDids);
    text('live-checks', snapshot.totalChecks);
    const { creditsConsumedBaseUnits: credits, checksWithKnownCredits: known, totalChecks: total } = snapshot;
    const complete = total > 0 && credits !== null && known === total;
    text('live-credits', complete ? credits : '—');
    text('credit-coverage', complete ? 'Base units' : total === 0 ? 'No checks yet' : `Incomplete: ${known}/${total} checks report credits`);
    liveSnapshot = snapshot;
    button('export-live').disabled = false;
  } catch {
    text('live-state', 'Live unavailable');
    text('live-note', 'Could not load a valid live snapshot. No demo data is substituted.');
  } finally { loading = false; button('refresh-live').disabled = false; }
}
button('refresh-live').hidden = !liveUrl;
button('refresh-live').addEventListener('click', refreshLive);
button('export-live').addEventListener('click', () => {
  if (liveSnapshot) downloadProof(liveProof(liveSnapshot));
});
button('export-qa').addEventListener('click', () => downloadProof(qaProof(qa.snapshot())));

const cardForm = byId<HTMLFormElement>('card-form');
const shareUrl = input('share-url');
const shareNote = 'Social sharing requires the site to be deployed on public HTTPS. This preview link is local only.';
let socialReady = false;
let generatedCard: Card | null = null;

function renderCard(container: HTMLElement, card: Card, heading: 'h1' | 'h2') {
  const line = (tag: string, value: string, className = '') => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = value;
    return node;
  };
  container.replaceChildren(
    line('p', `TERMINAL 3 / ${card.team}`, 'eyebrow'),
    line(heading, 'Looking for Teammate'),
    line('p', `Open role: ${card.role}`),
    line('p', `Key skills: ${card.skills}`),
    line('p', 'X @terminal3io · Telegram @terminal3developer', 'tags'),
  );
  if (card.code) {
    const link = document.createElement('a');
    link.className = 'card-check';
    link.href = checkUrl(location.href, card.code).href;
    link.textContent = 'Open instant QA check';
    const actions = document.createElement('div');
    actions.className = 'actions card-community';
    actions.append(link);
    for (const [label, href] of [
      ['Share to Telegram', telegramInvite(new URL(link.href)).href],
      ['@terminal3developer', 'https://t.me/terminal3developer'],
      ['@terminal3io', 'https://x.com/terminal3io'],
    ]) {
      const external = document.createElement('a');
      external.className = 'card-check';
      external.href = href;
      external.textContent = label;
      external.target = '_blank';
      external.rel = 'noopener noreferrer';
      actions.append(external);
    }
    container.append(line('p', 'T3-Verified Builder · QA preview (not verified)', 'card-badge'), actions);
  }
}
cardForm.addEventListener('input', () => {
  generatedCard = null;
  byId('card-preview').hidden = true;
  byId('share-controls').hidden = true;
  byId('empty-card').hidden = false;
  text('card-feedback', '');
});
cardForm.addEventListener('submit', event => {
  event.preventDefault();
  try {
    const card = makeCard({ ...Object.fromEntries(new FormData(cardForm)), code: createBuilderCode() });
    const local = cardUrl(location.href, card);
    const configured = import.meta.env.VITE_PUBLIC_WEB_URL;
    const url = configured ? cardUrl(configured, card) : local;
    generatedCard = card;
    const preview = byId('card-preview');
    renderCard(preview, card, 'h2');
    preview.hidden = false;
    byId('empty-card').hidden = true;
    byId('share-controls').hidden = false;
    text('card-feedback', 'Card generated. Review it before sharing.');
    const x = byId<HTMLAnchorElement>('x-link');
    const telegram = byId<HTMLAnchorElement>('telegram-link');
    try {
      const social = shareLinks(card, url);
      x.href = social.x.href;
      telegram.href = social.telegram.href;
      socialReady = true;
    } catch {
      x.removeAttribute('href'); telegram.removeAttribute('href'); socialReady = false;
    }
    x.hidden = telegram.hidden = !socialReady;
    shareUrl.value = socialReady ? url.href : local.href;
    input('instant-url').value = checkUrl(shareUrl.value, card.code!).href;
    text('share-note', socialReady ? 'Review and post in your chosen app. Nothing is posted automatically.' : shareNote);
  } catch (error) { text('card-feedback', message(error)); }
});
button('copy-link').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(shareUrl.value);
    text('share-note', socialReady ? 'Public card link copied.' : `Local preview link copied. ${shareNote}`);
  } catch {
    shareUrl.focus(); shareUrl.select();
    text('share-note', 'Clipboard access unavailable. Copy the selected link manually.');
  }
});

button('download-card').addEventListener('click', () => {
  if (!generatedCard) return;
  try { downloadCard(generatedCard); }
  catch (error) { text('share-note', message(error)); }
});

let workbenchStarted = false;
function showRoute() {
  const shared = location.hash.startsWith('#card=');
  byId('shared-page').hidden = !shared;
  byId('workbench-page').hidden = shared;
  byId('nav').hidden = shared;
  document.title = shared ? 'Looking for Teammate · TeamSeal' : 'TeamSeal · Terminal 3 workbench';
  if (shared) {
    const container = byId('shared-card');
    try {
      renderCard(container, readCard(location.hash)!, 'h1');
      text('shared-feedback', '');
    } catch {
      container.replaceChildren();
      text('shared-feedback', 'This card link is invalid or incomplete.');
    }
  } else {
    if (!workbenchStarted) {
      workbenchStarted = true;
      sealForm.inert = false;
      matchForm.inert = false;
      cardForm.inert = false;
      button('export-qa').disabled = false;
      void refreshLive();
    }
    const incomingCheck = location.hash.startsWith('#check=');
    const previous = instantCode;
    try { instantCode = readCheckCode(location.hash); }
    catch { instantCode = null; }
    byId('instant-panel').hidden = !incomingCheck;
    button('instant-check').hidden = !instantCode;
    if (previous !== instantCode) {
      renderResults({ ranked: [], skipped: [] });
      text('match-feedback', 'One demo credit per completed check.');
    }
    if (incomingCheck) {
      text('instant-code', instantCode ? `Public code: ${instantCode}` : 'Invalid public builder code.');
      if (!instantCode) text('instant-hint', 'No check can be run from this link.');
      byId('instant-title').focus();
    }
    renderQa();
  }
}
window.addEventListener('hashchange', showRoute);
startLiveOnboarding();
showRoute();
