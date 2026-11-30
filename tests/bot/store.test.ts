import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStore } from '../../bot/store.ts';

const TOKEN = '123456' + ':' + 'TEST' + '_TOKEN_NOT_REAL';
const KEY = 'TEST' + '_API_KEY_NOT_REAL';

describe('createStore', () => {
  let home: string;
  let dir: string;
  let realHome: string | undefined;
  const lines: string[] = [];
  const removed: string[] = [];
  const make = (extra: object = {}) =>
    createStore({
      dir,
      secrets: [TOKEN, KEY],
      stdout: (l) => lines.push(l),
      remove: async (p) => {
        removed.push(p);
        await rm(p, { recursive: true, force: true });
      },
      ...extra,
    });

  beforeEach(async () => {
    realHome = process.env.HOME;
    home = await mkdtemp(join(tmpdir(), 'store-home-'));
    process.env.HOME = home; // os.homedir() now points at the temp HOME
    dir = join(home, '.muscle-atlas-bot');
    lines.length = 0;
    removed.length = 0;
  });
  afterEach(async () => {
    process.env.HOME = realHome;
    await rm(home, { recursive: true, force: true });
  });

  it('creates the directory with mode 700 and the state file with mode 600', async () => {
    const s = make();
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    await s.saveState({ offset: 5, day: '2026-11-30', count: 2 });
    expect((await stat(join(dir, 'state.json'))).mode & 0o777).toBe(0o600);
  });

  it('tightens an existing directory to 700', async () => {
    await mkdir(dir, { mode: 0o755 });
    await chmod(dir, 0o755);
    make();
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
  });

  it('refuses a directory that is a symlink', async () => {
    const elsewhere = join(home, 'elsewhere');
    await mkdir(elsewhere);
    await symlink(elsewhere, dir);
    expect(() => make()).toThrow();
  });

  it('state round-trips and leaves no temp files', async () => {
    const s = make();
    await s.saveState({ offset: 123, day: '2026-11-30', count: 7 });
    expect(await s.loadState()).toEqual({ offset: 123, day: '2026-11-30', count: 7 });
    await s.saveState({ offset: 124, day: '2026-11-30', count: 8 });
    expect(await s.loadState()).toEqual({ offset: 124, day: '2026-11-30', count: 8 });
    expect((await readdir(dir)).filter((f) => f.includes('tmp'))).toEqual([]);
  });

  it('a missing state file gives a fresh state', async () => {
    expect(await make().loadState()).toEqual({ offset: 0, day: '', count: 0 });
  });

  it('a corrupt state file fails closed for today (the daily cap stays on)', async () => {
    const s = make({ now: () => new Date(2026, 10, 30, 12) });
    await writeFile(join(dir, 'state.json'), '{not json');
    const st = await s.loadState();
    expect(st.day).toBe('2026-11-30');
    expect(st.count).toBeGreaterThanOrEqual(1_000_000);
    expect(st.offset).toBe(0);
  });

  it('an invalid count on a valid day fails closed (locked for that day) and is logged', async () => {
    const s = make();
    await writeFile(join(dir, 'state.json'), JSON.stringify({ offset: 3, day: '2026-11-30', count: 'lots' }));
    const st = await s.loadState();
    expect(st).toMatchObject({ offset: 3, day: '2026-11-30' });
    expect(Number.isSafeInteger(st.count)).toBe(true);
    expect(st.count).toBeGreaterThanOrEqual(1_000_000);
    expect(lines.some((l) => l.includes('state.json'))).toBe(true);
  });

  it('every state loadState can return is accepted by saveState and round-trips', async () => {
    const s = make({ now: () => new Date(2026, 10, 30, 12) });
    const contents: (string | null)[] = [
      null, // missing file
      '{not json',
      '[]',
      'null',
      JSON.stringify({ offset: 3, day: '2026-11-30', count: 'lots' }),
      JSON.stringify({ offset: 3, day: '2026-11-30', count: -5 }),
      JSON.stringify({ offset: 3, day: '2026-11-30', count: 1.5 }),
      JSON.stringify({ offset: 3, day: '2026-11-30', count: null }),
      JSON.stringify({ offset: 3, day: '2026-11-30' }),
      JSON.stringify({ offset: -1, day: '2026-11-30', count: 2 }),
      JSON.stringify({ offset: 'x', day: 'bad', count: 2 }),
      JSON.stringify({ offset: 9, day: '2026-11-30', count: 4 }),
    ];
    for (const c of contents) {
      await rm(join(dir, 'state.json'), { force: true });
      if (c !== null) await writeFile(join(dir, 'state.json'), c);
      const st = await s.loadState();
      await expect(s.saveState(st)).resolves.toBeUndefined();
      expect(await s.loadState()).toEqual(st);
    }
  });

  it('saveState rejects a malformed state', async () => {
    const s = make();
    await expect(s.saveState({ offset: -1, day: '2026-11-30', count: 0 })).rejects.toThrow();
    await expect(s.saveState({ offset: 1, day: 'today', count: 0 })).rejects.toThrow();
  });

  it('appendHistory writes one 600-mode JSON file per entry under history/', async () => {
    const s = make();
    await s.appendHistory({ title: 'a' });
    await s.appendHistory({ title: 'b' });
    const files = await readdir(join(dir, 'history'));
    expect(files).toHaveLength(2);
    expect((await stat(join(dir, 'history'))).mode & 0o777).toBe(0o700);
    for (const f of files) {
      expect(f.endsWith('.json')).toBe(true);
      expect((await stat(join(dir, 'history', f))).mode & 0o777).toBe(0o600);
    }
    const titles = await Promise.all(files.map(async (f) => JSON.parse(await readFile(join(dir, 'history', f), 'utf8')).title));
    expect(titles.sort()).toEqual(['a', 'b']);
  });

  it('updateHistory replaces an entry this store wrote, atomically and still 600 (M2)', async () => {
    const s = make();
    const id = await s.appendHistory({ title: 'a', delivered: false });
    await s.updateHistory(id, { title: 'a', delivered: true });
    const files = await readdir(join(dir, 'history'));
    expect(files).toEqual([id]);
    expect(JSON.parse(await readFile(join(dir, 'history', id), 'utf8'))).toEqual({ title: 'a', delivered: true });
    expect((await stat(join(dir, 'history', id))).mode & 0o777).toBe(0o600);
  });

  it('updateHistory refuses any id it did not write, and writes nothing for it', async () => {
    const s = make();
    const id = await s.appendHistory({ title: 'a' });
    await writeFile(join(dir, 'history', 'other.json'), '{"keep":true}');
    for (const bad of ['other.json', '../state.json', `../history/${id}`, join(dir, 'history', id), '', 'x/../' + id]) {
      await expect(s.updateHistory(bad, { title: 'evil' })).rejects.toThrow();
    }
    expect(await readFile(join(dir, 'history', 'other.json'), 'utf8')).toBe('{"keep":true}');
    expect(existsSync(join(dir, 'state.json'))).toBe(false);
    expect((await readdir(join(dir, 'history'))).sort()).toEqual([id, 'other.json'].sort());
  });

  it('a symlinked store directory is refused with a plain-word message', async () => {
    const elsewhere = join(home, 'elsewhere');
    await mkdir(elsewhere);
    await symlink(elsewhere, dir);
    expect(() => make()).toThrow(/符號連結/);
  });

  it('makeWorkDir creates a private dir under the temp dir; removeWorkDir deletes it', async () => {
    const s = make();
    const w = await s.makeWorkDir();
    expect(w.startsWith(tmpdir())).toBe(true);
    expect((await stat(w)).mode & 0o777).toBe(0o700);
    await writeFile(join(w, 'video.mp4'), 'x');
    await s.removeWorkDir(w);
    expect(existsSync(w)).toBe(false);
    expect(removed).toEqual([w]);
  });

  it('removeWorkDir refuses any path it did not create, and never calls remove for it', async () => {
    const s = make();
    const w = await s.makeWorkDir();
    for (const p of ['/', homedir(), home, dir, tmpdir(), `${w}/..`, join(w, 'sub'), `${w}/`]) {
      await expect(s.removeWorkDir(p)).rejects.toThrow();
    }
    expect(removed).toEqual([]);
    expect(existsSync(w)).toBe(true);
    await s.removeWorkDir(w);
    await expect(s.removeWorkDir(w)).rejects.toThrow(); // only once
    expect(removed).toEqual([w]);
  });

  it('log redacts before truncating, so a secret across the length cut leaves no fragment', async () => {
    const s = make();
    s.log('x'.repeat(3990) + KEY + 'tail');
    expect(lines[0]).not.toContain(KEY.slice(0, 8));
    expect(lines[0]).toContain('[已隱藏]');
    expect(await readFile(join(dir, 'bot.log'), 'utf8')).not.toContain(KEY.slice(0, 8));
  });

  it('log redacts secrets, keeps one line per call, writes bot.log (600) and stdout', async () => {
    const s = make();
    s.log(`failed https://api.telegram.org/bot${TOKEN}/getFile key=${KEY}\nforged line`);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain(TOKEN);
    expect(lines[0]).not.toContain(KEY);
    expect(lines[0]).not.toContain('\n');
    expect(lines[0]).toContain('[已隱藏]');
    const file = await readFile(join(dir, 'bot.log'), 'utf8');
    expect(file).not.toContain(TOKEN);
    expect(file).not.toContain(KEY);
    expect(file.trimEnd().split('\n')).toHaveLength(1);
    expect((await stat(join(dir, 'bot.log'))).mode & 0o777).toBe(0o600);
  });
});
