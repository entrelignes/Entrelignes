import { localAiKind } from '@shared/localAiKind';
import type { AiSettingsPublic } from '@shared/types';
import type { MessageKey } from './i18n';

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/** "deepseek-… (online, through Ollama)": which model the own-server engine uses, and where. */
export function localAiLabel(
  t: Translate,
  settings: Pick<AiSettingsPublic, 'localBaseUrl' | 'localModel'>,
): string {
  const model = settings.localModel?.trim();
  if (!model) return t('bookSettings.engineLocal');
  return t(`localAi.${localAiKind(settings.localBaseUrl, model)}`, { model });
}

export function localAiHint(
  t: Translate,
  settings: Pick<AiSettingsPublic, 'localBaseUrl' | 'localModel'>,
): string {
  const model = settings.localModel?.trim();
  if (!model) return t('wizard.engine.local.hint');
  return t(`localAi.hint.${localAiKind(settings.localBaseUrl, model)}`);
}
