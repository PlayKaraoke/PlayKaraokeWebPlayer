import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, flush, closeAllApps, fakeFile } from './helpers/app-harness.mjs';

afterEach(closeAllApps);

const PT = { 'playkaraoke-language': 'pt', 'playkaraoke-hide-show-welcome': 'true' };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const song = (win, n) => ({ id: 't_' + n, file: fakeFile(win, n + '.zip'), code: null, artist: 'A', title: n, format: 'MP3+G', type: 'cdg', savedSemitones: 0 });
const hidden = ($, id) => $(id).classList.contains('hidden');
const files = (win, ...names) => names.map(n => fakeFile(win, n + '.zip'));
/** Zips com "RUIM" no nome não abrem. */
function breakFiles(win) {
  const original = win.loadKaraokeFile;
  win.loadKaraokeFile = async (f) => { if (/RUIM/.test(f.name)) throw new Error('zip ruim'); return original(f); };
}
async function startShow(ctx, ...singers) {
  const added = singers.map(([name, title]) => {
    const s = ctx.t.singerManager.addSinger(name);
    if (title) ctx.t.singerManager.addSongToSinger(s.id, false, song(ctx.win, title));
    return s;
  });
  ctx.t.actuallyEnableSingerMode();
  await flush();
  return added;
}

test('música que não abre: o player fica vazio (a anterior não toca de novo), e dá pra tentar outra vez', async () => {
  const { win, t, $ } = await createApp({ localStorage: PT });
  breakFiles(win);
  $('autoplay-toggle').checked = true;
  $('autoplay-delay-input').value = '0';
  await t.addFilesToQueue(files(win, 'A - Boa', 'B - RUIM', 'C - Outra')); await flush();
  await t.engine.play(); t.engine.finish(); await flush(20);
  assert.equal(t.mode, null);
  assert.equal(t.engine.isPlaying(), false);
  assert.equal($('play-btn').disabled, true);
  assert.equal(hidden($, 'error-banner'), false);
  assert.deepEqual(Array.from(t.playlist, p => p.title), ['RUIM', 'Outra']);
  $('next-btn').click(); await flush();
  assert.equal(t.engine.loadedBuffers.at(-1).name, 'C - Outra.zip');
});

test('Modo Show: música do próximo não abre — a vez é dele, sem tocar nem registrar a do anterior', async () => {
  const ctx = await createApp({ localStorage: PT });
  const { win, t, $ } = ctx;
  breakFiles(win);
  $('autoplay-toggle').checked = true;
  $('quick-second-screen-btn').click(); await flush();
  await startShow(ctx, ['Ana', 'Boa'], ['Bia', 'RUIM']);
  await t.engine.play(); t.engine.finish(); await flush(20);
  assert.equal(t.singerManager.getCurrentSinger().name, 'Bia');
  assert.equal(t.mode, null);
  assert.deepEqual(Array.from(t.showHistory, h => h.cantor), ['Ana']);
  // A segunda tela termina no cartão da Bia (o 'clear' não pode vir depois dele).
  const shown = win.__sentToSecondScreen().filter(m => ['clear', 'countdown-start'].includes(m.type)).at(-1);
  assert.equal(shown.type, 'countdown-start');
  assert.equal(shown.singer.name, 'Bia');
  $('cd-skip-btn').click(); await flush(10); // "Começar agora" tenta de novo, sem tocar a errada
  assert.equal(t.engine.isPlaying(), false);
});

test('tom no Gerenciar cantores vale para a música já carregada', async () => {
  const ctx = await createApp({ localStorage: PT });
  const { win, t } = ctx;
  const [ana] = await startShow(ctx, ['Ana', 'Boa']);
  win.document.querySelector('.singer-playlist-item').click();
  const plus = () => win.document.querySelectorAll('.mini-pitch button')[1];
  plus().click(); plus().click(); await flush();
  assert.equal(ana.songs[0].savedSemitones, 2);
  assert.equal(t.engine.getPitchSemitones(), 2);
});

test('depois do Parar, a música da fila volta a oferecer "Tocar"', async () => {
  const { win, t, $ } = await createApp({ localStorage: PT });
  await t.addFilesToQueue(files(win, 'A - Um')); await flush();
  win.document.querySelector('.playlist-item').click();
  assert.equal(hidden($, 'tm-play-btn'), true, 'já carregada');
  $('tm-cancel-btn').click();
  await t.engine.play(); $('stop-btn').click(); await flush();
  win.document.querySelector('.playlist-item').click();
  assert.equal(hidden($, 'tm-play-btn'), false);
  $('tm-play-btn').click(); await flush();
  assert.equal(t.engine.isPlaying(), true);
});

