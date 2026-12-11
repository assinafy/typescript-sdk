import { promises as fs } from 'node:fs';
import path from 'node:path';
import { ValidationError } from '../errors';
import { assertNonEmptyString, assertRecord } from '../utils';

/** Maximum upload size accepted by the API (hard limit, 25 MB). */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** Input for a file upload: either an on-disk file or an in-memory buffer. */
export type FileUploadSource =
    | { filePath: string; fileName?: string }
    | { buffer: Buffer; fileName: string };

/** Input accepted by document/template uploads (PDF, DOC, DOCX or ODT). */
export type DocumentUploadSource = FileUploadSource;

/** Resolve an upload source into a `{ buffer, fileName }` pair. */
export async function loadSource(
    source: FileUploadSource,
    options: { maxBytes?: number } = {},
): Promise<{ buffer: Buffer; fileName: string }> {
    assertRecord(options, 'upload options');
    if (!source || typeof source !== 'object') {
        throw new ValidationError('Upload source is required');
    }
    if ('buffer' in source) {
        if (!Buffer.isBuffer(source.buffer)) {
            throw new ValidationError('buffer must be a Node Buffer');
        }
        if (typeof source.fileName !== 'string' || !source.fileName.trim()) {
            throw new ValidationError('fileName is required when uploading a Buffer');
        }
        if (options.maxBytes !== undefined && source.buffer.byteLength > options.maxBytes) {
            throw fileTooLarge(source.buffer.byteLength, options.maxBytes);
        }
        return { buffer: source.buffer, fileName: source.fileName };
    }
    if (typeof source.filePath !== 'string' || !source.filePath.trim()) {
        throw new ValidationError('filePath is required');
    }
    if (
        source.fileName !== undefined &&
        (typeof source.fileName !== 'string' || !source.fileName.trim())
    ) {
        throw new ValidationError('fileName cannot be empty');
    }

    let fileSize: number;
    try {
        const stats = await fs.stat(source.filePath);
        if (!stats.isFile()) {
            throw new ValidationError('Upload path must reference a regular file', {
                filePath: source.filePath,
            });
        }
        fileSize = stats.size;
    } catch (error) {
        if (error instanceof ValidationError) throw error;
        throw new ValidationError('Unable to access upload file', {
            filePath: source.filePath,
            reason: error instanceof Error ? error.message : String(error),
        });
    }

    if (options.maxBytes !== undefined && fileSize > options.maxBytes) {
        throw fileTooLarge(fileSize, options.maxBytes);
    }

    let buffer: Buffer;
    try {
        buffer = await fs.readFile(source.filePath);
    } catch (error) {
        throw new ValidationError('Unable to read upload file', {
            filePath: source.filePath,
            reason: error instanceof Error ? error.message : String(error),
        });
    }
    // The file can grow between stat() and readFile(): check what was read.
    if (options.maxBytes !== undefined && buffer.byteLength > options.maxBytes) {
        throw fileTooLarge(buffer.byteLength, options.maxBytes);
    }
    return { buffer, fileName: source.fileName ?? path.basename(source.filePath) };
}

/** Reject an empty upload before making a network request. */
export function validateFileNotEmpty(buffer: Buffer, fileName: string): void {
    if (!Buffer.isBuffer(buffer) || buffer.byteLength === 0) {
        throw new ValidationError('File buffer is empty', { fileName });
    }
}

const ZIP_MAGIC = Buffer.from('504b0304', 'hex');

/**
 * Formats the document and template upload endpoints accept, keyed by file
 * extension. A Map, so an extension such as `constructor` cannot resolve to an
 * `Object.prototype` member.
 */
const UPLOAD_FORMATS = new Map<string, { contentType: string; magic: Buffer }>([
    ['pdf', { contentType: 'application/pdf', magic: Buffer.from('%PDF-') }],
    ['doc', { contentType: 'application/msword', magic: Buffer.from('d0cf11e0a1b11ae1', 'hex') }],
    [
        'docx',
        {
            contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            magic: ZIP_MAGIC,
        },
    ],
    ['odt', { contentType: 'application/vnd.oasis.opendocument.text', magic: ZIP_MAGIC }],
]);

