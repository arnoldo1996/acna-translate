# ACNA Translate

ACNA Translate imports a document once and reads it side by side in as many
languages as the page can hold at the same time. Put English, Sesotho and
isiZulu on screen together, then keep adding columns until the page is full.
Extra languages continue in aligned blocks below, segment by segment.

Built with the ACNA brand tokens shared with ACNA Locals and ACNA Chat
(dark studio theme by default, paper light theme as an option). Built on the
LOCI pattern: source text first, one small adapter per translation source,
every source credited, and your work kept on your own device.

## Run it

Requires Node.js LTS and npm.

```sh
npm install
npm run dev
```

Then open the URL printed by Vite. No account, no server of our own, and no
key needed to try it: the default engine works straight away.

## How it works

1. Paste text, or import a `.txt`, `.md`, `.srt`, `.vtt` or `.csv` file.
   Subtitle files keep the spoken lines and drop the time codes.
2. The text is split into paragraphs and sentences. Those segments are the
   rows of the page, so every language lines up.
3. Pick a source language (or use Detect) and add target languages.
   South African and African preset buttons add a whole set at once.
4. Press Translate side by side. Columns fill the page width, or fix 2, 3,
   4 or 6 columns at a time. Text size is adjustable.
5. Edit any cell by hand, listen to a column, copy a column, and export the
   full grid as text, CSV or Markdown, or print it.

Translations are cached in localStorage on this device, so re-running a
document does not spend your quota twice. Your document, your language
choices and your engine keys also stay in localStorage only.

## Translation engines

One adapter per engine behind a shared interface in `src/lib/engines.ts`.
Pick the engine in Engine settings. Keys stay on this device and are sent
only to the endpoint you configured.

| Engine | Where it runs | Key needed | Notes |
| --- | --- | --- | --- |
| MyMemory | Cloud, at api.mymemory.translated.net | No | Default. Translation memory plus machine translation. Anonymous use is 5,000 characters a day; adding a contact email raises it to 50,000 a day. Each request takes at most 500 bytes, so the app chunks long segments for you. |
| Vambo AI cloud | Cloud, at api.vambo.ai | Yes, from Vambo Studio | Built for African languages. Vambo documents three letter codes such as eng, zul, xho, sot, afr, swa, fra, plus more languages in their next mode. Their open weight MORENA family (1.5B instruct, Apache 2.0) is the model line behind this work and can also run locally through Ollama. |
| LibreTranslate | Your own server or a hosted instance | Only if your instance asks | Open source translation server. Point the app at your address. |
| Any OpenAI compatible cloud | Cloud endpoint you choose | Yes | OpenAI, OpenRouter, Mistral, Groq and similar endpoints that speak the chat completions format. Set base URL, model and key. |
| Ollama on this computer | Local, at localhost:11434 | No | Local models such as TranslateGemma, or a MORENA GGUF you pulled yourself. |
| On device NLLB 200 | In this browser | No | Meta NLLB 200 distilled 600M through Transformers.js. About 600 MB downloads once, then it works offline. Licence is CC BY-NC 4.0, so this engine is for private study and research. |
| On device Opus MT per pair | In this browser | No | Small Helsinki-NLP MarianMT models, one per pair, through Transformers.js. Each pair downloads once and then works offline. Only pairs published as browser models can be used. |
| Microsoft Azure Translator | Cloud, at Microsoft | Yes, Azure key | Wide language support. Optional regional endpoint. Sent only to Microsoft. |

Model notes, checked against each maker page:

- **Vambo AI MORENA** is a 1.5B decoder trained from scratch for twelve
  Latin script African languages plus English and French, released under
  Apache 2.0. Vambo reports English into five African languages at chrF++
  45.8 in three shot prompting. The training corpus is not released.
- **Helsinki-NLP Opus-MT** is a large family of small per pair MarianMT
  models. They are fast and permissive, and a good fit for a future fully
  on device per pair adapter.
- **MADLAD-400** by Google covers 400 plus languages under Apache 2.0 and
  is a strong candidate for a hosted adapter later.
- **NLLB-200** by Meta covers 200 languages and powers the on device engine
  here, with the non commercial licence noted above.

See `ATTRIBUTION/register.csv` for the source register, in the LOCI style.

## Voice and playback

Open the Voice tab to control how the page sounds.

