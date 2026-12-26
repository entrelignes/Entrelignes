import type { MessageKey } from '../i18n';

type NewUiKey = Extract<
  MessageKey,
  | 'wizard.title'
  | 'wizard.stepLanguage'
  | 'wizard.stepTranslations'
  | 'wizard.stepAudio'
  | 'wizard.stepSummary'
  | 'wizard.languageHint'
  | 'wizard.languageOther'
  | 'wizard.languageOtherPlaceholder'
  | 'wizard.showTranslation'
  | 'wizard.noTranslation'
  | 'wizard.secondLanguage'
  | 'wizard.none'
  | 'wizard.engine'
  | 'wizard.translateNow'
  | 'wizard.engine.gemini.hint'
  | 'wizard.engine.openai.hint'
  | 'wizard.engine.deepl.hint'
  | 'wizard.engine.local.hint'
  | 'wizard.engine.plamo.hint'
  | 'wizard.readAloud'
  | 'wizard.audioEngine'
  | 'wizard.audioVoice'
  | 'wizard.audioSpeed'
  | 'wizard.noVoices'
  | 'wizard.prepareAudioNow'
  | 'wizard.summaryTranslateAudio'
  | 'wizard.summaryTranslateOnly'
  | 'wizard.summaryAudioOnly'
  | 'wizard.summaryNothing'
  | 'wizard.estimatedTime'
  | 'wizard.minutes'
  | 'wizard.seconds'
  | 'wizard.listAnd'
  | 'wizard.start'
  | 'wizard.back'
  | 'wizard.next'
  | 'wizard.skip'
  | 'wizard.dontShowAgain'
  | 'editor.prepareBook'
  | 'editor.bookSettings'
  | 'bookSettings.title'
  | 'bookSettings.translations'
  | 'bookSettings.audio'
  | 'bookSettings.active'
  | 'bookSettings.noActive'
  | 'bookSettings.unknown'
  | 'bookSettings.olderVersions'
  | 'bookSettings.use'
  | 'bookSettings.delete'
  | 'bookSettings.redoWith'
  | 'bookSettings.start'
  | 'bookSettings.addLanguage'
  | 'bookSettings.remove'
  | 'bookSettings.confirmRemoveLanguage'
  | 'bookSettings.keepReplaceTitle'
  | 'bookSettings.keepIt'
  | 'bookSettings.replaceIt'
  | 'bookSettings.currentNarrator'
  | 'bookSettings.linesReady'
  | 'bookSettings.redoAudioWith'
  | 'bookSettings.prepareAllAudioNow'
  | 'bookSettings.archivedNarrators'
  | 'bookSettings.confirmDeleteNarrator'
  | 'bookSettings.keepAudioTitle'
  | 'bookSettings.close'
  | 'bookSettings.engineLocal'
  | 'shelves.label'
  | 'shelves.all'
  | 'shelves.none'
  | 'shelves.empty'
  | 'shelves.move'
  | 'shelves.moveTitle'
  | 'shelves.here'
  | 'shelves.new'
  | 'shelves.create'
  | 'shelves.failed'
  | 'shelves.hint'
  | 'wizard.keptIn'
  | 'wizard.keptInside'
  | 'localAi.cloud'
  | 'localAi.mac'
  | 'localAi.other'
  | 'localAi.hint.cloud'
  | 'localAi.hint.mac'
  | 'localAi.hint.other'
  | 'localAi.change'
>;

