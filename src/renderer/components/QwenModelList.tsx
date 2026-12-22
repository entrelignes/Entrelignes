import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Loader2, RefreshCw } from 'lucide-react';
import { QWEN_MODEL_SMALL, QWEN_MODELS } from '@shared/qwenModels';
import type {
  LocalToolProgressEvent,
  LocalToolsStatus,
  QwenModelId,
} from '@shared/types';
import { useI18n, type MessageKey } from '../i18n';

const MODEL_LABEL_KEYS: Record<QwenModelId, MessageKey> = {
  'mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit': 'qwen.nameLarge',
  'mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit': 'qwen.nameSmall',
};

const MODEL_DESC_KEYS: Record<QwenModelId, MessageKey> = {
  'mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit': 'qwen.descLarge',
  'mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit': 'qwen.descSmall',
};

const PROGRESS_STEP_KEYS: Record<string, MessageKey> = {
  'uv-install': 'welcome.installStep.uv-install',
  'mlx-audio-install': 'welcome.installStep.mlx-audio-install',
  'qwen-server': 'welcome.installStep.qwen-server',
  'qwen-download': 'welcome.installStep.qwen-download',
  'qwen-download-small': 'welcome.installStep.qwen-download-small',
  done: 'welcome.installStep.done',
};

export interface QwenModelListProps {
  activeModel?: QwenModelId;
  onSelectModel?: (model: QwenModelId) => void;
  disabled?: boolean;
  onStatusChange?: (status: LocalToolsStatus | null) => void;
  onInstallingChange?: (installing: boolean) => void;
  onOpenHelp?: (topicId?: string) => void;
}

export const QwenModelList: React.FC<QwenModelListProps> = ({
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
  const [installingModel, setInstallingModel] = useState<QwenModelId | null>(null);
  const [progress, setProgress] = useState<LocalToolProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [logPath, setLogPath] = useState<string | null>(null);
  const installingRef = useRef<QwenModelId | null>(null);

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
    onInstallingChange?.(installingModel !== null);
  }, [installingModel, onInstallingChange]);

  useEffect(() => {
    return () => {
      if (installingRef.current) onInstallingChange?.(false);
    };
  }, [onInstallingChange]);

  const installModel = async (model: QwenModelId) => {
    if (installingRef.current) return;
    installingRef.current = model;
    setInstallingModel(model);
    setProgress(null);
    setError(null);
    setCancelled(false);
    setLogPath(null);
    try {
      const result = await window.aozoraApi.installLocalVoice(model);
      if (result.logPath) setLogPath(result.logPath);
      if (result.ok) {
        await refresh();
      } else if (result.cancelled) {
        setCancelled(true);
      } else {
        setError(t('welcome.installFailed', { error: result.error ?? 'Unknown error' }));
      }
    } catch (err) {
      setError(
        t('welcome.installFailed', {
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    } finally {
      installingRef.current = null;
      setInstallingModel(null);
      setProgress(null);
    }
  };

  const progressLabel = (model: QwenModelId): string => {
    if (progress?.step && PROGRESS_STEP_KEYS[progress.step]) {
      return t(PROGRESS_STEP_KEYS[progress.step]);
    }
    if (progress?.message) return progress.message;
    return t(
      model === QWEN_MODEL_SMALL
        ? 'welcome.installStep.qwen-download-small'
        : 'welcome.installStep.qwen-download',
    );
  };

  return (
    <div className="space-y-2">
      {QWEN_MODELS.map((model) => {
        const cached = Boolean(status?.qwenModelsCached?.includes(model));
        const installed = cached && Boolean(status?.uv) && Boolean(status?.mlxAudio);
        const busy = installingModel === model;
        const active = activeModel === model;
        return (
          <div
            key={model}
            className={`rounded-xl border p-3 ${
              active
                ? 'border-indigo-400/70 bg-indigo-500/10'
                : 'border-slate-800 bg-slate-950/60'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  {t(MODEL_LABEL_KEYS[model])}
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                  {t(MODEL_DESC_KEYS[model])}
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
                  disabled={disabled || installingModel !== null}
                  onClick={() => void installModel(model)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  {t('localModel.install', { size: t(MODEL_LABEL_KEYS[model]) })}
                </button>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                <input
                  type="radio"
                  name="qwen-voice-model"
                  checked={active}
                  disabled={disabled || !onSelectModel}
                  onChange={() => onSelectModel?.(model)}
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

      {installingModel && (
        <div className="space-y-1.5 rounded-lg border border-indigo-500/30 bg-indigo-950/20 p-3 text-xs text-indigo-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {progressLabel(installingModel)}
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

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={loading || installingModel !== null}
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

export default QwenModelList;
