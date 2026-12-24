import type { ActiveTranslationInfo, AozoraDocument, TranslationVersion } from './types';

let versionSeq = 0;

function newVersionId(): string {
  versionSeq += 1;
  return `tv-${Date.now().toString(36)}-${versionSeq}-${Math.random().toString(36).slice(2, 6)}`;
}

export function collectActiveTranslationTexts(
  doc: AozoraDocument,
  lang: string,
): Record<number, string> {
  const out: Record<number, string> = {};
  for (const line of doc.lines) {
    const text = line.translations?.[lang];
    if (typeof text === 'string' && text.trim() !== '') {
      out[line.index] = text;
    }
  }
  return out;
}

export function hasActiveTranslation(doc: AozoraDocument, lang: string): boolean {
  return Object.keys(collectActiveTranslationTexts(doc, lang)).length > 0;
}

function setActiveTranslationTexts(
  doc: AozoraDocument,
  lang: string,
  texts: Record<number, string>,
): AozoraDocument {
  return {
    ...doc,
    lines: doc.lines.map((line) => {
      const next = { ...(line.translations ?? {}) };
      const text = texts[line.index];
      if (typeof text === 'string' && text.trim() !== '') {
        next[lang] = text;
      } else {
        delete next[lang];
      }
      return { ...line, translations: next };
    }),
  };
}

function labelForInfo(info: ActiveTranslationInfo | undefined): string {
  const parts = [info?.engine, info?.model].filter(
    (part): part is string => typeof part === 'string' && part.trim() !== '',
  );
  return parts.length > 0 ? parts.join(' ') : 'Previous translation';
}

export function archiveActiveTranslation(
  doc: AozoraDocument,
  lang: string,
  label: string,
): AozoraDocument {
  return beginReplaceTranslation(doc, lang, label).doc;
}

/** Archives the active translation while leaving active lines intact until replacement completes. */
export function beginReplaceTranslation(
  doc: AozoraDocument,
  lang: string,
  label: string,
): { doc: AozoraDocument; archiveId: string | null } {
  const texts = collectActiveTranslationTexts(doc, lang);
  if (Object.keys(texts).length === 0) return { doc: { ...doc }, archiveId: null };
  const info = doc.activeTranslationInfo?.[lang];
  const version: TranslationVersion = {
    id: newVersionId(),
    label,
    createdAt: info?.createdAt ?? new Date().toISOString(),
    engine: info?.engine ?? '',
    ...(info?.model ? { model: info.model } : {}),
    texts,
  };
  const existing = doc.translationVersions?.[lang] ?? [];
  return {
    doc: {
      ...doc,
      translationVersions: {
        ...(doc.translationVersions ?? {}),
        [lang]: [...existing, version],
      },
    },
    archiveId: version.id,
  };
}

/** Removes the temporary archive only when the replacement translation completed cleanly. */
export function finishReplaceTranslation(
  doc: AozoraDocument,
  lang: string,
  archiveId: string | null,
  completed: boolean,
): AozoraDocument {
  if (!completed || !archiveId) return doc;
  return deleteTranslationVersion(doc, lang, archiveId);
}

/** Keeps the present translation of each language as a version, before it is translated again. */
export function archiveReplacedTranslations(
  doc: AozoraDocument,
  langs: readonly string[],
): AozoraDocument {
  let next = doc;
  for (const lang of langs) {
    if (!hasActiveTranslation(next, lang)) continue;
    const info = next.activeTranslationInfo?.[lang];
    const date = (info?.createdAt ?? new Date().toISOString()).slice(0, 10);
    next = archiveActiveTranslation(next, lang, `${labelForInfo(info)} · ${date}`);
  }
  return next;
}

export function restoreTranslationVersion(
  doc: AozoraDocument,
  lang: string,
  versionId: string,
): AozoraDocument {
  const versions = doc.translationVersions?.[lang] ?? [];
  const target = versions.find((v) => v.id === versionId);
  if (!target) return { ...doc };

  const activeTexts = collectActiveTranslationTexts(doc, lang);
  let nextVersions = versions.filter((v) => v.id !== versionId);
  if (Object.keys(activeTexts).length > 0) {
    const info = doc.activeTranslationInfo?.[lang];
    const archived: TranslationVersion = {
      id: newVersionId(),
      label: labelForInfo(info),
      createdAt: info?.createdAt ?? new Date().toISOString(),
      engine: info?.engine ?? '',
      ...(info?.model ? { model: info.model } : {}),
      texts: activeTexts,
    };
    nextVersions = [...nextVersions, archived];
  }

  const withTexts = setActiveTranslationTexts(doc, lang, target.texts);
  const nextInfo: Record<string, ActiveTranslationInfo> = {
    ...(doc.activeTranslationInfo ?? {}),
    [lang]: {
      engine: target.engine,
      ...(target.model ? { model: target.model } : {}),
      createdAt: target.createdAt,
    },
  };
  const nextTranslationVersions: Record<string, TranslationVersion[]> = {
    ...(doc.translationVersions ?? {}),
  };
  if (nextVersions.length > 0) {
    nextTranslationVersions[lang] = nextVersions;
  } else {
    delete nextTranslationVersions[lang];
  }
  return {
    ...withTexts,
    activeTranslationInfo: nextInfo,
    ...(Object.keys(nextTranslationVersions).length > 0
      ? { translationVersions: nextTranslationVersions }
      : {}),
  };
}

export function deleteTranslationVersion(
  doc: AozoraDocument,
  lang: string,
  versionId: string,
): AozoraDocument {
  const versions = doc.translationVersions?.[lang] ?? [];
  if (!versions.some((v) => v.id === versionId)) return { ...doc };
  const remaining = versions.filter((v) => v.id !== versionId);
  const nextTranslationVersions: Record<string, TranslationVersion[]> = {
    ...(doc.translationVersions ?? {}),
  };
  if (remaining.length > 0) {
    nextTranslationVersions[lang] = remaining;
  } else {
    delete nextTranslationVersions[lang];
  }
  const next: AozoraDocument = { ...doc };
  if (Object.keys(nextTranslationVersions).length > 0) {
    next.translationVersions = nextTranslationVersions;
  } else {
    delete next.translationVersions;
  }
  return next;
}

export function removeActiveTranslation(doc: AozoraDocument, lang: string): AozoraDocument {
  const withTexts = setActiveTranslationTexts(doc, lang, {});
  const nextInfo: Record<string, ActiveTranslationInfo> = {
    ...(doc.activeTranslationInfo ?? {}),
  };
  delete nextInfo[lang];
  const next: AozoraDocument = { ...withTexts };
  if (Object.keys(nextInfo).length > 0) {
    next.activeTranslationInfo = nextInfo;
  } else {
    delete next.activeTranslationInfo;
  }
  return next;
}

export function removeLanguageTranslations(doc: AozoraDocument, lang: string): AozoraDocument {
  const withoutActive = removeActiveTranslation(doc, lang);
  const nextVersions: Record<string, TranslationVersion[]> = {
    ...(withoutActive.translationVersions ?? {}),
  };
  delete nextVersions[lang];
  const next: AozoraDocument = { ...withoutActive };
  if (Object.keys(nextVersions).length > 0) {
    next.translationVersions = nextVersions;
  } else {
    delete next.translationVersions;
  }
  return next;
}
