import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { LibraryBookSummary, SavedBookProject } from '../../src/shared/types';
import { bookLanguage } from '../../src/shared/bookLanguage';
import { lookupCatalogRomaji } from './aozoraCatalogService';

export function sanitizeId(id: string): string {
  const safe = id.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!safe) {
    throw new Error('無効なライブラリIDです。');
  }
  if (safe === id) {
    return safe;
  }
  // 置換で別々のIDが同じ名前に潰れる（例: a/b と a:b がどちらも a_b）と
  // 本同士が上書きし合うため、置換が起きた場合だけ元のIDの短いハッシュを付ける
  const suffix = crypto.createHash('sha256').update(id).digest('hex').slice(0, 8);
  return `${safe}_${suffix}`;
}

export function buildLibrarySummary(project: SavedBookProject): LibraryBookSummary {
  const translatedLangSet = new Set<string>();
  for (const line of project.document.lines) {
    if (!line.translations) continue;
    for (const [lang, text] of Object.entries(line.translations)) {
      if (text && text.trim()) {
        translatedLangSet.add(lang);
      }
    }
  }

  return {
    id: project.id,
    title: project.document.title,
    titleRomaji: project.document.titleRomaji,
    author: project.document.author,
    authorRomaji: project.document.authorRomaji,
    lineCount: project.document.lines.length,
    chapterCount: project.document.chapters.length,
    characterCount: project.characters.length,
    language: bookLanguage(project.document),
    translatedLangs: Array.from(translatedLangSet),
    savedAt: project.savedAt,
    lastLineIndex: project.lastLineIndex,
  };
}

// 保存（全体）と再生位置だけの更新が同じファイルを同時に書き換えて
// 互いの変更を消し合わないよう、ライブラリへの書き込みを直列化する
let libraryWriteChain: Promise<unknown> = Promise.resolve();
function serializeLibraryWrite<T>(task: () => Promise<T>): Promise<T> {
  const result = libraryWriteChain.then(task, task);
  libraryWriteChain = result.catch(() => undefined);
  return result;
}

export async function saveLibraryBook(
  libraryDir: string,
  project: SavedBookProject,
  catalogCacheDir?: string,
): Promise<LibraryBookSummary> {
  return serializeLibraryWrite(() => saveLibraryBookSerialized(libraryDir, project, catalogCacheDir));
}

export async function normalizeSavedBookProject(
  project: SavedBookProject,
  catalogCacheDir?: string,
): Promise<SavedBookProject> {
  const safeId = sanitizeId(project.id);
  let doc = project.document.id === safeId ? project.document : { ...project.document, id: safeId };
  if (catalogCacheDir && (!doc.titleRomaji || !doc.authorRomaji)) {
    const looked = await lookupCatalogRomaji(catalogCacheDir, {
      title: doc.title,
      author: doc.author,
      sourceUrl: doc.sourceUrl,
    });
    if (looked.titleRomaji || looked.authorRomaji) {
      doc = {
        ...doc,
        titleRomaji: doc.titleRomaji ?? looked.titleRomaji,
        authorRomaji: doc.authorRomaji ?? looked.authorRomaji,
      };
    }
  }

  return {
    ...project,
    document: doc,
    id: safeId,
    savedAt: new Date().toISOString(),
  };
}

async function saveLibraryBookSerialized(
  libraryDir: string,
  project: SavedBookProject,
  catalogCacheDir?: string,
): Promise<LibraryBookSummary> {
  const safeId = sanitizeId(project.id);
  const normalized = await normalizeSavedBookProject(project, catalogCacheDir);

  await fs.mkdir(libraryDir, { recursive: true });
  const targetPath = path.join(libraryDir, `${safeId}.json`);
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;

  // Saving without having read (preparing, translating…) must not erase the reading position.
  if (!Number.isInteger(normalized.lastLineIndex)) {
    try {
      const saved = JSON.parse(await fs.readFile(targetPath, 'utf-8')) as SavedBookProject;
      if (Number.isInteger(saved.lastLineIndex)) normalized.lastLineIndex = saved.lastLineIndex;
    } catch {
      // first save
    }
  }

  await fs.writeFile(tmpPath, JSON.stringify(normalized, null, 2), 'utf-8');
  await fs.rename(tmpPath, targetPath);

  return buildLibrarySummary(normalized);
}

