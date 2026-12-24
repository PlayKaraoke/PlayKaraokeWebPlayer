/** Barra de avisos dentro do app (pílula, aba Avisos, fila, segunda tela).
 * A barra só é desenhada na segunda tela (pedido do Jorge, desempenho): aqui
 * os testes leem o estado enviado a ela. */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, flush, closeAllApps } from './helpers/app-harness.mjs';

afterEach(closeAllApps);
const PT = { 'playkaraoke-language': 'pt' };
const sentTickers = (win) => win.__sentToSecondScreen().filter(m => m.type === 'ticker');
/** Texto que a segunda tela mostraria agora ('' = barra escondida). */
function shown(win) {
  const m = sentTickers(win).at(-1);
  if (!m || !m.state.on || !m.state.segments.length) return '';
  return m.state.segments.map(sg => sg.parts.map(p => p.text).join('')).join('   |   ');
}
async function openSecond({ win, $ }) { $('quick-second-screen-btn').click(); win.__fromSecondScreen({ type: 'ready' }); await flush(); }
function setVal(win, input, value, ev = 'change') { input.value = value; input.dispatchEvent(new win.Event(ev)); }
function check(win, input, on) { input.checked = on; input.dispatchEvent(new win.Event('change')); }

test('pílula liga a barra; sem nenhum item com texto ela fica escondida', async () => {
  const ctx = await createApp({ localStorage: PT }); const { win, $ } = ctx;
  await openSecond(ctx);
  $('quick-ticker-btn').click(); await flush();
  assert.ok($('quick-ticker-btn').classList.contains('on'));
  assert.equal(shown(win), ''); // sem Modo Show e sem textos
  check(win, $('ticker-text1-toggle'), true);
  setVal(win, $('ticker-text1-input'), 'Promoção'); await flush();
  assert.equal(shown(win), 'Promoção');
  $('quick-ticker-btn').click(); await flush();
  assert.equal(shown(win), '', 'pílula desligada não esconde');
  assert.equal($('stage').querySelector('.ticker'), null, 'barra desenhada na tela do operador');
});

test('configurações sobrevivem a reabrir o app', async () => {
  const a = await createApp({ localStorage: PT });
  a.$('quick-ticker-btn').click();
  setVal(a.win, a.$('ticker-upcoming-count'), '5');
  setVal(a.win, a.$('ticker-size-select'), 'large');
  setVal(a.win, a.$('ticker-text2-input'), 'Insta *@casa*');
  await flush();
  const saved = a.win.localStorage.getItem('playkaraoke-ticker-settings-v1');
  const b = await createApp({ localStorage: { ...PT, 'playkaraoke-ticker-settings-v1': saved } });
  assert.ok(b.$('quick-ticker-btn').classList.contains('on'));
  assert.equal(b.$('ticker-upcoming-count').value, '5');
  assert.equal(b.$('ticker-size-select').value, 'large');
  assert.equal(b.$('ticker-text2-input').value, 'Insta *@casa*');
});

// ---- Próximos a cantar (Task 3) ----
import { fakeFile } from './helpers/app-harness.mjs';
function song(win, name) {
  const [artist, title] = name.replace('.zip', '').split(' - ');
  return { id: 'track_' + name, file: fakeFile(win, name), code: null, artist, title, format: 'MP3+G', type: 'cdg', savedSemitones: 0 };
}
async function showWith3Singers(extraStorage = {}) {
  const ctx = await createApp({ localStorage: { ...PT, 'playkaraoke-hide-show-welcome': 'true', ...extraStorage } });
  const { win, t } = ctx;
  for (const name of ['Ana', 'Bia', 'Caio']) {
    t.singerManager.addSinger(name);
    const id = t.singerManager.getAllSingers().find(s => s.name === name).id;
    t.singerManager.addSongToSinger(id, false, song(win, `${name} - Musica1.zip`));
  }
  t.actuallyEnableSingerMode();
  await flush();
  return ctx;
}

test('mostra a quantidade escolhida, ou os que existem', async () => {
  const ctx = await showWith3Singers(); const { $, win } = ctx; await openSecond(ctx);
  $('quick-ticker-btn').click(); setVal(win, $('ticker-upcoming-count'), '1'); await flush();
  assert.equal(shown(win), 'Próximo a cantar: 2 Bia'); // atual é a Ana
  setVal(win, $('ticker-upcoming-count'), '5'); await flush();
  assert.equal(shown(win), 'Próximos a cantar: 2 Bia · 3 Caio'); // só existem 2 próximos
});

test('mudança na fila que não muda o texto não reenvia (não reinicia a animação)', async () => {
  const ctx = await showWith3Singers(); const { t, $, win } = ctx; await openSecond(ctx);
  $('quick-ticker-btn').click(); await flush();
  assert.ok(shown(win).includes('Bia'), 'barra sem os próximos');
  const n = sentTickers(win).length;
  const bia = t.singerManager.getAllSingers().find(s => s.name === 'Bia');
  t.singerManager.addSongToSinger(bia.id, false, song(win, 'Bia - Musica3.zip')); await flush();
  assert.equal(sentTickers(win).length, n);
});

