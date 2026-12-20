import AdmZip from 'adm-zip';
import { describe, expect, it } from 'vitest';
import { parseEpubBuffer } from './epubLoader';

const CONTAINER_XML = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`;

const OPF_XML = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>テスト小説</dc:title>
    <dc:creator>山田 太郎</dc:creator>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="c1"/>
    <itemref idref="c2"/>
  </spine>
</package>`;

const CH1_XHTML = `<?xml version="1.0"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>1</title></head><body>
  <h1>第一章</h1>
  <p><ruby>大人<rt>うし</rt></ruby>は言った。</p>
  <p>「<ruby>御二人<rt>おふたり</rt></ruby>さん、来て」</p>
</body></html>`;

const CH2_XHTML = `<?xml version="1.0"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>2</title></head><body>
  <h2>第二章</h2>
  <p>夜が明けた。</p>
</body></html>`;

function buildEpub(extraEntries: Record<string, string> = {}): Buffer {
  const zip = new AdmZip();
  zip.addFile('mimetype', Buffer.from('application/epub+zip'));
  zip.addFile('META-INF/container.xml', Buffer.from(CONTAINER_XML));
  zip.addFile('OEBPS/content.opf', Buffer.from(OPF_XML));
  zip.addFile(
    'OEBPS/nav.xhtml',
    Buffer.from('<html xmlns="http://www.w3.org/1999/xhtml"><body><nav></nav></body></html>'),
  );
  zip.addFile('OEBPS/text/ch1.xhtml', Buffer.from(CH1_XHTML));
  zip.addFile('OEBPS/text/ch2.xhtml', Buffer.from(CH2_XHTML));
  for (const [name, content] of Object.entries(extraEntries)) {
    zip.addFile(name, Buffer.from(content));
  }
  return zip.toBuffer();
}

