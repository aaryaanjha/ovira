import { inflateRawSync } from "node:zlib";
import { InputError } from "./validation.mjs";

const maximumDocumentBytes = 10 * 1024 * 1024;
const maximumXmlBytes = 5 * 1024 * 1024;

// The entries of a Word, Excel or PowerPoint file (all three are zip files), by name.
function directory(bytes) {
  const searchStart = Math.max(0, bytes.length - 65557);
  let endOffset = -1;
  for (let offset = bytes.length - 22; offset >= searchStart; offset--) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0 || endOffset + 22 > bytes.length) throw new InputError("This is not a valid DOCX document.");

  const diskNumber = bytes.readUInt16LE(endOffset + 4);
  const directoryDisk = bytes.readUInt16LE(endOffset + 6);
  const entryCount = bytes.readUInt16LE(endOffset + 10);
  const directorySize = bytes.readUInt32LE(endOffset + 12);
  const directoryOffset = bytes.readUInt32LE(endOffset + 16);
  if (diskNumber || directoryDisk || entryCount === 0xffff || directoryOffset === 0xffffffff ||
      directorySize === 0xffffffff || directoryOffset + directorySize > endOffset) {
    throw new InputError("This DOCX format is not supported.");
  }

  let offset = directoryOffset;
  const found = new Map();
  for (let index = 0; index < entryCount; index++) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== 0x02014b50) {
      throw new InputError("This is not a valid DOCX document.");
    }
    const flags = bytes.readUInt16LE(offset + 8);
    const method = bytes.readUInt16LE(offset + 10);
    const compressedSize = bytes.readUInt32LE(offset + 20);
    const expandedSize = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const localOffset = bytes.readUInt32LE(offset + 42);
    const entryEnd = offset + 46 + nameLength + extraLength + commentLength;
    if (entryEnd > bytes.length) throw new InputError("This is not a valid DOCX document.");
    const name = bytes.toString("utf8", offset + 46, offset + 46 + nameLength);
    found.set(name, { flags, method, compressedSize, expandedSize, localOffset });
    offset = entryEnd;
  }
  return found;
}

function entryText(bytes, documentEntry) {
  if (!documentEntry) throw new InputError("The DOCX file does not contain article text.");
  const { flags, method, compressedSize, expandedSize, localOffset } = documentEntry;
  if (flags & 1) throw new InputError("Password-protected DOCX files are not supported.");
  if (expandedSize > maximumXmlBytes || localOffset + 30 > bytes.length ||
      bytes.readUInt32LE(localOffset) !== 0x04034b50) {
    throw new InputError("The DOCX document is invalid or too large.");
  }
  const nameLength = bytes.readUInt16LE(localOffset + 26);
  const extraLength = bytes.readUInt16LE(localOffset + 28);
  const dataOffset = localOffset + 30 + nameLength + extraLength;
  if (dataOffset + compressedSize > bytes.length) throw new InputError("This is not a valid DOCX document.");
  const compressed = bytes.subarray(dataOffset, dataOffset + compressedSize);
  let xml;
  if (method === 0) xml = compressed;
  else if (method === 8) {
    try {
      xml = inflateRawSync(compressed, { maxOutputLength: maximumXmlBytes });
    } catch {
      throw new InputError("The DOCX document could not be decompressed.");
    }
  } else throw new InputError("This DOCX compression format is not supported.");

  if (xml.length !== expandedSize || xml.length > maximumXmlBytes) {
    throw new InputError("The DOCX document is invalid or too large.");
  }
  return xml.toString("utf8");
}

// One part of an Office file as text, or "" when it has none. `names` lists what it holds.
export function officeParts(bytes) {
  const found = directory(bytes);
  return { names: [...found.keys()], read: name => found.has(name) ? entryText(bytes, found.get(name)) : "" };
}

export function decodeXmlText(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/g, (entity, value) => {
    if (value === "amp") return "&";
    if (value === "lt") return "<";
    if (value === "gt") return ">";
    if (value === "quot") return '"';
    if (value === "apos") return "'";
    const codePoint = value[1].toLowerCase() === "x"
      ? Number.parseInt(value.slice(2), 16)
      : Number.parseInt(value.slice(1), 10);
    return Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
      ? String.fromCodePoint(codePoint)
      : "";
  });
}

export function extractDocxText(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 22 || bytes.length > maximumDocumentBytes ||
      bytes.readUInt32LE(0) !== 0x04034b50) {
    throw new InputError("Upload a valid DOCX document no larger than 10 MB.");
  }
  const xml = entryText(bytes, directory(bytes).get("word/document.xml"));
  const paragraphs = [];
  for (const [, paragraph] of xml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)) {
    // Breaks and tabs often carry attributes (for example <w:br w:type="page"/>), and <w:cr/> is
    // also a line break; missing them would run neighbouring words together.
    const text = [...paragraph.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab(?:\s[^>]*)?\/>|<w:(?:br|cr)(?:\s[^>]*)?\/>/g)]
      // "<w:tab" also starts with "<w:t", so test for text by its captured content instead.
      .map(([node, content]) => content !== undefined ? decodeXmlText(content) : node.startsWith("<w:tab") ? "\t" : "\n")
      .join("")
      .trim();
    if (text) paragraphs.push(text);
  }
  const text = paragraphs.join("\n\n").trim();
  if (!text) throw new InputError("No readable article text was found in the DOCX file.");
  return text;
}
