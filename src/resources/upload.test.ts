import { describe, test, expect, spyOn } from 'bun:test';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildUploadForm, validateUpload, loadSource, MAX_UPLOAD_BYTES } from './upload';
import { ValidationError } from '../errors';

async function filePart(form: FormData): Promise<{ file: File; bytes: Buffer }> {
    const file = form.get('file') as File;
    return { file, bytes: Buffer.from(await file.arrayBuffer()) };
}

describe('buildUploadForm', () => {
    test('rejects malformed options with ValidationError', () => {
        expect(() => buildUploadForm(Buffer.from('%PDF'), 'a.pdf', null as never)).toThrow(
            ValidationError,
        );
        expect(() => buildUploadForm(Buffer.from('%PDF'), 'a.pdf', { name: '' })).toThrow(
            ValidationError,
        );
    });

    test('sends exactly the Buffer’s own bytes when it has a non-zero byteOffset', async () => {
        // Node pools small Buffers, so a Buffer's view often starts partway into
        // a larger ArrayBuffer. Ignoring byteOffset/byteLength would upload a
        // neighbouring allocation's bytes instead of the file.
        const pdf = Buffer.from('%PDF-1.4 real content');
        const backing = Buffer.alloc(pdf.byteLength + 512, 0xab);
        pdf.copy(backing, 512);
        const offsetBuf = backing.subarray(512);
        expect(offsetBuf.byteOffset).toBe(512);

        const form = buildUploadForm(offsetBuf, 'doc.pdf');
        const { bytes } = await filePart(form);
        expect(bytes.byteLength).toBe(pdf.byteLength);
        expect(Buffer.compare(bytes, pdf)).toBe(0);
        // Would be 0xab padding if the offset were dropped.
        expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    });

    test('preserves the exact visible Buffer bytes in the multipart file', async () => {
        const pdf = Buffer.from('%PDF-1.4 exact bytes');
        const form = buildUploadForm(pdf, 'doc.pdf');
        const { bytes } = await filePart(form);
        expect(Buffer.compare(bytes, pdf)).toBe(0);
    });

    test('carries the display name as the file part filename, not a name field', async () => {
        const form = buildUploadForm(Buffer.from('%PDF-1.4'), 'src.pdf', { name: 'Display' });
        const { file } = await filePart(form);
        expect(file.name).toBe('Display.pdf');
        expect(form.get('name')).toBeNull();
    });

    test('falls back to the source file name when no display name is given', async () => {
        const form = buildUploadForm(Buffer.from('%PDF-1.4'), 'src.pdf');
        const { file } = await filePart(form);
        expect(file.name).toBe('src.pdf');
    });

    test('sends only the file part', () => {
        const form = buildUploadForm(Buffer.from('%PDF'), 'a.pdf', { name: 'Display' });
        expect([...form.keys()]).toEqual(['file']);
    });

    test('marks the file part with the content type of its format', async () => {
        for (const [fileName, type] of FORMATS) {
            const { file } = await filePart(buildUploadForm(Buffer.from('x'), fileName));
            expect([file.name, file.type]).toEqual([fileName, type]);
        }
    });

    test('appends the source file’s own extension to a display name, never .pdf onto another format', async () => {
        const cases: Array<[string, string, string]> = [
            ['proposal.docx', 'Proposal', 'Proposal.docx'],
            ['proposal.docx', 'Proposal.DOCX', 'Proposal.DOCX'],
            ['notes.odt', 'Notes', 'Notes.odt'],
            ['legacy.doc', 'Legacy', 'Legacy.doc'],
            ['contract.pdf', 'Contract', 'Contract.pdf'],
        ];
        for (const [fileName, name, expected] of cases) {
            const { file } = await filePart(buildUploadForm(Buffer.from('x'), fileName, { name }));
            expect(file.name).toBe(expected);
        }
    });
});

describe('validateUpload', () => {
    test('rejects an empty buffer', () => {
        expect(() => validateUpload(Buffer.alloc(0), 'a.pdf')).toThrow(ValidationError);
    });

    test('accepts PDF, DOC, DOCX and ODT whose content starts with the format signature', () => {
        for (const [fileName, bytes] of [
            ['a.PDF', PDF],
            ['a.doc', DOC],
            ['a.docx', ZIP],
            ['a.ODT', ZIP],
        ] as const) {
            expect(() => validateUpload(bytes, fileName)).not.toThrow();
        }
    });

    test('rejects an unsupported extension or content that does not match the extension', () => {
        const cases: Array<[string, Buffer]> = [
            ['a.txt', PDF],
            ['a', PDF],
            ['a.constructor', PDF],
            ['a.docx', PDF],
            ['a.pdf', ZIP],
            ['a.doc', ZIP],
            ['a.odt', DOC],
            ['a.pdf', Buffer.from('%PD')],
            ['a.pdf', Buffer.from('not-a-pdf')],
        ];
        for (const [fileName, bytes] of cases) {
            expect(() => validateUpload(bytes, fileName)).toThrow(ValidationError);
        }
    });
});

