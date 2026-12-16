import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const createDocuments = [
  'import docx, openpyxl, pptx, xlsxwriter',
  'doc=docx.Document(); doc.add_paragraph("CodeBuddy Office test"); doc.save("test.docx")',
  'book=xlsxwriter.Workbook("test.xlsx", {"default_format_properties":{"font_name":"Arial"}}); sheet=book.add_worksheet(); sheet.write_column("A1",[7,9]); sheet.write_formula("A3","=SUM(A1:A2)"); book.close()',
  'deck=pptx.Presentation(); deck.slides.add_slide(deck.slide_layouts[0]).shapes.title.text="CodeBuddy Office test"; deck.save("test.pptx")',
].join('\n');

// Use a private fixture outside the user's project and the signed application.
export async function checkOffice(python = fileURLToPath(new URL(process.platform === 'win32'
  ? './py/dependencies/python/python.exe' : './py/dependencies/python/bin/python3', import.meta.url))) {
  const dir = await mkdtemp(path.join(tmpdir(), 'codebuddy-office-check-'));
  const file = name => path.join(dir, name);
  const execute = script => run(python, ['-I', '-B', '-c', script], { cwd: dir, timeout: 45000, windowsHide: true });
  try {
    await execute(createDocuments);
    const { createConverter } = await import('./harness/node_modules/@deepseek-ai/libreoffice-kit/lib/index.js');
    const converter = await createConverter({ timeoutMs: 60000 });
    try {
      await converter.recalculate({ inputPath: file('test.xlsx'), outputPath: file('result.xlsx') });
      await execute('import openpyxl\nif openpyxl.load_workbook("test.xlsx").active["A1"].font.name != "Arial": raise ValueError("Unexpected worksheet font")\nif openpyxl.load_workbook("result.xlsx", data_only=True).active["A3"].value != 16: raise ValueError("Missing formula cache")');
      for (const ext of ['docx', 'pptx']) {
        const outputPath = file(ext + '.pdf');
        await converter.render({ inputPath: file('test.' + ext), outputPath });
        const bytes = await readFile(outputPath);
        if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-')) || !bytes.subarray(-512).includes('%%EOF'))
          throw Error('Invalid PDF export: ' + ext);
      }
    } finally { await converter.dispose(); }
  } finally { await rm(dir, { recursive: true, force: true }); }
}
