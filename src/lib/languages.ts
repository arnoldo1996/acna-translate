/**
 * Language catalogue for ACNA Translate.
 * Codes: iso (MyMemory, LibreTranslate, generic APIs), flores (NLLB on device),
 * vambo (Vambo AI three letter codes). Group is only for preset shortcuts.
 */
export interface Lang {
  iso: string;
  name: string;
  native: string;
  flores?: string;
  vambo?: string;
  group: 'South Africa' | 'Africa' | 'World';
  rtl?: boolean;
}

export const LANGUAGES: Lang[] = [
  // South Africa first: the eleven official languages plus widely used ones.
  { iso: 'en', name: 'English', native: 'English', flores: 'eng_Latn', vambo: 'eng', group: 'South Africa' },
  { iso: 'zu', name: 'Zulu', native: 'isiZulu', flores: 'zul_Latn', vambo: 'zul', group: 'South Africa' },
  { iso: 'xh', name: 'Xhosa', native: 'isiXhosa', flores: 'xho_Latn', vambo: 'xho', group: 'South Africa' },
  { iso: 'af', name: 'Afrikaans', native: 'Afrikaans', flores: 'afr_Latn', vambo: 'afr', group: 'South Africa' },
  { iso: 'st', name: 'Southern Sotho', native: 'Sesotho', flores: 'sot_Latn', vambo: 'sot', group: 'South Africa' },
  { iso: 'nso', name: 'Northern Sotho', native: 'Sepedi', flores: 'nso_Latn', vambo: 'nso', group: 'South Africa' },
  { iso: 'tn', name: 'Tswana', native: 'Setswana', flores: 'tsn_Latn', vambo: 'tsn', group: 'South Africa' },
  { iso: 'ts', name: 'Tsonga', native: 'Xitsonga', flores: 'tso_Latn', vambo: 'tso', group: 'South Africa' },
  { iso: 'ss', name: 'Swati', native: 'siSwati', flores: 'ssw_Latn', vambo: 'ssw', group: 'South Africa' },
  { iso: 've', name: 'Venda', native: 'Tshivenda', flores: 'ven_Latn', group: 'South Africa' },
  { iso: 'nr', name: 'Ndebele (South)', native: 'isiNdebele', flores: 'nbl_Latn', group: 'South Africa' },
  { iso: 'nd', name: 'Ndebele', native: 'isiNdebele', flores: 'nde_Latn', group: 'South Africa' },
  // Africa
  { iso: 'sw', name: 'Swahili', native: 'Kiswahili', flores: 'swa_Latn', vambo: 'swh', group: 'Africa' },
  { iso: 'ha', name: 'Hausa', native: 'Hausa', flores: 'hau_Latn', vambo: 'hau', group: 'Africa' },
  { iso: 'yo', name: 'Yoruba', native: 'Yorùbá', flores: 'yor_Latn', vambo: 'yor', group: 'Africa' },
  { iso: 'ig', name: 'Igbo', native: 'Igbo', flores: 'ibo_Latn', vambo: 'ibo', group: 'Africa' },
  { iso: 'am', name: 'Amharic', native: 'አማርኛ', flores: 'amh_Ethi', vambo: 'amh', group: 'Africa' },
  { iso: 'so', name: 'Somali', native: 'Soomaali', flores: 'som_Latn', group: 'Africa' },
  { iso: 'sn', name: 'Shona', native: 'ChiShona', flores: 'sna_Latn', vambo: 'sna', group: 'Africa' },
  { iso: 'rw', name: 'Kinyarwanda', native: 'Ikinyarwanda', flores: 'kin_Latn', vambo: 'kin', group: 'Africa' },
  { iso: 'ny', name: 'Chichewa', native: 'Chichewa', flores: 'nya_Latn', vambo: 'nya', group: 'Africa' },
  { iso: 'ln', name: 'Lingala', native: 'Lingála', flores: 'lin_Latn', vambo: 'lin', group: 'Africa' },
  { iso: 'wo', name: 'Wolof', native: 'Wolof', flores: 'wol_Latn', group: 'Africa' },
  { iso: 'ff', name: 'Fulani', native: 'Fulfulde', flores: 'ful_Latn', vambo: 'fuv', group: 'Africa' },
  { iso: 'ewe', name: 'Ewe', native: 'Eʋegbe', flores: 'ewe_Latn', vambo: 'ewe', group: 'Africa' },
  { iso: 'lug', name: 'Ganda', native: 'Oluganda', flores: 'lug_Latn', vambo: 'lug', group: 'Africa' },
  { iso: 'pcm', name: 'Nigerian Pidgin', native: 'Naijá', flores: 'eng_Latn', group: 'Africa' },
  { iso: 'kri', name: 'Krio', native: 'Krio', group: 'Africa' },
  // World
  { iso: 'fr', name: 'French', native: 'Français', flores: 'fra_Latn', vambo: 'fra', group: 'World' },
  { iso: 'es', name: 'Spanish', native: 'Español', flores: 'spa_Latn', vambo: 'spa', group: 'World' },
  { iso: 'pt', name: 'Portuguese', native: 'Português', flores: 'por_Latn', vambo: 'por', group: 'World' },
  { iso: 'de', name: 'German', native: 'Deutsch', flores: 'deu_Latn', vambo: 'deu', group: 'World' },
  { iso: 'it', name: 'Italian', native: 'Italiano', flores: 'ita_Latn', vambo: 'ita', group: 'World' },
  { iso: 'nl', name: 'Dutch', native: 'Nederlands', flores: 'nld_Latn', vambo: 'nld', group: 'World' },
  { iso: 'ar', name: 'Arabic', native: 'العربية', flores: 'arb_Arab', vambo: 'arb', group: 'World', rtl: true },
  { iso: 'fa', name: 'Persian', native: 'فارسی', flores: 'pes_Arab', group: 'World', rtl: true },
  { iso: 'ur', name: 'Urdu', native: 'اردو', flores: 'urd_Arab', group: 'World', rtl: true },
  { iso: 'he', name: 'Hebrew', native: 'עברית', flores: 'heb_Hebr', vambo: 'heb', group: 'World', rtl: true },
  { iso: 'hi', name: 'Hindi', native: 'हिन्दी', flores: 'hin_Deva', group: 'World' },
  { iso: 'zh-CN', name: 'Chinese (Simplified)', native: '简体中文', flores: 'zho_Hans', group: 'World' },
  { iso: 'zh-TW', name: 'Chinese (Traditional)', native: '繁體中文', flores: 'zho_Hant', group: 'World' },
  { iso: 'ja', name: 'Japanese', native: '日本語', flores: 'jpn_Jpan', group: 'World' },
  { iso: 'ko', name: 'Korean', native: '한국어', flores: 'kor_Hang', group: 'World' },
  { iso: 'ru', name: 'Russian', native: 'Русский', flores: 'rus_Cyrl', vambo: 'rus', group: 'World' },
  { iso: 'uk', name: 'Ukrainian', native: 'Українська', flores: 'ukr_Cyrl', group: 'World' },
  { iso: 'pl', name: 'Polish', native: 'Polski', flores: 'pol_Latn', group: 'World' },
  { iso: 'tr', name: 'Turkish', native: 'Türkçe', flores: 'tur_Latn', group: 'World' },
  { iso: 'id', name: 'Indonesian', native: 'Bahasa Indonesia', flores: 'ind_Latn', group: 'World' },
  { iso: 'ms', name: 'Malay', native: 'Bahasa Melayu', flores: 'zsm_Latn', group: 'World' },
  { iso: 'vi', name: 'Vietnamese', native: 'Tiếng Việt', flores: 'vie_Latn', group: 'World' },
  { iso: 'th', name: 'Thai', native: 'ไทย', flores: 'tha_Thai', group: 'World' },
  { iso: 'el', name: 'Greek', native: 'Ελληνικά', flores: 'ell_Grek', group: 'World' },
  { iso: 'sv', name: 'Swedish', native: 'Svenska', flores: 'swe_Latn', group: 'World' },
  { iso: 'no', name: 'Norwegian', native: 'Norsk', flores: 'nno_Latn', vambo: 'nob', group: 'World' },
  { iso: 'da', name: 'Danish', native: 'Dansk', flores: 'dan_Latn', group: 'World' },
  { iso: 'fi', name: 'Finnish', native: 'Suomi', flores: 'fin_Latn', group: 'World' },
  { iso: 'ga', name: 'Irish', native: 'Gaeilge', flores: 'gle_Latn', group: 'World' },
  { iso: 'cy', name: 'Welsh', native: 'Cymraeg', flores: 'cym_Latn', group: 'World' },
  { iso: 'eu', name: 'Basque', native: 'Euskara', flores: 'eus_Latn', group: 'World' },
  { iso: 'ca', name: 'Catalan', native: 'Català', flores: 'cat_Latn', group: 'World' },
];

export const LANG_MAP = new Map<string, Lang>(LANGUAGES.map((l) => [l.iso, l]));
export const LANG_LIST = [...LANG_MAP.values()];
export const langByIso = (iso: string): Lang => LANG_MAP.get(iso) ?? { iso, name: iso, native: iso, group: 'World' };

/** Presets are derived from the catalogue groups, not maintained as separate lists. */
export const presetByGroup = (group: Lang['group']): string[] => LANG_LIST.filter((l) => l.group === group).map((l) => l.iso);