describe('parseEpubBuffer', () => {
  it('タイトル・著者・章・本文を読書順に読み込める', () => {
    const doc = parseEpubBuffer(buildEpub());
    expect(doc.title).toBe('テスト小説');
    expect(doc.author).toBe('山田 太郎');
    expect(doc.chapters.map((c) => c.title)).toEqual(['第一章', '第二章']);

    const narration = doc.lines.find((l) => l.displayText === '大人は言った。');
    expect(narration?.type).toBe('narration');
    expect(narration?.readingText).toBe('うしは言った。');
    expect(narration?.rubyHints).toEqual([{ surface: '大人', reading: 'うし' }]);

    const dialogue = doc.lines.find((l) => l.displayText.startsWith('「御二人'));
    expect(dialogue?.type).toBe('dialogue');
    expect(dialogue?.readingText).toBe('「おふたりさん、来て」');
  });

  it('フォントの難読化だけの暗号化は読み込める', () => {
    const encryption = `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"
      xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
      <enc:EncryptedData>
        <enc:EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/>
        <enc:CipherData><enc:CipherReference URI="OEBPS/font.otf"/></enc:CipherData>
      </enc:EncryptedData>
    </encryption>`;
    const doc = parseEpubBuffer(buildEpub({ 'META-INF/encryption.xml': encryption }));
    expect(doc.chapters.length).toBe(2);
  });

  it('本文が暗号化されている EPUB は DRM として読み込みを拒否する', () => {
    const encryption = `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"
      xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
      <enc:EncryptedData>
        <enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes256-cbc"/>
        <enc:CipherData><enc:CipherReference URI="OEBPS/text/ch1.xhtml"/></enc:CipherData>
      </enc:EncryptedData>
    </encryption>`;
    expect(() => parseEpubBuffer(buildEpub({ 'META-INF/encryption.xml': encryption }))).toThrow(
      'DRM',
    );
  });

  it('rights.xml がある EPUB は DRM として読み込みを拒否する', () => {
    expect(() => parseEpubBuffer(buildEpub({ 'META-INF/rights.xml': '<rights/>' }))).toThrow(
      'DRM',
    );
  });

  it('ZIP として開けないファイルはエラーになる', () => {
    expect(() => parseEpubBuffer(Buffer.from('not a zip'))).toThrow();
  });

  it('OPF の dc:language を読み、英語の本文を文単位に分割する', () => {
    const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>English Novel</dc:title>
    <dc:creator>Jane Doe</dc:creator>
    <dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="c1"/>
  </spine>
</package>`;
    const ch1 = `<?xml version="1.0"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>1</title></head><body>
  <p>Mr. Smith left. He was tired.</p>
</body></html>`;
    const zip = new AdmZip();
    zip.addFile('mimetype', Buffer.from('application/epub+zip'));
    zip.addFile('META-INF/container.xml', Buffer.from(CONTAINER_XML));
    zip.addFile('OEBPS/content.opf', Buffer.from(opf));
    zip.addFile('OEBPS/text/ch1.xhtml', Buffer.from(ch1));

    const doc = parseEpubBuffer(zip.toBuffer());
    expect(doc.language).toBe('en');
    const narration = doc.lines.filter((l) => l.type === 'narration');
    expect(narration.map((l) => l.displayText)).toEqual(['Mr. Smith left.', 'He was tired.']);
  });

  it('英語 EPUB の改行を段落内で連結し、Project Gutenberg のヘッダ・フッタを除外する', () => {
    const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>The Happy Prince</dc:title>
    <dc:creator>Oscar Wilde</dc:creator>
    <dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="c1"/>
  </spine>
</package>`;
    const ch1 = `<?xml version="1.0"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>1</title></head><body>
  <section class="pg-boilerplate pgheader" id="pg-header"><h2>The Project Gutenberg eBook of X</h2><p>License text.</p></section>
  <h2>Chapter One</h2><p>High above the city, on a tall
column, stood the statue.
It was gilded.</p>
  <section id="pg-footer"><h2>THE FULL PROJECT GUTENBERG LICENSE</h2><p>More license.</p></section>
</body></html>`;
    const zip = new AdmZip();
    zip.addFile('mimetype', Buffer.from('application/epub+zip'));
    zip.addFile('META-INF/container.xml', Buffer.from(CONTAINER_XML));
    zip.addFile('OEBPS/content.opf', Buffer.from(opf));
    zip.addFile('OEBPS/text/ch1.xhtml', Buffer.from(ch1));

    const doc = parseEpubBuffer(zip.toBuffer());
    expect(doc.lines.some((l) => l.displayText.includes('Project Gutenberg'))).toBe(false);
    expect(doc.chapters.map((c) => c.title)).toEqual(['Chapter One']);
    const narration = doc.lines.filter((l) => l.type === 'narration');
    expect(narration.map((l) => l.displayText)).toEqual([
      'High above the city, on a tall column, stood the statue.',
      'It was gilded.',
    ]);
  });

  it('日本語 EPUB の段落内改行は従来どおり行として分割される', () => {
    const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>日本語</dc:title>
    <dc:creator>作者</dc:creator>
    <dc:language>ja</dc:language>
  </metadata>
  <manifest>
    <item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="c1"/>
  </spine>
</package>`;
    const ch1 = `<?xml version="1.0"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>1</title></head><body>
  <p>一行目
二行目</p>
</body></html>`;
    const zip = new AdmZip();
    zip.addFile('mimetype', Buffer.from('application/epub+zip'));
    zip.addFile('META-INF/container.xml', Buffer.from(CONTAINER_XML));
    zip.addFile('OEBPS/content.opf', Buffer.from(opf));
    zip.addFile('OEBPS/text/ch1.xhtml', Buffer.from(ch1));

    const doc = parseEpubBuffer(zip.toBuffer());
    expect(doc.lines.filter((l) => l.type === 'narration').map((l) => l.displayText)).toEqual([
      '一行目',
      '二行目',
    ]);
  });
});
