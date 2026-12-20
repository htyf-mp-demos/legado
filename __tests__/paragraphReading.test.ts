import {
  paragraphAt,
  paragraphProgress,
  paragraphReading,
} from '../src/core/paragraphReading';
import {
  readerHtmlMarker,
  readerImageMarker,
  readerLinkMarker,
} from '../src/core/readerImages';

test('keeps whole focus items, numbered images and a distinct speech order', () => {
  const image = readerImageMarker({ src: 'a.jpg' });
  const link = readerLinkMarker({ text: '链接', url: 'https://example.com' });
  const data = paragraphReading(
    '章',
    '　　甲😀' + link + image + '乙\n……\n' + image + '\n末段',
  );
  expect(data.items.map(item => item.imageNumber ?? item.text)).toEqual([
    '章',
    '　　甲😀链接',
    1,
    '乙',
    '……',
    2,
    '末段',
  ]);
  expect(data.speech).toEqual(['章', '　　甲😀链接', '乙', '末段']);
  expect(paragraphAt(data.items, 9)).toBe(2);
  expect(paragraphAt(data.items, 11)).toBe(3);
  expect(paragraphAt(data.items, 9999)).toBe(6);
  expect(paragraphAt([], 0)).toBe(-1);
});
test('HTML keeps its source order and resolves images without speaking their URLs', () => {
  const html = readerHtmlMarker({
    html: '<p>before<img src="a.jpg">after</p>',
    baseUrl: 'https://books.test/one',
  });
  const data = paragraphReading('', html);
  expect(data.speech).toEqual(['before', 'after']);
  expect(data.items[1].image?.src).toBe('https://books.test/a.jpg');
});
test('page-based progress reserves 100% for the actual end', () => {
  expect(paragraphProgress(0, 0, 0, 0)).toBe('0.0%');
  expect(paragraphProgress(0, 2, 0, 3)).toBe('16.7%');
  expect(paragraphProgress(4998, 5000, 0, 1)).toBe('99.9%');
  expect(paragraphProgress(4999, 5000, 0, 1)).toBe('100.0%');
});
