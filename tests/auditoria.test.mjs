/** Correções da auditoria de 2026-12-24 (trocas de estado no meio de uma espera). */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp, flush, closeAllApps, fakeFile } from './helpers/app-harness.mjs';

afterEach(closeAllApps);

const PT = { 'playkaraoke-language': 'pt', 'playkaraoke-hide-show-welcome': 'true' };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const song = (win, n) => ({ id: 't_' + n, file: fakeFile(win, n + '.zip'), code: null, artist: 'A', title: n, format: 'MP3+G', type: 'cdg', savedSemitones: 0 });
const libItem = (n) => ({ folderId: 'f', folderName: 'HD', name: `A - ${n}.zip`, path: [], code: null, artist: 'A', title: n, format: 'MP3+G', type: 'cdg' });
/** Biblioteca falsa com esses itens; cada arquivo demora `ms` pra abrir (HD lento). */
const withLibrary = (items, ms = 0) => (win) => {
  win.createLibrary = () => ({
    isSupported: () => true, getConnectedFolders: () => [{ id: 'f', name: 'HD', fileCount: 9 }],
    restoreSavedFolders: async () => {}, findByFolderAndName: async () => null,
    search: async () => items,
    getFileForItem: async (i) => { await wait(ms); return new win.File(['x'], i.name); },
  });
};
/** Zips demoram `ms` pra abrir. */
function slowFiles(win, ms) {
  const original = win.loadKaraokeFile;
  win.loadKaraokeFile = async (f) => { await wait(ms); return original(f); };
}
function type(win, input, text) { input.value = text; input.dispatchEvent(new win.Event('input')); }

test('duas músicas da Biblioteca seguidas: cada uma guarda o seu arquivo, e as duas voltam no F5', async () => {
  const { win, t, $ } = await createApp({ localStorage: PT, beforeApp: withLibrary([libItem('Um'), libItem('Dois')]) });
  slowFiles(win, 40);
  type(win, $('search-input'), 'a'); await flush();
  const rows = win.document.querySelectorAll('#search-results .res');
  rows[0].click(); await wait(10); rows[1].click(); await wait(120);
  assert.deepEqual(Array.from(t.playlist, p => [p.title, p.librarySource && p.librarySource.fileName]),
    [['Um', 'A - Um.zip'], ['Dois', 'A - Dois.zip']]);
  const saved = Object.fromEntries(Object.keys(win.localStorage).map(k => [k, win.localStorage.getItem(k)]));
  const reopened = await createApp({ localStorage: saved, beforeApp: withLibrary([]) });
  assert.deepEqual(Array.from(reopened.t.playlist, p => p.title), ['Um', 'Dois']);
});

test('Modo Show: trocar a música enquanto a antiga carrega deixa a nova no player', async () => {
  const { win, t } = await createApp({ localStorage: PT });
  slowFiles(win, 40);
  const s = t.singerManager.addSinger('Ana');
  t.singerManager.addSongToSinger(s.id, false, song(win, 'Velha'));
  t.actuallyEnableSingerMode(); await wait(10);
  t.singerManager.replaceSong(s.id, 0, song(win, 'Nova')); await wait(150);
  assert.equal(t.engine.loadedBuffers.at(-1).name, 'Nova.zip');
  await t.engine.play(); t.engine.finish(); await flush();
  assert.deepEqual(Array.from(t.showHistory, h => h.musica), ['Nova']);
  assert.equal(s.songs.length, 0);
});

test('autoplay do Modo Show: música trocada durante a carga do "Começar agora" não toca a antiga', async () => {
  const { win, t, $ } = await createApp({ localStorage: PT });
  $('autoplay-toggle').checked = true;
  $('autoplay-delay-input').value = '30';
  const m = t.singerManager;
  const ana = m.addSinger('Ana'), bia = m.addSinger('Bia');
  m.addSongToSinger(ana.id, false, song(win, 'Primeira'));
  m.addSongToSinger(bia.id, false, song(win, 'Bia1'));
  t.actuallyEnableSingerMode(); await flush();
  await t.engine.play(); t.engine.finish(); await flush(10); // contagem da Bia rodando
  slowFiles(win, 40);
  m.replaceSong(bia.id, 0, song(win, 'Bia2')); // a carregada deixa de ser a certa
  $('cd-skip-btn').click(); await wait(10);
  m.replaceSong(bia.id, 0, song(win, 'Bia3')); await wait(200);
  assert.equal(t.engine.loadedBuffers.at(-1).name, 'Bia3.zip');
  assert.equal(t.engine.isPlaying(), true);
});

