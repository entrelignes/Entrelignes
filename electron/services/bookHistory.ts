import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  mergeProjects,
  type MergeConflicts,
  type MergeSide,
} from '../../src/shared/bookMerge';
import type { SavedBookProject } from '../../src/shared/types';

/**
 * Lets two Macs work on the same book folder (iCloud, Syncthing).
 *
 * Every save gets a `revision` and the list of the revisions it comes from (`history`), both
 * written in book.json. This Mac also keeps copies of a few revisions it has seen, so that when
 * the file changed behind its back, the common starting point is known and both sets of changes
 * can be combined.
 */
const MAX_HISTORY = 1000;
const MAX_COPIES = 12;
const KEEP_RECENT = 4;
const THIN_MS = 10 * 60_000;

export type AskConflict = (
  conflicts: MergeConflicts,
  project: SavedBookProject,
) => Promise<MergeSide>;

interface CopyEntry {
  rev: string;
  /** Fingerprint of the book.json file that holds this revision. */
  hash: string;
  at: number;
}

interface CopyIndex {
  copies: CopyEntry[];
  /** The last revision written by this Mac. */
  lastSaved?: string;
}

export interface DiskBook {
  raw: string;
  project: SavedBookProject;
  rev: string;
  hash: string;
  ancestors: string[];
}

export function newRevision(): string {
  return `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

export function fingerprint(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

export function extendHistory(...parts: Array<readonly string[] | string | undefined>): string[] {
  const all = parts.flatMap((part) => (typeof part === 'string' ? [part] : (part ?? [])));
  return Array.from(new Set(all.filter((rev) => typeof rev === 'string' && rev))).slice(
    -MAX_HISTORY,
  );
}

export class BookHistory {
  constructor(private readonly dir: string) {}

  private async readIndex(): Promise<CopyIndex> {
    try {
      const parsed = JSON.parse(await fs.readFile(path.join(this.dir, 'index.json'), 'utf-8'));
      if (Array.isArray(parsed?.copies)) return parsed as CopyIndex;
    } catch {
      // first time
    }
    return { copies: [] };
  }

  private file(rev: string): string {
    return path.join(this.dir, `${rev.replace(/[^A-Za-z0-9-]/g, '_')}.json.gz`);
  }

  async copy(rev: string | undefined): Promise<SavedBookProject | null> {
    if (!rev) return null;
    try {
      return JSON.parse(gunzipSync(await fs.readFile(this.file(rev))).toString('utf-8'));
    } catch {
      return null;
    }
  }

  async lastSaved(): Promise<string | undefined> {
    return (await this.readIndex()).lastSaved;
  }

  /** Reads what a book.json file is: which revision, and where it comes from. */
  async identify(raw: string, project: SavedBookProject): Promise<DiskBook> {
    const hash = fingerprint(raw);
    const known = (await this.readIndex()).copies.find((entry) => entry.rev === project.revision);
    const history = Array.isArray(project.history) ? project.history : [];
    // No revision (older version of the app), or edited by hand under the same revision.
    const unnamed = !project.revision || (known !== undefined && known.hash !== hash);
    return {
      raw,
      project,
      hash,
      rev: unnamed ? `h${hash}` : (project.revision as string),
      ancestors: extendHistory(history, unnamed ? project.revision : undefined),
    };
  }

  async remember(
    rev: string,
    hash: string,
    project: SavedBookProject,
    savedHere: boolean,
  ): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    const index = await this.readIndex();
    if (!index.copies.some((entry) => entry.rev === rev && entry.hash === hash)) {
      await fs.writeFile(this.file(rev), gzipSync(JSON.stringify(project), { level: 1 }));
      index.copies = [
        ...index.copies.filter((entry) => entry.rev !== rev),
        { rev, hash, at: Date.now() },
      ];
    }
    if (savedHere) index.lastSaved = rev;
    // Long preparations save every few seconds: keep the newest, and older ones 10 min apart.
    const kept: CopyEntry[] = [];
    for (const entry of [...index.copies].reverse()) {
      const last = kept[kept.length - 1];
      if (
        entry.rev === index.lastSaved ||
        kept.length < KEEP_RECENT ||
        (kept.length < MAX_COPIES && last.at - entry.at >= THIN_MS)
      ) {
        kept.push(entry);
      } else {
        await fs.unlink(this.file(entry.rev)).catch(() => undefined);
      }
    }
    index.copies = kept.reverse();
    const tmp = path.join(this.dir, `index.${process.pid}.${Date.now()}.tmp`);
    await fs.writeFile(tmp, JSON.stringify(index));
    await fs.rename(tmp, path.join(this.dir, 'index.json'));
  }

  /**
   * The newest version that both sides come from. `null` = unknown: only what is missing on one
   * side can then be combined, every difference is a question.
   */
  async commonStart(
    mineRev: string,
    disk: DiskBook,
  ): Promise<{ base: SavedBookProject | null; diskIsOlder: boolean }> {
    const mineCopy = await this.copy(mineRev);
    if (disk.ancestors.includes(mineRev) && mineCopy) return { base: mineCopy, diskIsOlder: false };
    const mineAncestors = extendHistory(mineCopy?.history, mineRev);
    if (mineAncestors.includes(disk.rev)) return { base: disk.project, diskIsOlder: true };
    for (const rev of [...disk.ancestors].reverse()) {
      if (!mineAncestors.includes(rev)) continue;
      const copy = await this.copy(rev);
      if (copy) return { base: copy, diskIsOlder: false };
    }
    // Written by an older version of the app, which does not say where the file comes from.
    if (!disk.project.revision) return { base: mineCopy, diskIsOlder: false };
    return { base: null, diskIsOlder: false };
  }
}

export async function combine(
  base: SavedBookProject | null,
  mine: SavedBookProject,
  theirs: SavedBookProject,
  ask?: AskConflict,
): Promise<{ merged: SavedBookProject; lost: SavedBookProject | null }> {
  const first = mergeProjects(base, mine, theirs, 'mine');
  if (first.conflicts.lines.length === 0 && first.conflicts.other.length === 0) {
    return { merged: first.merged, lost: null };
  }
  const side = ask ? await ask(first.conflicts, mine) : 'mine';
  if (side === 'mine') return { merged: first.merged, lost: theirs };
  return { merged: mergeProjects(base, mine, theirs, 'theirs').merged, lost: mine };
}
