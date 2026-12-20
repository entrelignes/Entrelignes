export interface EjdictParsedLine {
  headword: string;
  pos: string;
  gloss: string;
  forms: string[];
}

export const MAX_LEMMAS_PER_FORM: number;
export const MAX_POS_ROWS_PER_LEMMA: number;
export const MAX_EJDICT_SENSES: number;
export const MAX_EJDICT_GLOSS_CHARS: number;
export const MAX_KAIKKI_SENSES: number;
export const MAX_KAIKKI_GLOSS_CHARS: number;

export function mapEjdictPos(mark: string): string;
export function cleanEjdictGloss(definition: string): string;
export function ejdictFormsFrom(definition: string): string[];
export function parseEjdictLine(line: string): EjdictParsedLine | null;

export function glossFromKaikki(senses: unknown[]): string;
export function formOfLemmasFromKaikki(senses: unknown[]): string[];
export function formsFromKaikki(entry: unknown): string[];
export function addFormMapping(
  forms: Record<string, string[]>,
  form: string,
  lemma: string,
  max?: number
): void;
export function addKaikkiEntry(
  entries: Record<string, [string, string][]>,
  forms: Record<string, string[]>,
  entry: unknown
): void;
