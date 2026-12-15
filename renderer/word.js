// Le texte en document Word : OOXML dans un ZIP non compressé, écrit ici, sans dépendance (même base que
// l'export du compte rendu de l'assistant de réunion, web/word-export.js). Un paragraphe par tour de parole,
// la voix et l'horaire au-dessus. La version anonymisée n'a ni titre ni nom donné à une voix.
import { turnsOf, defaultName } from './locuteurs.js';

const xml = value => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const enc = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => { for (let b = 0; b < 8; b++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1; return i >>> 0; });
function crc32(bytes) { let crc = 0xffffffff; for (const b of bytes) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }

function zip(files) {
  const parts = [], directory = [];
  let offset = 0, size = 0;
  for (const [name, content] of Object.entries(files)) {
    const n = enc.encode(name), data = enc.encode(content), crc = crc32(data);
    const header = new Uint8Array(30 + n.length), v = new DataView(header.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x800, true); v.setUint16(12, 33, true);
    v.setUint32(14, crc, true); v.setUint32(18, data.length, true); v.setUint32(22, data.length, true); v.setUint16(26, n.length, true); header.set(n, 30);
    const central = new Uint8Array(46 + n.length), c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint16(14, 33, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, n.length, true); c.setUint32(42, offset, true); central.set(n, 46);
    parts.push(header, data); directory.push(central); offset += header.length + data.length; size += central.length;
  }
  const end = new Uint8Array(22), e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, directory.length, true); e.setUint16(10, directory.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);
  const out = new Uint8Array(offset + size + end.length);
  let at = 0;
  for (const part of [...parts, ...directory, end]) { out.set(part, at); at += part.length; }
  return out;
}

const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const paragraph = (text, style = 'Normal') => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`;
// La voix en gras et l'horaire à côté, sur la ligne qui ouvre le tour.
const heading = (name, time) => `<w:p><w:pPr><w:pStyle w:val="Speaker"/></w:pPr>${name ? `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${xml(name)}</w:t></w:r><w:r><w:t xml:space="preserve">  </w:t></w:r>` : ''}<w:r><w:rPr><w:color w:val="53655F"/></w:rPr><w:t>${xml(time)}</w:t></w:r></w:p>`;
const clock = seconds => { const t = Math.floor(Number(seconds) || 0), h = Math.floor(t / 3600), pad = v => String(v).padStart(2, '0'); return `${h ? `${h}:` : ''}${pad(Math.floor(t / 60) % 60)}:${pad(t % 60)}`; };

/** Octets d'un .docx : `titre` et `details` absents de la version anonymisée. */
export function transcriptWord({ titre, details, segments, names = new Map(), anonyme = false }) {
  if(anonyme)names=new Map([...new Set(segments.map(s=>s.locuteur).filter(Boolean))].map(id=>[id,defaultName(id)]));
  let body = anonyme
    ? paragraph('TEXTE ANONYMISÉ', 'Subtitle') + paragraph('Anonymisation automatique, réglée large et sans relecture : relisez avant de partager ce texte.', 'Note')
    : paragraph('TRANSCRIPTION', 'Subtitle') + paragraph(titre, 'Title') + (details ? paragraph(details, 'Meta') : '');
  for (const turn of turnsOf(segments)) {
    body += heading(segments[turn.indices[0]].non_attribue ? 'Non attribué' : names.get(turn.locuteur), clock(turn.debut));
    body += paragraph(turn.indices.map(index => String(segments[index].texte).trim()).join(' '), 'Reading');
  }
  body += paragraph('Texte produit automatiquement sur cet ordinateur par Expect Transcription, à relire : les noms propres et les termes techniques peuvent être déformés.', 'Note');
  const style = (id, name, size, color, extra = '', p = '', before = 0) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:pPr>${p}<w:spacing w:before="${before}" w:after="120" w:line="276" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="${size}"/><w:color w:val="${color}"/>${extra}</w:rPr></w:style>`;
  const serif = '<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>';
  const styles = `<w:styles xmlns:w="${ns}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr><w:rPr><w:color w:val="1C2A3A"/></w:rPr></w:style>${style('Title', 'Title', 44, '1C2A3A', serif, '<w:keepNext/>')}${style('Subtitle', 'Subtitle', 19, '005A8C', '<w:b/>', '<w:keepNext/>')}${style('Meta', 'Metadata', 20, '53655F')}${style('Speaker', 'Speaker', 20, '1C2A3A', '', '<w:keepNext/>', 240)}${style('Reading', 'Reading', 23, '1C2A3A', serif)}${style('Note', 'Note', 18, '53655F', '', '', 240)}</w:styles>`;
  return zip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="document" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'word/styles.xml': styles,
    'word/document.xml': `<w:document xmlns:w="${ns}"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440"/></w:sectPr></w:body></w:document>`
  });
}