test('soltar arquivos com a pergunta "Pra quem?" aberta não perde nenhum', async () => {
  const ctx = await createApp({ localStorage: PT });
  const { win, t, $ } = ctx;
  const [ana] = await startShow(ctx, ['Ana']);
  t.addFilesToQueue(files(win, 'A - Um', 'A - Dois')); await flush();
  t.addFilesToQueue(files(win, 'A - Tres')); await flush();
  for (let i = 0; i < 3; i++) { win.document.querySelector('#singer-picker-list .opt').click(); await flush(); }
  assert.deepEqual(Array.from(ana.songs, s => s.title).sort(), ['Dois', 'Tres', 'Um']);
  assert.equal(hidden($, 'singer-picker-backdrop'), true);
});

test('F5: a segunda tela que já estava aberta volta a receber tudo', async () => {
  const { win, t, $ } = await createApp({ localStorage: PT });
  assert.ok(win.__sentToSecondScreen().some(m => m.type === 'main-ready'));
  await t.addFilesToQueue(files(win, 'A - Um')); await flush();
  const from = (origin) => {
    const e = new win.Event('message');
    Object.assign(e, { origin, data: { type: 'playkaraoke-second-screen' }, source: { closed: false, focus() {}, close() { this.closed = true; } } });
    win.dispatchEvent(e);
  };
  from('https://outro-site.example');
  assert.equal($('quick-second-screen-btn').classList.contains('on'), false);
  from('http://localhost'); await flush();
  assert.equal($('quick-second-screen-btn').classList.contains('on'), true);
  const types = win.__sentToSecondScreen().map(m => m.type);
  assert.ok(types.indexOf('clear') !== -1 && types.lastIndexOf('init-cdg') > types.indexOf('clear'));
});

test('autoplay, aplausos, ambiente, volumes, cores e lista compacta sobrevivem ao F5', async () => {
  const a = await createApp({ localStorage: PT });
  const checks = ['autoplay-toggle', 'applause-toggle', 'ambient-toggle', 'custom-colors-toggle', 'compact-list-toggle'];
  const values = { 'volume-slider': '33', 'ambient-volume-slider': '12', 'autoplay-delay-input': '5', 'color-text': '#ff0000' };
  for (const id of checks) { a.$(id).checked = true; a.$(id).dispatchEvent(new a.win.Event('change')); }
  for (const [id, v] of Object.entries(values)) { a.$(id).value = v; a.$(id).dispatchEvent(new a.win.Event('input')); }
  const saved = Object.fromEntries(Object.keys(a.win.localStorage).map(k => [k, a.win.localStorage.getItem(k)]));

  const b = await createApp({ localStorage: saved });
  for (const id of checks) assert.equal(b.$(id).checked, true, id);
  for (const [id, v] of Object.entries(values)) assert.equal(b.$(id).value, v, id);
  assert.equal(b.t.engine.getVolume(), 0.33);
  assert.equal(b.$('volume-pct').textContent, '33%');
  assert.ok(b.$('quick-autoplay-btn').classList.contains('on'));
  assert.ok(b.win.document.body.classList.contains('compact'));
});

test('ajustes salvos corrompidos: o app abre nos padrões', async () => {
  for (const bad of ['{oi', 'null', '{"autoplay":"sim","volume":7,"colorText":""}']) {
    const { $ } = await createApp({ localStorage: { ...PT, 'playkaraoke-playback-settings-v1': bad } });
    assert.equal($('autoplay-toggle').checked, false);
    assert.equal($('volume-slider').value, '90');
  }
});