export async function listLibraryBooks(
  libraryDir: string,
  catalogCacheDir?: string,
): Promise<LibraryBookSummary[]> {
  try {
    await fs.mkdir(libraryDir, { recursive: true });
    const entries = await fs.readdir(libraryDir);
    const summaries: LibraryBookSummary[] = [];

    for (const name of entries) {
      if (!name.endsWith('.json')) continue;
      try {
        const raw = await fs.readFile(path.join(libraryDir, name), 'utf-8');
        const parsed = JSON.parse(raw) as SavedBookProject;
        if (parsed && parsed.id && parsed.document) {
          const summary = buildLibrarySummary(parsed);
          if (catalogCacheDir && (!summary.titleRomaji || !summary.authorRomaji)) {
            const looked = await lookupCatalogRomaji(catalogCacheDir, {
              title: parsed.document.title,
              author: parsed.document.author,
              sourceUrl: parsed.document.sourceUrl,
            });
            summary.titleRomaji = summary.titleRomaji ?? looked.titleRomaji;
            summary.authorRomaji = summary.authorRomaji ?? looked.authorRomaji;
          }
          summaries.push(summary);
        }
      } catch {
        // 壊れたファイルは無視
      }
    }

    summaries.sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
    return summaries;
  } catch {
    return [];
  }
}

export async function loadLibraryBook(
  libraryDir: string,
  id: string,
): Promise<SavedBookProject> {
  const safeId = sanitizeId(id);
  const targetPath = path.join(libraryDir, `${safeId}.json`);
  const raw = await fs.readFile(targetPath, 'utf-8');
  let parsed: SavedBookProject;
  try {
    parsed = JSON.parse(raw) as SavedBookProject;
  } catch {
    throw new Error('ライブラリの本データが壊れています。');
  }
  // 形が違うデータをそのまま返すと後段で実行時エラーになるため、ここで弾く
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !parsed.document ||
    !Array.isArray(parsed.document.lines) ||
    !Array.isArray(parsed.document.chapters) ||
    !Array.isArray(parsed.characters)
  ) {
    throw new Error('ライブラリの本データの形式が正しくありません。');
  }
  if (typeof parsed.id === 'string' && parsed.document.id !== parsed.id) {
    return { ...parsed, document: { ...parsed.document, id: parsed.id } };
  }
  return parsed;
}

export async function deleteLibraryBook(libraryDir: string, id: string): Promise<void> {
  const safeId = sanitizeId(id);
  const targetPath = path.join(libraryDir, `${safeId}.json`);
  await fs.rm(targetPath, { force: true });
}

/**
 * ライブラリに保存済みの本の再生位置（lastLineIndex）だけを更新する。
 * 本全体の保存を待たずに、アプリを閉じても続きから読めるようにするため。
 * 対象の本が無い・壊れている場合は何もしない（位置はしおり側にも残る）。
 */
export async function updateLibraryBookPosition(
  libraryDir: string,
  id: string,
  lastLineIndex: number,
): Promise<void> {
  if (!Number.isInteger(lastLineIndex) || lastLineIndex < 0) return;
  return serializeLibraryWrite(async () => {
    const safeId = sanitizeId(id);
    const targetPath = path.join(libraryDir, `${safeId}.json`);
    let parsed: SavedBookProject;
    try {
      parsed = JSON.parse(await fs.readFile(targetPath, 'utf-8')) as SavedBookProject;
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== 'object' || !parsed.document) return;
    if (parsed.lastLineIndex === lastLineIndex) return;
    const next: SavedBookProject = { ...parsed, lastLineIndex };
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(next, null, 2), 'utf-8');
    await fs.rename(tmpPath, targetPath);
  });
}
