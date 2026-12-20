import { isSilentReadAloudParagraph, readAloudParagraphs } from './speechText';
import {
  readerContentSegments,
  readerHtmlToText,
  type ReaderImage,
} from './readerImages';

/** Each focus target owns a chapter UTF-16 position, independent of the speech queue. */
export type ParagraphItem = {
  position: number;
  title?: boolean;
  text: string;
  image?: ReaderImage;
  imageNumber?: number;
  speechIndex?: number;
};

/** Keep text runs together across links. Images split runs but never enter HTTP TTS. */
export function paragraphReading(title: string, body: string) {
  const items: ParagraphItem[] = [],
    speech: string[] = [];
  let imageNumber = 0;
  const add = (item: ParagraphItem) => {
    if (!item.image && !item.text.trim()) return;
    if (!item.image && !isSilentReadAloudParagraph(item.text)) {
      item.speechIndex = speech.length;
      speech.push(item.text);
    }
    items.push(item);
  };
  if (title) add({ text: title, position: 0, title: true });
  let position = title ? title.length + 1 : 0;
  for (const line of body.split('\n')) {
    let text = '',
      start = position;
    const flush = () => {
      add({ text, position: start });
      start += text.length;
      text = '';
    };
    const segments = readerContentSegments(line).flatMap(segment =>
      segment.type === 'html'
        ? readerContentSegments(
            readerHtmlToText(segment.html.html, segment.html.baseUrl),
          )
        : [segment],
    );
    for (const segment of segments) {
      if (segment.type === 'image') {
        flush();
        add({
          position: start++,
          text: '',
          image: segment.image,
          imageNumber: ++imageNumber,
        });
      } else if (segment.type === 'link') text += segment.link.text;
      else if (segment.type === 'text') {
        const lines = segment.text.split('\n');
        lines.forEach((part, index) => {
          if (index) {
            flush();
            start++;
          }
          text += readAloudParagraphs(part).join('');
        });
      }
    }
    flush();
    position = start + 1;
  }
  return { items, speech };
}

/** Newlines and positions beyond a shortened chapter belong to the preceding item. */
export function paragraphAt(items: ParagraphItem[], position: number) {
  let found = -1;
  for (let i = 0; i < items.length && items[i].position <= position; i++)
    found = i;
  return found < 0 && items.length ? 0 : found;
}

/** TextPage uses one decimal place and reserves 100.0% for the very last page. */
export function paragraphProgress(
  chapter: number,
  chapters: number,
  page: number,
  pages: number,
) {
  if (!chapters || (!pages && !chapter)) return '0.0%';
  const result = (
    (100 * (chapter + (pages ? (page + 1) / pages : 1))) /
    chapters
  ).toFixed(1);
  return result === '100.0' &&
    pages &&
    (chapter + 1 !== chapters || page + 1 !== pages)
    ? '99.9%'
    : result + '%';
}