- Two routes: neural Piper voices that run on this device, or the voices already built into the browser and operating system.
- The Piper voice list is fetched live from the official rhasspy/piper-voices catalogue on Hugging Face. Nothing is baked into the app, so new voices appear as they are published. The default pick per language favours clean single speaker studio voices over large multi speaker audiobook sets, which tend to sound rough despite a high quality label. Every voice stays available in the picker. Selecting a voice downloads it once (tens of MB), then it plays offline.
- Piper coverage today includes English (many voices), Afrikaans, isiXhosa, Sesotho, Setswana, Swahili, French, Spanish, German and Portuguese. isiZulu has no Piper voice yet, so playback falls back to a device voice and the panel says so.
- Controls: Play the page (reads across every column, segment by segment), Play column, Play per segment, Pause, Resume, Stop, speed, pitch for device voices, a voice picker and speaker picker per language, a slow practice mode at about sixty percent speed, repeat playback, and a WAV download per segment when a neural voice exists for that language. Space pauses and resumes while playing.
- The cell being read is highlighted as playback moves.

### Train your own voice (Voice studio)

Open the Voice tab and scroll to Voice studio. It turns the lines of your own document (plus any lines you add yourself) into recording prompts.

1. Name your voice, pick the recording language and the pronunciation voice name the trainer will use.
2. Record each line with the microphone. Takes are converted to mono 22050 Hz wav files on this device, can be played back and re-recorded, and are kept in browser storage until you delete them. Nothing is uploaded.
3. Download the training dataset as a zip: wav files, a metadata.csv in the trainer format, metadata.json, and step by step notes for the open OHF-Voice piper1-gpl trainer (fine-tune from a matching base checkpoint). Training needs a GPU and usually hours, and more clean audio makes a better voice. Twenty to thirty minutes is a sensible first target.
4. Export the trained voice to ONNX with the trainer export tool. It gives you a model file and its config file. Import both files back into Voice studio, assign a language, and your voice appears in the Voice panel for that language and can read the page like any other neural voice. Imported voices stay in browser storage on this device.

More things to poke at: Focus dims every column except one, Surprise language adds a random catalogue language, documents can be saved and reopened from this device, and the reader estimates how long the source takes to hear.

## Learning studio

Open the Learning tab and practise back and forth between a language you know and one you are learning, using the lines already on your page. Nothing is picked for you: both boxes start empty and offer the whole catalogue. Pairs already on your page are offered as shortcuts. If a pair is not on your page yet, a button puts both languages on the page so you can translate it first. Lines without a translation simply do not appear.

- Flashcards: say the line, turn the card over, listen in either language, tap words to hear them on their own, and mark lines as known. Progress is saved on this device per language pair.
- Dictation: listen to the target line, type what you heard, and get a match score. You can also say your answer out loud where the browser supports speech recognition.
- Quiz: read a line in your language and pick its match from the other lines on the page.
- Conversation: talk back and forth in a chat view. Type or speak in your language and your turn appears in the target language too, played out loud. Your partner answers in the target language with a translation underneath. The partner is the model from your Settings engine, the same selection the Translate tab uses. With Ollama or an OpenAI compatible engine selected, the partner is that model and replies live. With a translation only engine, your turns are translated by that engine and replies come from the on-device chat model chosen in Settings (WebLLM, downloads once). Conversation needs no document and no languages on the page first. It starts from whatever you say. Transcripts can be downloaded.
- Shadow practice: play a line in your language, then in the target language, or hear the target line three times while you speak along. Slow practice from the Voice tab applies here too.

## Languages

The catalogue in `src/lib/languages.ts` carries the South African official
languages first (English, isiZulu, isiXhosa, Afrikaans, Sesotho, Sepedi,
Setswana, Xitsonga, siSwati, Tshivenda, isiNdebele), then a working African
set, then a world set. Each entry carries the codes the engines need: ISO
for MyMemory and LibreTranslate, three letter codes for Vambo, and FLORES
200 codes for on device NLLB. Coverage per engine still depends on the
engine: a language can be listed here and still be unavailable for a given
pair on a given engine, in which case that cell shows the engine error and
you can switch engines and retry.

Note on names: Southern Sotho is Sesotho (code `st`, FLORES `sot_Latn`).
Northern Sotho is Sepedi (code `nso`). The app keeps both, because people
ask for Sotho and mean either one.

## Layout

| Path | What |
| --- | --- |
| `src/App.tsx` | Import, language picker, side by side reader grid, export |
| `src/lib/languages.ts` | Language catalogue with per engine codes |
| `src/lib/engines.ts` | One adapter per translation engine, plus the local cache |
| `src/lib/segment.ts` | Segmentation, chunking, language detection |
| `src/lib/export.ts` | Text, CSV and Markdown export and subtitle import cleaning |
| `ATTRIBUTION/register.csv` | Source and licence register |

## Licence

App code is MIT, see `LICENSE`. Third party models and services keep their
own licences: Vambo MORENA weights Apache 2.0, NLLB 200 CC BY-NC 4.0,
MyMemory under its terms of service, LibreTranslate under its licence, and
cloud model providers under their own terms. Machine translation can be
wrong. Check important text with a speaker of the language before you
publish it.