describe('loadSource', () => {
    test('rejects missing sources and non-Buffer buffer values', async () => {
        await expect(loadSource(null as never)).rejects.toThrow('Upload source is required');
        await expect(
            loadSource({ buffer: 'not-bytes', fileName: 'contract.pdf' } as never),
        ).rejects.toThrow('buffer must be a Node Buffer');
    });

    test('rejects malformed options with ValidationError', async () => {
        await expect(
            loadSource({ buffer: Buffer.from('x'), fileName: 'a.pdf' }, null as never),
        ).rejects.toThrow(ValidationError);
    });

    test('requires fileName when given a Buffer', async () => {
        // @ts-expect-error — exercising the runtime guard for JS consumers
        await expect(loadSource({ buffer: Buffer.from('x') })).rejects.toThrow(ValidationError);
    });

    test('requires a non-empty filePath', async () => {
        await expect(loadSource({ filePath: '' })).rejects.toThrow(ValidationError);
        await expect(
            loadSource({ filePath: '/not-read.pdf', fileName: '' }),
        ).rejects.toThrow('fileName cannot be empty');
    });

    test('reads a disk upload and uses the basename or explicit file name', async () => {
        const directory = await fs.mkdtemp(path.join(tmpdir(), 'assinafy-upload-file-'));
        const filePath = path.join(directory, 'contract.pdf');
        const bytes = Buffer.from('%PDF-1.7 disk fixture');
        try {
            await fs.writeFile(filePath, bytes);
            await expect(loadSource({ filePath })).resolves.toEqual({
                buffer: bytes,
                fileName: 'contract.pdf',
            });
            await expect(loadSource({ filePath, fileName: 'renamed.pdf' })).resolves.toEqual({
                buffer: bytes,
                fileName: 'renamed.pdf',
            });
        } finally {
            await fs.rm(directory, { recursive: true, force: true });
        }
    });

    test('normalizes inaccessible and non-file paths into ValidationError', async () => {
        await expect(loadSource({ filePath: '/definitely/missing/assinafy.pdf' })).rejects.toThrow(
            'Unable to access upload file',
        );

        const directory = await fs.mkdtemp(path.join(tmpdir(), 'assinafy-upload-dir-'));
        try {
            await expect(loadSource({ filePath: directory })).rejects.toThrow(
                'Upload path must reference a regular file',
            );
        } finally {
            await fs.rm(directory, { recursive: true, force: true });
        }
    });

    test('normalizes a read failure after a successful stat', async () => {
        const directory = await fs.mkdtemp(path.join(tmpdir(), 'assinafy-upload-read-'));
        const filePath = path.join(directory, 'contract.pdf');
        await fs.writeFile(filePath, '%PDF-1.7');
        const readFile = spyOn(fs, 'readFile').mockRejectedValueOnce(new Error('read denied'));

        try {
            await expect(loadSource({ filePath })).rejects.toThrow('Unable to read upload file');
        } finally {
            readFile.mockRestore();
            await fs.rm(directory, { recursive: true, force: true });
        }
    });

    test('rechecks the size of what was read when the file grew after stat', async () => {
        const directory = await fs.mkdtemp(path.join(tmpdir(), 'assinafy-upload-grow-'));
        const filePath = path.join(directory, 'contract.pdf');
        await fs.writeFile(filePath, '%PDF-1.7');
        const readFile = spyOn(fs, 'readFile').mockResolvedValueOnce(Buffer.alloc(32) as never);
        try {
            await expect(loadSource({ filePath }, { maxBytes: 16 })).rejects.toBeInstanceOf(ValidationError);
        } finally {
            readFile.mockRestore();
            await fs.rm(directory, { recursive: true, force: true });
        }
    });

    test('rejects an oversized disk file from stat before attempting to read it', async () => {
        const directory = await fs.mkdtemp(path.join(tmpdir(), 'assinafy-upload-size-'));
        const filePath = path.join(directory, 'large.pdf');
        try {
            await fs.writeFile(filePath, '%PDF-1.7');
            await fs.truncate(filePath, MAX_UPLOAD_BYTES + 1);
            await expect(loadSource({ filePath }, { maxBytes: MAX_UPLOAD_BYTES })).rejects.toThrow(
                'File size exceeds maximum allowed (25MB)',
            );
        } finally {
            await fs.rm(directory, { recursive: true, force: true });
        }
    });

    test('rejects a buffer over the API’s 25 MB hard limit but accepts one exactly at it', async () => {
        expect(MAX_UPLOAD_BYTES).toBe(25 * 1024 * 1024);
        const options = { maxBytes: MAX_UPLOAD_BYTES };
        await expect(
            loadSource({ buffer: Buffer.alloc(MAX_UPLOAD_BYTES + 1), fileName: 'a.pdf' }, options),
        ).rejects.toThrow('File size exceeds maximum allowed (25MB)');
        const exact = { buffer: Buffer.alloc(MAX_UPLOAD_BYTES), fileName: 'a.pdf' };
        await expect(loadSource(exact, options)).resolves.toEqual(exact);
    });

    test('applies a size limit only when the caller supplies one', async () => {
        const source = { buffer: Buffer.from('ab'), fileName: 'logo.png' };
        await expect(loadSource(source)).resolves.toEqual(source);
        await expect(loadSource(source, { maxBytes: 1 })).rejects.toThrow(
            'File size exceeds maximum allowed',
        );
    });
});

const PDF = Buffer.from('%PDF-1.7');
const DOC = Buffer.from('d0cf11e0a1b11ae100', 'hex');
const ZIP = Buffer.from('504b030414000600', 'hex');
const FORMATS = [
    ['a.pdf', 'application/pdf'],
    ['a.doc', 'application/msword'],
    ['a.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['a.odt', 'application/vnd.oasis.opendocument.text'],
] as const;