export const NEW_UI_MESSAGES_EN: Record<NewUiKey, string> = {
  'wizard.title': 'Prepare this book',
  'wizard.stepLanguage': 'Language of the book',
  'wizard.stepTranslations': 'Translations',
  'wizard.stepAudio': 'Audio',
  'wizard.stepSummary': 'Summary',
  'wizard.languageHint': 'We detected the language of this book. Change it if it is wrong.',
  'wizard.languageOther': 'Other',
  'wizard.languageOtherPlaceholder': 'Language code (e.g. pt)',
  'wizard.showTranslation': 'Show a translation under each line?',
  'wizard.noTranslation': 'No translation',
  'wizard.secondLanguage': 'Second language (optional)',
  'wizard.none': 'None',
  'wizard.engine': 'Translation engine',
  'wizard.translateNow': 'Translate now',
  'wizard.engine.gemini.hint': 'Gemini: online, needs a key',
  'wizard.engine.openai.hint': 'OpenAI: online, needs a key',
  'wizard.engine.deepl.hint': 'DeepL: online, needs a key',
  'wizard.engine.local.hint': 'Uses your own AI server',
  'wizard.engine.plamo.hint': 'PLaMo: free, on this Mac, needs Ollama',
  'wizard.readAloud': 'Read the book aloud?',
  'wizard.audioEngine': 'Voice engine',
  'wizard.audioVoice': 'Voice',
  'wizard.audioSpeed': 'Speed',
  'wizard.noVoices': 'No voices found. Check that the engine is running.',
  'wizard.prepareAudioNow':
    'Prepare all audio now (takes a while; you can start reading and listening as soon as the first lines are ready)',
  'wizard.summaryTranslateAudio':
    'Entrelignes will translate {count} lines into {langs} with {engine}, then prepare the audio with {voice}.',
  'wizard.summaryTranslateOnly':
    'Entrelignes will translate {count} lines into {langs} with {engine}.',
  'wizard.summaryAudioOnly': 'Entrelignes will prepare the audio with {voice}.',
  'wizard.summaryNothing': 'Entrelignes will save this book to your library.',
  'wizard.estimatedTime': 'Estimated time: about {time}',
  'wizard.minutes': '{count} min',
  'wizard.seconds': '{count} sec',
  'wizard.listAnd': 'and',
  'wizard.start': 'Start',
  'wizard.back': 'Back',
  'wizard.next': 'Next',
  'wizard.skip': 'Skip',
  'wizard.dontShowAgain': "Don't show this again",
  'editor.prepareBook': 'Prepare this book…',
  'editor.bookSettings': 'Book settings',
  'bookSettings.title': 'Book settings',
  'bookSettings.translations': 'Translations',
  'bookSettings.audio': 'Audio',
  'bookSettings.active': 'Active',
  'bookSettings.noActive': 'No active translation',
  'bookSettings.unknown': 'unknown',
  'bookSettings.olderVersions': 'Older versions',
  'bookSettings.use': 'Use',
  'bookSettings.delete': 'Delete',
  'bookSettings.redoWith': 'Redo with…',
  'bookSettings.start': 'Start',
  'bookSettings.addLanguage': 'Add a language',
  'bookSettings.remove': 'Remove',
  'bookSettings.confirmRemoveLanguage': 'Remove all {lang} translations and older versions?',
  'bookSettings.keepReplaceTitle':
    'Keep the current translation as an older version you can switch back to?',
  'bookSettings.keepIt': 'Keep it',
  'bookSettings.replaceIt': 'Replace it',
  'bookSettings.currentNarrator': 'Current narrator',
  'bookSettings.linesReady': '{ready} / {total} lines ready',
  'bookSettings.redoAudioWith': 'Redo the audio with…',
  'bookSettings.prepareAllAudioNow': 'Prepare all audio now',
  'bookSettings.archivedNarrators': 'Older narrators',
  'bookSettings.confirmDeleteNarrator': 'Delete this narrator and its audio files?',
  'bookSettings.keepAudioTitle':
    'Keep the current audio as an older narrator you can switch back to?',
  'bookSettings.close': 'Close',
  'bookSettings.engineLocal': 'Ollama or another AI server',
  'shelves.label': 'Shelves',
  'shelves.all': 'All books',
  'shelves.none': 'Not on a shelf',
  'shelves.empty': 'No book on this shelf yet. Use … → Move to a shelf on a book.',
  'shelves.move': 'Move to a shelf…',
  'shelves.moveTitle': 'Move “{title}” to a shelf',
  'shelves.here': 'here now',
  'shelves.new': 'Name of a new shelf',
  'shelves.create': 'Create and move',
  'shelves.failed': 'The book could not be moved there. Try another name.',
  'shelves.hint': 'A shelf is a subfolder of your library folder. To rename or remove one, use the Finder. Other Macs that share this folder need Entrelignes 1.5.2 or later to see the books on shelves.',
  'wizard.keptIn': 'The book is kept here: {path}. You can put it on a shelf later from the Library.',
  'wizard.keptInside': 'The book is kept inside the app. To keep your books in a folder of your choice, use Change at the bottom of the Library.',
  'localAi.cloud': '{model} (online, through Ollama)',
  'localAi.mac': '{model} (on this Mac)',
  'localAi.other': '{model} (another server)',
  'localAi.hint.cloud': 'The text is sent to Ollama’s servers, with your Ollama account.',
  'localAi.hint.mac': 'Free; nothing leaves this Mac.',
  'localAi.hint.other': 'The text is sent to the server you chose in Settings → Translation & AI.',
  'localAi.change': 'Change the model in Settings → Translation & AI.',
};

