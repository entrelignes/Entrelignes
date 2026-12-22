import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import type {
  LocalToolProgressEvent,
  LocalToolsStatus,
  PlamoSize,
} from '@shared/types';
import { useI18n, type MessageKey } from '../i18n';

const PLAMO_SIZES: PlamoSize[] = ['2b', '8b', '31b'];

const SIZE_LABEL_KEYS: Record<PlamoSize, MessageKey> = {
  '2b': 'plamo.size2b',
  '8b': 'plamo.size8b',
  '31b': 'plamo.size31b',
};

const SIZE_GB_KEYS: Record<PlamoSize, MessageKey> = {
  '2b': 'plamo.gb2b',
  '8b': 'plamo.gb8b',
  '31b': 'plamo.gb31b',
};

const SIZE_DESC_KEYS: Record<PlamoSize, MessageKey> = {
  '2b': 'plamo.desc2b',
  '8b': 'plamo.desc8b',
  '31b': 'plamo.desc31b',
};

const PROGRESS_STEP_KEYS: Record<string, MessageKey> = {
  'ollama-open': 'welcome.installStep.ollama-open',
  'ollama-waiting': 'welcome.installStep.ollama-waiting',
  'plamo-download': 'welcome.installStep.plamo-download',
  done: 'welcome.installStep.done',
};

export function plamoModelForSize(size: PlamoSize): string {
  return `hf.co/pfnet/plamo-3-translate-${size}-GGUF:Q4_K_M`;
}

export function plamoSizeFromModel(model?: string): PlamoSize | null {
  const match = model ? /plamo-3-translate-(2b|8b|31b)/i.exec(model) : null;
  return match ? (match[1].toLowerCase() as PlamoSize) : null;
}

export interface PlamoModelListProps {
  activeModel?: string;
  onSelectModel?: (model: string) => void;
  disabled?: boolean;
  onStatusChange?: (status: LocalToolsStatus | null) => void;
  onInstallingChange?: (installing: boolean) => void;
  onOpenHelp?: (topicId?: string) => void;
}