test('"Próximo a cantar" por mesa: tela de espera e o que é salvo já saem certos', async () => {
  const { win, t } = await createApp({ localStorage: PT });
  const sm = t.singerManager;
  sm.setRotationMode('table');
  for (const [n, table] of [['A1', 1], ['A2', 1], ['X'], ['Y'], ['A3', 1]]) sm.addSinger(n, { table });
  t.actuallyEnableSingerMode(); await flush();
  sm.completeTurn(sm.getCurrentSinger().id, { id: 'x' });
  sm.completeTurn(sm.getCurrentSinger().id, { id: 'x' }); await flush();
  const a3 = sm.getAllSingers().find(s => s.name === 'A3');
  sm.moveSingerNext(a3.id); await flush();
  assert.equal(win.document.querySelector('#cd-upcoming-list .name-badge').textContent, 'A3');
  assert.equal(JSON.parse(win.localStorage.getItem('playkaraoke-singers-v1')).forcedNextId, a3.id);
});

test('Iniciar o Modo Show com músicas na fila pede confirmação', async () => {
  const { win, t, $ } = await createApp({ localStorage: PT });
  await t.addFilesToQueue(files(win, 'A - Um')); await flush();
  $('show-mode-btn').click(); await flush();
  assert.equal(hidden($, 'generic-confirm-backdrop'), false);
  $('generic-confirm-cancel-btn').click(); await flush();
  assert.equal(hidden($, 'rotation-mode-backdrop'), true);
  assert.equal(t.playlist.length, 1);
  $('show-mode-btn').click(); await flush();
  $('generic-confirm-ok-btn').click(); await flush();
  assert.equal(hidden($, 'rotation-mode-backdrop'), false);
});

test('música escolhida às pressas no fim da anterior: sem contagem por cima', async () => {
  const { win, t, $ } = await createApp({ localStorage: PT });
  $('autoplay-toggle').checked = true;
  await t.addFilesToQueue(files(win, 'A - Um', 'B - Dois', 'C - Tres')); await flush();
  await t.engine.play();
  const original = win.loadKaraokeFile;
  win.loadKaraokeFile = async (f) => { await wait(/Dois/.test(f.name) ? 60 : 20); return original(f); };
  t.engine.finish(); await wait(5);
  t.selectTrack(1, { autoplay: true }); await wait(150);
  assert.equal(t.playlist[t.currentIndex].title, 'Tres');
  assert.equal(t.engine.isPlaying(), true);
  assert.equal(hidden($, 'countdown-overlay'), true);
});

test('remover a música atual carrega a seguinte no tom salvo dela', async () => {
  const { win, t } = await createApp({ localStorage: PT });
  await t.addFilesToQueue(files(win, 'A - Um', 'B - Dois')); await flush();
  t.playlist[1].savedSemitones = -3;
  t.removeFromPlaylist(0); await flush();
  assert.equal(t.engine.getPitchSemitones(), -3);
});

test('Esc fecha só a janela da frente; Cancelar das boas-vindas funciona', async () => {
  const { win, $ } = await createApp({ localStorage: { 'playkaraoke-language': 'pt' } });
  const esc = () => win.document.body.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  $('settings-btn').click();
  $('pads-restore-btn').click(); await flush(); // confirmação por cima das Configurações
  esc();
  assert.equal(hidden($, 'generic-confirm-backdrop'), true);
  assert.equal(hidden($, 'settings-modal-backdrop'), false);
  esc();
  assert.equal(hidden($, 'settings-modal-backdrop'), true);
  // Toda janela tem um Cancelar/✕ que o Esc consegue usar.
  for (const m of win.document.querySelectorAll('.modal-back')) assert.ok(m.querySelector('[id$="cancel-btn"], [id$="close-btn"]'), m.id);
  $('show-mode-btn').click(); await flush();
  assert.equal(hidden($, 'show-mode-welcome-backdrop'), false);
  $('welcome-cancel-btn').click();
  assert.equal(hidden($, 'show-mode-welcome-backdrop'), true);
});

test('linhas da fila e do rodízio abrem com Tab + Enter', async () => {
  const ctx = await createApp({ localStorage: PT });
  const { win, t, $ } = ctx;
  const enter = (node) => { node.focus(); node.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); };
  await t.addFilesToQueue(files(win, 'A - Um')); await flush();
  enter(win.document.querySelector('.playlist-item .row-key'));
  assert.equal(hidden($, 'track-modal-backdrop'), false);
  assert.ok($('track-modal-backdrop').contains(win.document.activeElement));
  $('tm-cancel-btn').click();
  await startShow(ctx, ['Ana'], ['Bia']);
  enter(win.document.querySelectorAll('.singer-playlist-item .row-key')[1]);
  assert.equal($('detail-singer-name').textContent, 'Bia');
});
