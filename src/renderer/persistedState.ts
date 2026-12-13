import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

/**
 * UI の状態（タブ・トグル・検索条件・書き出し設定など）を localStorage に
 * 保存して、アプリを閉じて開き直してもそのまま復元するための共通部品。
 * 変更のたびに保存するので、閉じるときの書き出し漏れが起きない。
 * 保存値が壊れている・型が合わない場合は初期値に戻す。
 */
export function loadPersisted<T>(
  key: string,
  fallback: T,
  validate?: (value: unknown) => value is T,
): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (validate) return validate(parsed) ? parsed : fallback;
    // 検証関数がない場合は初期値と同じ種類の値だけ受け付ける
    if (typeof parsed !== typeof fallback) return fallback;
    if (typeof parsed === 'number' && !Number.isFinite(parsed)) return fallback;
    return parsed as T;
  } catch {
    return fallback;
  }
}

export function savePersisted(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 保存失敗（容量不足など）で画面を止めない
  }
}

export function usePersistedState<T>(
  key: string,
  fallback: T,
  validate?: (value: unknown) => value is T,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => loadPersisted(key, fallback, validate));
  useEffect(() => {
    savePersisted(key, value);
  }, [key, value]);
  return [value, setValue];
}

/** 文字列の選択肢（タブ名・形式名など）の検証関数を作る */
export function oneOf<T extends string>(...options: readonly T[]) {
  return (value: unknown): value is T =>
    typeof value === 'string' && (options as readonly string[]).includes(value);
}