export const PlamoModelList: React.FC<PlamoModelListProps> = ({
  activeModel,
  onSelectModel,
  disabled = false,
  onStatusChange,
  onInstallingChange,
  onOpenHelp,
}) => {
  const { t } = useI18n();
  const [status, setStatus] = useState<LocalToolsStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [installingSize, setInstallingSize] = useState<PlamoSize | null>(null);
  const [progress, setProgress] = useState<LocalToolProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [logPath, setLogPath] = useState<string | null>(null);
  const [ollamaNeeded, setOllamaNeeded] = useState(false);
  const [pendingSize, setPendingSize] = useState<PlamoSize | null>(null);
  const [ollamaCheckMessage, setOllamaCheckMessage] = useState<string | null>(null);
  const installingRef = useRef<PlamoSize | null>(null);

  const refresh = useCallback(async (): Promise<LocalToolsStatus | null> => {
    setLoading(true);
    try {
      const next = await window.aozoraApi.getLocalToolsStatus();
      setStatus(next);
      return next;
    } catch {
      setStatus(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const off = window.aozoraApi.onLocalToolProgress?.((event) => {
      if (!installingRef.current) return;
      setProgress(event);
      if (event.logPath) setLogPath(event.logPath);
    });
    return () => {
      off?.();
    };
  }, []);

  useEffect(() => {
    onStatusChange?.(status);
  }, [status, onStatusChange]);

  useEffect(() => {
    onInstallingChange?.(installingSize !== null);
  }, [installingSize, onInstallingChange]);

  useEffect(() => {
    return () => {
      if (installingRef.current) onInstallingChange?.(false);
    };
  }, [onInstallingChange]);

  const installedSizes = PLAMO_SIZES.filter((size) =>
    Boolean(status?.plamoModels.some((name) => plamoSizeFromModel(name) === size)),
  );
  const activeSize = plamoSizeFromModel(activeModel);

  const installSize = async (size: PlamoSize) => {
    if (installingRef.current) return;
    installingRef.current = size;
    setInstallingSize(size);
    setProgress(null);
    setError(null);
    setCancelled(false);
    setLogPath(null);
    setOllamaNeeded(false);
    setOllamaCheckMessage(null);
    try {
      const result = await window.aozoraApi.installPlamoModel(size);
      if (result.logPath) setLogPath(result.logPath);
      if (result.ok) {
        setPendingSize(null);
        await refresh();
      } else if (result.cancelled) {
        setCancelled(true);
      } else {
        const detail = result.error ?? 'Unknown error';
        if (/ollama is not running/i.test(detail)) {
          setError(t('welcome.translationOllamaNotRunning'));
          setOllamaNeeded(true);
        } else {
          setError(t('welcome.installFailed', { error: detail }));
        }
      }
    } catch (err) {
      setError(
        t('welcome.installFailed', {
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    } finally {
      installingRef.current = null;
      setInstallingSize(null);
      setProgress(null);
    }
  };

  const handleInstall = async (size: PlamoSize) => {
    if (installingRef.current || disabled) return;
    setError(null);
    setCancelled(false);
    setOllamaCheckMessage(null);
    const latest = await refresh();
    if (latest?.ollama.running) {
      await installSize(size);
      return;
    }
    setPendingSize(size);
    setOllamaNeeded(true);
    try {
      await window.aozoraApi.installOllamaApp();
    } catch {
      // Opening the download page is best-effort; the instructions remain visible.
    }
  };

  const handleOllamaCheck = async () => {
    const latest = await refresh();
    if (latest?.ollama.running) {
      setOllamaNeeded(false);
      setOllamaCheckMessage(null);
      const size = pendingSize ?? activeSize ?? '2b';
      await installSize(size);
    } else {
      setOllamaCheckMessage(t('welcome.translationOllamaNotRunning'));
    }
  };

  const progressLabel = (size: PlamoSize): string => {
    if (progress?.step && PROGRESS_STEP_KEYS[progress.step]) {
      return t(PROGRESS_STEP_KEYS[progress.step]);
    }
    if (progress?.message) return progress.message;
    return t('welcome.installStep.plamo-download');
  };

  return (
    <div className="space-y-2">
      {PLAMO_SIZES.map((size) => {
        const installed = installedSizes.includes(size);
        const busy = installingSize === size;
        const active = activeSize === size;
        return (
          <div
            key={size}
            className={`rounded-xl border p-3 ${
              active
                ? 'border-indigo-400/70 bg-indigo-500/10'
                : 'border-slate-800 bg-slate-950/60'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-100">
                    {t(SIZE_LABEL_KEYS[size])}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                  {t(SIZE_DESC_KEYS[size])}
                </p>
              </div>
              {installed ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('localModel.installed')}
                </span>
              ) : (
                <button
                  type="button"
                  disabled={disabled || installingSize !== null}
                  onClick={() => void handleInstall(size)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  {t('localModel.install', { size: t(SIZE_GB_KEYS[size]) })}
                </button>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                <input
                  type="radio"
                  name="plamo-model-size"
                  checked={active}
                  disabled={disabled || !onSelectModel}
                  onChange={() => onSelectModel?.(plamoModelForSize(size))}
                  className="h-3.5 w-3.5 accent-indigo-500"
                />
                {t('localModel.useThisOne')}
              </label>
              {busy && (
                <button
                  type="button"
                  onClick={() => void window.aozoraApi.cancelLocalToolInstall()}
                  className="text-[11px] text-slate-400 underline-offset-2 hover:text-slate-200 hover:underline"
                >
                  {t('welcome.cancelInstall')}
                </button>
              )}
            </div>
          </div>
        );
      })}

      {installingSize && (
        <div className="space-y-1.5 rounded-lg border border-indigo-500/30 bg-indigo-950/20 p-3 text-xs text-indigo-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {progressLabel(installingSize)}
            </span>
            {typeof progress?.percent === 'number' && (
              <span className="tabular-nums text-indigo-300">{progress.percent}%</span>
            )}
          </div>
          {typeof progress?.percent === 'number' && (
            <div className="h-1.5 overflow-hidden rounded-full bg-indigo-950">
              <div
                className="h-full rounded-full bg-indigo-400 transition-[width]"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          )}
        </div>
      )}

      {cancelled && <p className="text-[11px] text-amber-300">{t('welcome.installCancelled')}</p>}

      {error && (
        <div className="space-y-1 text-[11px] text-rose-300">
          <p>{error}</p>
          {logPath && (
            <button
              type="button"
              onClick={() => void window.aozoraApi.openLocalToolLog(logPath)}
              className="inline-flex items-center gap-1 text-slate-300 underline-offset-2 hover:underline"
            >
              {t('welcome.showLog')}
            </button>
          )}
        </div>
      )}

      {ollamaNeeded && (
        <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-[11px] text-amber-100">
          <div className="font-semibold">{t('welcome.translationOllamaTitle')}</div>
          <ul className="space-y-1 text-amber-100/80">
            <li>{t('welcome.translationOllamaStep1')}</li>
            <li>{t('welcome.translationOllamaStep2')}</li>
            <li>{t('welcome.translationOllamaStep3')}</li>
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void window.aozoraApi.installOllamaApp()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 py-1.5 font-medium text-amber-100 transition hover:bg-amber-500/20"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {t('welcome.translationOllamaOpen')}
            </button>
            <button
              type="button"
              disabled={installingSize !== null}
              onClick={() => void handleOllamaCheck()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t('welcome.translationOllamaCheck')}
            </button>
          </div>
          {ollamaCheckMessage && <p className="text-amber-300">{ollamaCheckMessage}</p>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={loading || installingSize !== null}
          onClick={() => void refresh()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {t('welcome.checkAgain')}
        </button>
        {onOpenHelp && (
          <button
            type="button"
            onClick={() => onOpenHelp('local-tools')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700"
          >
            {t('welcome.openLocalToolsHelp')}
          </button>
        )}
      </div>
    </div>
  );
};

export default PlamoModelList;
