import './styles.css';
import { CORPUS } from '../../src/core';
import { mountArena } from './arena';
import { mountGallery } from './gallery';
import { decodeChallenge } from '../../src/core/challenge';
import { mountBlind } from './blind';
import { mountCorpus } from './corpus';
import { mountHero } from './hero';
import { mountResults } from './results';
import { $ } from './util';

const base = import.meta.env.BASE_URL;

function theme() {
  const btn = $<HTMLButtonElement>('#theme');
  const isDark = () => document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  const sync = () => { btn.textContent = isDark() ? 'Light' : 'Dark'; btn.setAttribute('aria-label', isDark() ? 'Switch to light mode' : 'Switch to dark mode'); };
  btn.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('lure-theme', next); } catch { /* private mode */ }
    sync();
  });
  sync();
}

async function boot() {
  theme();
  $('#f-attacks').textContent = String(CORPUS.length);
  let recorded = [];
  try { recorded = await (await fetch(base + 'data/traces.json')).json(); } catch { /* none yet */ }
  const arena = mountArena(recorded, base);
  const fromHash = () => {
    if (!location.hash.startsWith('#challenge=')) return;
    const c = decodeChallenge(location.hash.slice('#challenge='.length));
    if (c) arena.openChallenge(c);
    else arena.badChallenge();
  };
  fromHash();
  addEventListener('hashchange', fromHash);
  try { mountGallery($('#gallery'), await (await fetch(base + 'data/gallery.json')).json(), arena.openRecorded); } catch { /* none yet */ }
  mountBlind();
  mountCorpus();
  void mountResults(base);
  void mountHero();
}
void boot();
