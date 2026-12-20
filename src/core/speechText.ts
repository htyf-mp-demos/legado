import { readerContentSegments } from './readerImages';

/** Strip renderer markers without reading image addresses or HTML implementation details aloud. */
export function readAloudParagraphs(content: string) {
  const plain = readerContentSegments(content)
    .map(segment => {
      if (segment.type === 'text') return segment.text;
      if (segment.type === 'link') return segment.link.text;
      if (segment.type === 'html')
        return segment.html.html.replace(/<[^>]*>/g, '');
      return '';
    })
    .join('');
  return plain
    .replace(
      /\{\{HTYF_(?:RUBY|HEADING):([^}]+)\}\}/g,
      (_all, encoded: string) => {
        try {
          const value = JSON.parse(decodeURIComponent(encoded));
          return String(value.base ?? value.text ?? '');
        } catch {
          return '';
        }
      },
    )
    .split(/\r?\n/)
    .filter(paragraph => paragraph.length > 0);
}

/** Android AppPattern.notReadAloudRegex: punctuation/symbol-only paragraphs are silent. */
export function isSilentReadAloudParagraph(text: string) {
  return !text || /^[\s\p{C}\p{P}\p{Z}\p{S}]+$/u.test(text);
}