test('Gerenciar: a música vai para o cantor aberto no clique, mesmo trocando de cantor com o HD lento', async () => {
  const { win, t, $ } = await createApp({ localStorage: PT, beforeApp: withLibrary([libItem('Um')], 40) });
  const ana = t.singerManager.addSinger('Ana'), bia = t.singerManager.addSinger('Bia');
  t.actuallyEnableSingerMode(); await flush();
  win.document.querySelectorAll('.singer-playlist-item')[0].click();
  $('detail-add-song-btn').click();
  type(win, $('detail-song-search-input'), 'um'); await flush();
  win.document.querySelector('#detail-song-search-results .res').click();
  win.document.querySelectorAll('.manage-singer-row')[1].click();
  await wait(100);
  assert.deepEqual([ana.songs.length, bia.songs.length], [1, 0]);
});

test('F5 na segunda tela com YouTube: volta tocando do mesmo ponto', async () => {
  const { win, t, $ } = await createApp({ localStorage: PT });
  $('quick-second-screen-btn').click(); win.__fromSecondScreen({ type: 'ready' }); await flush();
  const s = t.singerManager.addSinger('Ana');
  t.singerManager.addSongToSinger(s.id, false, { id: 'y', type: 'youtube', videoId: 'V1', title: 'V', artist: 'A', format: 'YouTube', savedSemitones: 0 });
  t.actuallyEnableSingerMode(); await flush();
  win.__fromSecondScreen({ type: 'yt-loaded', videoId: 'V1', duration: 200 }); await flush();
  win.__fromSecondScreen({ type: 'yt-state', videoId: 'V1', currentTime: 80, duration: 200, playing: true }); await flush();
  const local = win.__ytPlayer;
  const load = local.load.bind(local);
  local.load = async (id, o) => { await wait(40); return load(id, o); };
  const before = win.__sentToSecondScreen().length;
  win.__fromSecondScreen({ type: 'bye' }); await wait(10);
  win.__fromSecondScreen({ type: 'ready' }); await wait(120);
  const sent = win.__sentToSecondScreen().slice(before).filter(m => m.type === 'init-youtube');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].autoplay, true);
  assert.ok(sent[0].startAt >= 80, 'voltou para ' + sent[0].startAt);
  assert.equal(local.playing, false, 'ficou tocando escondido na tela principal');
});

test('outra música escolhida no meio da troca de tela não é atropelada pela anterior', async () => {
  const { win, t, $ } = await createApp({ localStorage: PT });
  $('quick-second-screen-btn').click(); win.__fromSecondScreen({ type: 'ready' }); await flush();
  await t.addFilesToQueue([fakeFile(win, 'A - Video.mp4'), fakeFile(win, 'B - Outro.mp4')]); await flush();
  await t.audioEl.play(); t.audioEl.currentTime = 50;
  let release;
  t.engine.isVideoPitchRouted = () => false;
  t.engine.ensureVideoPitchSupport = () => new Promise(r => { release = () => r(true); });
  win.__fromSecondScreen({ type: 'bye' }); await flush();
  const finishHandoff = release;
  t.engine.ensureVideoPitchSupport = async () => true;
  await t.selectTrack(1, { autoplay: false }); await flush();
  finishHandoff(); await flush();
  assert.match(t.videoEl.src, /Outro/);
  assert.equal(t.videoEl.currentTime, 0);
  assert.equal(t.videoEl.paused, true);
});

test('renomear um cantor no meio do show não divide o relatório', async () => {
  const { win, t, $ } = await createApp({ localStorage: PT });
  const s = t.singerManager.addSinger('Ana');
  for (const n of ['x', 'y']) t.singerManager.addSongToSinger(s.id, false, song(win, n));
  t.actuallyEnableSingerMode(); await flush();
  await t.engine.play(); t.engine.finish(); await wait(900);
  win.document.querySelector('.singer-playlist-item').click();
  $('detail-edit-name-btn').click();
  $('generic-prompt-input').value = 'Ana Paula';
  $('generic-prompt-ok-btn').click(); await flush();
  await t.engine.play(); t.engine.finish(); await flush();
  t.openShowReport();
  assert.equal($('report-unique-singers').textContent, '1');
  assert.match($('report-highlight').textContent, /Ana Paula \(2\)/);
  assert.match(win.localStorage.getItem('playkaraoke-show-history-v1'), /Ana Paula.*Ana Paula/);
});

test('o JSZip vem junto com o app e é a mesma versão dos testes', () => {
  const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  assert.equal(read('js/jszip.min.js'), read('node_modules/jszip/dist/jszip.min.js'));
  assert.doesNotMatch(read('index.html'), /<script[^>]+src="https?:/);
});
