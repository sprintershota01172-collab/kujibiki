import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import 'fake-indexeddb/auto';

// jsdom の Blob は IndexedDB（fake-indexeddb）の構造化複製で中身が失われるため、
// ブラウザと同じく複製可能な Node 標準の Blob/File を使う
globalThis.Blob = NodeBlob as unknown as typeof Blob;
globalThis.File = NodeFile as unknown as typeof File;
