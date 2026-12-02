import { BlobSource, Conversion, Input, MP4, QTFF, Mp4OutputFormat, Output, StreamTarget } from 'mediabunny';
import { sha256 } from '@noble/hashes/sha2.js';
import { getDocument, GlobalWorkerOptions, PDFDataRangeTransport } from 'pdfjs-dist';

const limit = 1024 ** 3;

export async function fingerprintSource(file) {
  const hash = sha256.create();
  for await (const bytes of file.stream()) hash.update(bytes);
  return Array.from(hash.digest(), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function checkSource(file, expected) {
  if (!expected) return null;
  const actual = await fingerprintSource(file);
  if (actual !== expected) throw new Error('This file’s bytes differ from the source selected for review.');
  return actual;
}

export async function prepareMovie(file, report) {
  if (!navigator.storage?.getDirectory) throw new Error('This browser cannot prepare QuickTime video.');
  const directory = await navigator.storage.getDirectory();
  const name = 'makeroom-' + crypto.randomUUID() + '.mp4';
  const release = () => directory.removeEntry(name).catch(() => {});
  const input = new Input({ formats: [MP4, QTFF], source: new BlobSource(file) });
  let output;
  try {
    const sourceVideo = await input.getPrimaryVideoTrack();
    const sourceAudio = await input.getPrimaryAudioTrack();
    if (!sourceVideo) throw new Error('No video track was readable in this file.');
    const handle = await directory.getFileHandle(name, { create: true });
    const target = await handle.createWritable();
    output = new Output({
      format: new Mp4OutputFormat({ fastStart: false }),
      target: new StreamTarget(new WritableStream({
        write({ data, position }) {
          if (position + data.length > limit) throw new Error('The prepared video exceeds 1 GiB.');
          return target.write({ type: 'write', position, data });
        },
        close: () => target.close(),
        abort: reason => target.abort(reason),
      })),
    });
    const conversion = await Conversion.init({
      input, output, video: { codec: 'avc' }, audio: { codec: 'aac' }, tags: {},
    });
    if (!conversion.isValid || !conversion.utilizedTracks.includes(sourceVideo)
        || (sourceAudio && !conversion.utilizedTracks.includes(sourceAudio))) {
      await target.abort();
      throw new Error('This browser could not prepare the video with its original audio and timeline.');
    }
    conversion.onProgress = fraction => report('Preparing full video with audio · ' + Math.floor(fraction * 100) + '%');
    await conversion.execute();
    const attachment = await handle.getFile();
    const converted = new Input({ formats: [MP4], source: new BlobSource(attachment) });
    try {
      const [before, after] = await Promise.all([input.computeDuration(), converted.computeDuration()]);
      if (Math.abs(before - after) > 0.3 || (sourceAudio && !await converted.getPrimaryAudioTrack())) {
        throw new Error('The converted video could not be verified against the original timeline and audio.');
      }
    } finally {
      converted.dispose();
    }
    return { attachment, release };
  } catch (error) {
    await output?.cancel().catch(() => {});
    await release();
    throw error;
  } finally {
    input.dispose();
  }
}

export async function firstPdfPage(file) {
  GlobalWorkerOptions.workerSrc = '/storage-workspace/assets/pdf-worker.js';
  let task;
  const chunkSize = 1024 ** 2;
  const maxBuffered = 576 * chunkSize;
  const options = { isEvalSupported: false, useWasm: false, useSystemFonts: true };
  class FileRanges extends PDFDataRangeTransport {
    requestDataRange(begin, end) {
      file.slice(begin, end).arrayBuffer().then(data => {
        if (!task?.destroyed) this.onDataRange(begin, new Uint8Array(data));
      }).catch(() => task?.destroy());
    }
  }
  if (file.size <= maxBuffered) {
    task = getDocument({ ...options, data: new Uint8Array(await file.arrayBuffer()) });
  } else {
    const range = new FileRanges(file.size, new Uint8Array(await file.slice(0, chunkSize).arrayBuffer()), true);
    task = getDocument({ ...options, range, rangeChunkSize: chunkSize, disableStream: true, disableAutoFetch: true });
  }
  let timer;
  try {
    const pdf = await Promise.race([task.promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('The first PDF page could not be loaded in time.')), 30_000);
    })]);
    const page = await pdf.getPage(1);
    const original = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2.5, 1600 / Math.max(original.width, original.height)) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
    const image = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .86));
    if (!image || image.size > 2 * 1024 ** 2) throw new Error('The browser could not prepare a readable first page.');
    return image;
  } finally {
    clearTimeout(timer);
    void task.destroy().catch(() => {});
  }
}
