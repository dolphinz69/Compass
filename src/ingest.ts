import { limits } from '../shared/contracts';

export async function readMaterial(file: File): Promise<string> {
  if (!file.size) throw new Error('This file is empty. Choose another file or paste an excerpt.');
  if (file.size > limits.file) throw new Error('This file exceeds 10 MiB. Try a shorter document.');
  let text: string;
  if (/\.txt$/i.test(file.name)) {
    text = await file.text();
    if (text.includes('\0')) throw new Error('Choose a UTF-8 plain-text file or paste your excerpt.');
  } else if (/\.pdf$/i.test(file.name)) {
    const [pdf, worker] = await Promise.all([
      import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdf.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    try {
      const document = await task.promise;
      if (document.numPages > limits.pages) throw new Error('This PDF exceeds 40 pages. Export a shorter excerpt.');
      const pages = [];
      for (let i = 1; i <= document.numPages; i++) {
        const page = await document.getPage(i);
        const content = await page.getTextContent();
        const lines = content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim();
        if (lines) pages.push('[Page ' + i + ']\n' + lines);
        page.cleanup();
      }
      text = pages.join('\n\n');
    } catch (error) {
      if ((error as Error).message.includes('40 pages')) throw error;
      throw new Error('This PDF could not be read. Try an unlocked text PDF or paste an excerpt.');
    } finally {
      await task.destroy();
    }
  } else {
    throw new Error('Choose a PDF or TXT file, or paste your material.');
  }
  if (!text.trim()) throw new Error('No extractable text was found. Paste an excerpt from the document.');
  return text.trim();
}