function uploadFormat(fileName: string): { extension: string; contentType: string; magic: Buffer } {
    const extension = path.extname(fileName).slice(1).toLowerCase();
    const format = UPLOAD_FORMATS.get(extension);
    if (!format) {
        throw new ValidationError('Only PDF, DOC, DOCX and ODT files are supported', { fileName });
    }
    return { extension, ...format };
}

/**
 * Validate an upload buffer: non-empty, a `.pdf`, `.doc`, `.docx` or `.odt`
 * name, and content that starts with that format's signature. The 25 MB limit
 * is enforced earlier by {@link loadSource}.
 */
export function validateUpload(buffer: Buffer, fileName: string): void {
    validateFileNotEmpty(buffer, fileName);
    const { extension, magic } = uploadFormat(fileName);
    if (!buffer.subarray(0, magic.length).equals(magic)) {
        throw new ValidationError(`File content is not a valid ${extension.toUpperCase()} file`, { fileName });
    }
}

function fileTooLarge(fileSize: number, maxSize: number): ValidationError {
    return new ValidationError(`File size exceeds maximum allowed (${formatMegabytes(maxSize)})`, {
        fileSize,
        maxSize,
    });
}

function formatMegabytes(bytes: number): string {
    const megabytes = bytes / (1024 * 1024);
    return `${Number.isInteger(megabytes) ? megabytes : megabytes.toFixed(2)}MB`;
}

/** Build a one-part multipart body from exactly the Buffer's visible byte window. */
export function buildFileForm(
    buffer: Buffer,
    fileName: string,
    contentType: string,
): FormData {
    const form = new FormData();
    const view = new Uint8Array(
        buffer.buffer as ArrayBuffer,
        buffer.byteOffset,
        buffer.byteLength,
    );
    form.append('file', new Blob([view], { type: contentType }), fileName);
    return form;
}

/**
 * Give a display name the source file's extension when it lacks it.
 *
 * The template endpoint refuses a `file` part whose filename has no accepted
 * extension (`415 Unsupported file extension`), and both endpoints recognise a
 * DOCX only by a `.docx` suffix, so the real extension is kept rather than
 * `.pdf` being forced onto a Word or OpenDocument file.
 */
function toUploadFileName(name: string, extension: string): string {
    return name.toLowerCase().endsWith(`.${extension}`) ? name : `${name}.${extension}`;
}

/**
 * Build the `multipart/form-data` body shared by document and template uploads:
 * a `file` part and, for documents, an optional `team_id` field.
 *
 * The resource's display `name` is taken from the **filename of the `file`
 * part** — the API derives it from there and ignores any separate `name` field
 * in the body. `options.name` therefore rides on the part's filename, falling
 * back to `fileName` (the source file's own name) when not supplied.
 *
 * API-side naming behavior:
 * - A DOC, DOCX or ODT upload is converted to PDF, and its stored name then
 *   ends in `.pdf` (`'NDA.docx'` becomes `'NDA.pdf'`).
 * - Accents are transliterated: `'Contrato de Serviço.pdf'` is stored as
 *   `'Contrato de Servico.pdf'`.
 */
export function buildUploadForm(
    buffer: Buffer,
    fileName: string,
    options: UploadFormOptions = {},
): FormData {
    assertRecord(options, 'upload form options');
    if (options.name !== undefined && (typeof options.name !== 'string' || !options.name.trim())) {
        throw new ValidationError('Upload name must be a non-empty string');
    }
    if (options.team_id !== undefined) assertNonEmptyString(options.team_id, 'team_id');
    const { extension, contentType } = uploadFormat(fileName);
    const partName = options.name === undefined ? fileName : toUploadFileName(options.name, extension);
    // `buildFileForm` preserves the Buffer's byteOffset/byteLength window so a
    // pooled Buffer cannot expose neighboring bytes in the multipart part.
    const form = buildFileForm(buffer, partName, contentType);
    if (options.team_id !== undefined) form.append('team_id', options.team_id);
    return form;
}

/** Multipart fields beside the file: the display name and, for documents, the team. */
export interface UploadFormOptions {
    name?: string;
    team_id?: string;
}
