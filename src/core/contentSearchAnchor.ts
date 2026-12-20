/** Native ContentSearchScope ordinals. Only the compact anchor crosses navigation. */
export type SearchScope = 'all' | 'down' | 'up';
export type SearchAnchor = {
  chapterIndex: number;
  inTitle: boolean;
  position: number;
  sourceLength: number;
  sourceDigest: string;
  before: string;
  after: string;
};

/** Kotlin hashes UTF-16 units in big-endian order, including unpaired surrogates. */
function fingerprint(text: string) {
  const crypto =
    require('react-native-quick-crypto') as typeof import('react-native-quick-crypto');
  const hash = crypto.createHash('sha256');
  const chunk = new Uint8Array(4096);
  for (let offset = 0; offset < text.length; offset += 2048) {
    const size = Math.min(2048, text.length - offset);
    for (let n = 0; n < size; n++) {
      const unit = text.charCodeAt(offset + n);
      chunk[n * 2] = unit >>> 8;
      chunk[n * 2 + 1] = unit & 255;
    }
    hash.update(chunk.subarray(0, size * 2));
  }
  return hash.digest('hex');
}

/** Mirror layout coordinates. A changed section is safe only with a unique context. */
export function searchText(chapterIndex: number, title: string, body: string) {
  const prefix = title ? title + '\n' : '';
  const sections = [prefix, body.replace(/\n$/, '')];
  const digests: string[] = [];
  const digest = (part: number) =>
    (digests[part] ??= fingerprint(sections[part]));
  const text = prefix + sections[1];
  return {
    text,
    capture(position: number): SearchAnchor | undefined {
      if (
        !Number.isInteger(position) ||
        position < 0 ||
        position > text.length + Number(body.endsWith('\n'))
      )
        return;
      const inTitle = position < prefix.length;
      const part = inTitle ? 0 : 1;
      const section = sections[part];
      const local = Math.min(
        section.length,
        position - (inTitle ? 0 : prefix.length),
      );
      return {
        chapterIndex,
        inTitle,
        position: local,
        sourceLength: section.length,
        sourceDigest: digest(part),
        before: section.slice(Math.max(0, local - 32), local),
        after: section.slice(local, local + 64),
      };
    },
    resolve(anchor: SearchAnchor) {
      if (anchor.chapterIndex !== chapterIndex) return;
      const part = anchor.inTitle ? 0 : 1;
      const section = sections[part],
        offset = anchor.inTitle ? 0 : prefix.length;
      if (
        section.length === anchor.sourceLength &&
        digest(part) === anchor.sourceDigest
      )
        return offset + anchor.position;
      const context = anchor.before + anchor.after;
      if (!context) return;
      const at = section.indexOf(context);
      if (at >= 0 && section.indexOf(context, at + 1) < 0)
        return offset + at + anchor.before.length;
    },
  };
}

/** Missing or ambiguous cached text must never silently expand a directional query. */
export class SearchAnchorUnavailable extends Error {}