export const NEW_UI_MESSAGES_FR: Record<NewUiKey, string> = {
  'wizard.title': 'Préparer ce livre',
  'wizard.stepLanguage': 'Langue du livre',
  'wizard.stepTranslations': 'Traductions',
  'wizard.stepAudio': 'Audio',
  'wizard.stepSummary': 'Résumé',
  'wizard.languageHint': 'Nous avons détecté la langue de ce livre. Modifiez-la si elle est incorrecte.',
  'wizard.languageOther': 'Autre',
  'wizard.languageOtherPlaceholder': 'Code de langue (ex. pt)',
  'wizard.showTranslation': 'Afficher une traduction sous chaque ligne ?',
  'wizard.noTranslation': 'Pas de traduction',
  'wizard.secondLanguage': 'Deuxième langue (facultatif)',
  'wizard.none': 'Aucune',
  'wizard.engine': 'Moteur de traduction',
  'wizard.translateNow': 'Traduire maintenant',
  'wizard.engine.gemini.hint': 'Gemini : en ligne, clé requise',
  'wizard.engine.openai.hint': 'OpenAI : en ligne, clé requise',
  'wizard.engine.deepl.hint': 'DeepL : en ligne, clé requise',
  'wizard.engine.local.hint': 'Utilise votre propre serveur IA',
  'wizard.engine.plamo.hint': 'PLaMo : gratuit, sur ce Mac, nécessite Ollama',
  'wizard.readAloud': 'Lire le livre à voix haute ?',
  'wizard.audioEngine': 'Moteur de voix',
  'wizard.audioVoice': 'Voix',
  'wizard.audioSpeed': 'Vitesse',
  'wizard.noVoices': 'Aucune voix trouvée. Vérifiez que le moteur est démarré.',
  'wizard.prepareAudioNow':
    'Préparer tout l’audio maintenant (cela prend du temps ; vous pouvez commencer à lire et à écouter dès que les premières lignes sont prêtes)',
  'wizard.summaryTranslateAudio':
    'Entrelignes va traduire {count} lignes en {langs} avec {engine}, puis préparer l’audio avec {voice}.',
  'wizard.summaryTranslateOnly':
    'Entrelignes va traduire {count} lignes en {langs} avec {engine}.',
  'wizard.summaryAudioOnly': 'Entrelignes va préparer l’audio avec {voice}.',
  'wizard.summaryNothing': 'Entrelignes va enregistrer ce livre dans votre bibliothèque.',
  'wizard.estimatedTime': 'Temps estimé : environ {time}',
  'wizard.minutes': '{count} min',
  'wizard.seconds': '{count} s',
  'wizard.listAnd': 'et',
  'wizard.start': 'Démarrer',
  'wizard.back': 'Retour',
  'wizard.next': 'Suivant',
  'wizard.skip': 'Passer',
  'wizard.dontShowAgain': 'Ne plus afficher ce message',
  'editor.prepareBook': 'Préparer ce livre…',
  'editor.bookSettings': 'Réglages du livre',
  'bookSettings.title': 'Réglages du livre',
  'bookSettings.translations': 'Traductions',
  'bookSettings.audio': 'Audio',
  'bookSettings.active': 'Active',
  'bookSettings.noActive': 'Aucune traduction active',
  'bookSettings.unknown': 'inconnu',
  'bookSettings.olderVersions': 'Anciennes versions',
  'bookSettings.use': 'Utiliser',
  'bookSettings.delete': 'Supprimer',
  'bookSettings.redoWith': 'Refaire avec…',
  'bookSettings.start': 'Démarrer',
  'bookSettings.addLanguage': 'Ajouter une langue',
  'bookSettings.remove': 'Supprimer',
  'bookSettings.confirmRemoveLanguage':
    'Supprimer toutes les traductions {lang} et leurs anciennes versions ?',
  'bookSettings.keepReplaceTitle':
    'Conserver la traduction actuelle comme ancienne version réutilisable ?',
  'bookSettings.keepIt': 'La garder',
  'bookSettings.replaceIt': 'La remplacer',
  'bookSettings.currentNarrator': 'Narrateur actuel',
  'bookSettings.linesReady': '{ready} / {total} lignes prêtes',
  'bookSettings.redoAudioWith': 'Refaire l’audio avec…',
  'bookSettings.prepareAllAudioNow': 'Préparer tout l’audio maintenant',
  'bookSettings.archivedNarrators': 'Anciens narrateurs',
  'bookSettings.confirmDeleteNarrator': 'Supprimer ce narrateur et ses fichiers audio ?',
  'bookSettings.keepAudioTitle':
    'Conserver l’audio actuel comme ancien narrateur réutilisable ?',
  'bookSettings.close': 'Fermer',
  'bookSettings.engineLocal': 'Ollama ou autre serveur IA',
  'shelves.label': 'Étagères',
  'shelves.all': 'Tous les livres',
  'shelves.none': 'Sans étagère',
  'shelves.empty': 'Aucun livre sur cette étagère. Utilisez … → Ranger sur une étagère sur un livre.',
  'shelves.move': 'Ranger sur une étagère…',
  'shelves.moveTitle': 'Ranger « {title} » sur une étagère',
  'shelves.here': 'ici actuellement',
  'shelves.new': 'Nom d’une nouvelle étagère',
  'shelves.create': 'Créer et ranger',
  'shelves.failed': 'Le livre n’a pas pu être rangé là. Essayez un autre nom.',
  'shelves.hint': 'Une étagère est un sous-dossier du dossier de la bibliothèque. Pour la renommer ou la supprimer, utilisez le Finder. Les autres Mac qui partagent ce dossier ont besoin d’Entrelignes 1.5.2 ou plus récent pour voir les livres rangés sur les étagères.',
  'wizard.keptIn': 'Le livre est rangé ici : {path}. Vous pourrez le mettre sur une étagère depuis la bibliothèque.',
  'wizard.keptInside': 'Le livre est rangé dans l’application. Pour garder vos livres dans un dossier de votre choix, utilisez Changer en bas de la bibliothèque.',
  'localAi.cloud': '{model} (en ligne, par Ollama)',
  'localAi.mac': '{model} (sur ce Mac)',
  'localAi.other': '{model} (autre serveur)',
  'localAi.hint.cloud': 'Le texte est envoyé aux serveurs d’Ollama, avec votre compte Ollama.',
  'localAi.hint.mac': 'Gratuit ; rien ne quitte ce Mac.',
  'localAi.hint.other': 'Le texte est envoyé au serveur choisi dans Paramètres → Traduction et IA.',
  'localAi.change': 'Le modèle se change dans Paramètres → Traduction et IA.',
};