test('renomear cantor atualiza a barra; trocar idioma troca o rótulo', async () => {
  const ctx = await showWith3Singers(); const { t, $, win } = ctx; await openSecond(ctx);
  $('quick-ticker-btn').click(); setVal(win, $('ticker-upcoming-count'), '1'); await flush();
  const bia = t.singerManager.getAllSingers().find(s => s.name === 'Bia');
  t.singerManager.renameSinger(bia.id, 'Beatriz'); await flush();
  assert.equal(shown(win), 'Próximo a cantar: 2 Beatriz');
  win.i18n.setLanguage('en'); await flush();
  assert.equal(shown(win), 'Next up: 2 Beatriz');
});

test('localStorage corrompido ou quantidade 9 cai nos padrões/limite', async () => {
  const a = await createApp({ localStorage: { ...PT, 'playkaraoke-ticker-settings-v1': '{lixo' } });
  assert.equal(a.$('ticker-upcoming-count').value, '3');
  const b = await createApp({ localStorage: { ...PT, 'playkaraoke-ticker-settings-v1': JSON.stringify({ upcomingCount: 9, bg: 'red', size: 'xl' }) } });
  assert.equal(b.$('ticker-upcoming-count').value, '5');
  assert.equal(b.$('ticker-bg-input').value, '#000000');
  assert.equal(b.$('ticker-size-select').value, 'medium');
});

// ---- Segunda tela (Task 4) ----
test('segunda tela recebe a barra ao mudar, sem repetir o mesmo estado, e de novo no ready', async () => {
  const ctx = await createApp({ localStorage: PT });
  const { win, $ } = ctx;
  await openSecond(ctx);
  const tickers = () => sentTickers(win);
  const before = tickers().length;
  check(win, $('ticker-text1-toggle'), true);
  setVal(win, $('ticker-text1-input'), 'Oi'); await flush();
  $('quick-ticker-btn').click(); await flush();
  const last = tickers().at(-1);
  assert.ok(last.state.on);
  assert.equal(last.state.segments[0].parts[0].text, 'Oi');
  const n = tickers().length;
  assert.ok(n > before);
  setVal(win, $('ticker-upcoming-count'), '4'); await flush(); // sem Modo Show: não muda o estado
  assert.equal(tickers().length, n, 'reenviou estado igual');
  win.__fromSecondScreen({ type: 'ready' }); await flush();
  assert.equal(tickers().length, n + 1, 'não reenviou no ready');
});

// ---- Pílulas como ícones (Task 5) ----
test('pílulas são só ícone, com nome acessível traduzido, na ordem combinada', async () => {
  const { $ } = await createApp({ localStorage: PT });
  for (const id of ['quick-second-screen-btn', 'quick-autoplay-btn', 'quick-applause-btn', 'quick-ambient-btn', 'quick-ticker-btn']) {
    const b = $(id);
    assert.ok(b.querySelector('svg'), id + ' sem ícone');
    assert.equal(b.textContent.trim(), '', id + ' ainda tem texto visível');
    assert.ok(b.getAttribute('aria-label'), id + ' sem aria-label');
    assert.equal(b.getAttribute('title'), null, id + ' com title (dica dupla)');
  }
  const order = Array.from($('quick-ticker-btn').closest('header').querySelectorAll('.pill, #show-mode-btn, #settings-btn'), e => e.id);
  assert.deepEqual(order, ['quick-second-screen-btn', 'quick-ticker-btn', 'quick-autoplay-btn', 'quick-ambient-btn', 'quick-applause-btn', 'show-mode-btn', 'settings-btn']);
  assert.equal($('quick-ticker-btn').getAttribute('aria-label'), 'Avisos');
});

test('Texto 3 e tamanho Extra grande: vão para a segunda tela e ficam salvos', async () => {
  const a = await createApp({ localStorage: PT }); const { win, $ } = a; await openSecond(a);
  $('quick-ticker-btn').click();
  check(win, $('ticker-text3-toggle'), true);
  setVal(win, $('ticker-text3-input'), 'Terceiro');
  setVal(win, $('ticker-size-select'), 'xlarge'); await flush();
  assert.equal(shown(win), 'Terceiro');
  assert.equal(sentTickers(win).at(-1).state.size, 'xlarge');
  const saved = win.localStorage.getItem('playkaraoke-ticker-settings-v1');
  const b = await createApp({ localStorage: { ...PT, 'playkaraoke-ticker-settings-v1': saved } });
  assert.equal(b.$('ticker-text3-toggle').checked, true);
  assert.equal(b.$('ticker-text3-input').value, 'Terceiro');
  assert.equal(b.$('ticker-size-select').value, 'xlarge');
});

test('tela de espera: 1 a 3 próximos cantores, na hora, sem mexer em quem é o próximo', async () => {
  const ctx = await showWith3Singers(); const { t, $, win } = ctx; await openSecond(ctx);
  t.singerManager.addSinger('Duda'); await flush();
  const last = () => win.__sentToSecondScreen().filter(m => m.type === 'countdown-start').at(-1);
  const rows = () => $('cd-upcoming-list').children.length;
  assert.equal($('cd-upcoming-count').value, '2'); // padrão: igual a antes
  for (const n of [3, 1, 2]) {
    setVal(win, $('cd-upcoming-count'), String(n)); await flush();
    assert.equal(rows(), n);
    assert.equal(last().upcoming.length, n);
    assert.equal(last().singer.name, 'Ana');
  }
  setVal(win, $('cd-upcoming-count'), '3');
  const saved = win.localStorage.getItem('playkaraoke-countdown-settings-v1');
  const b = await createApp({ localStorage: { ...PT, 'playkaraoke-countdown-settings-v1': saved } });
  assert.equal(b.$('cd-upcoming-count').value, '3');
});
