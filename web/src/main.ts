import './styles.css';
import { CORPUS } from '../../src/core';
import { mountArena } from './arena';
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
  mountArena(recorded, base);
  mountCorpus();
  void mountResults(base);
  void mountHero();
}
void boot();
