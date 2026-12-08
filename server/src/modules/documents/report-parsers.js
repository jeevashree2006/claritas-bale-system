import fs from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { ApiError } from '../../utils/http.js';

/**
 * File parsers, keyed by extension. Each returns { headers: string[], rows: object[] }
 * with headers normalised to snake_case. To support Excel later, add an `.xlsx` parser here –
 * validation and import do not need to change.
 */
const normaliseHeader = (h) => String(h).trim().toLowerCase().replace(/[\s.\-/]+/g, '_').replace(/[^a-z0-9_]/g, '');

const PARSERS = {
  '.csv': async (filePath) => {
    const text = await fs.readFile(filePath, 'utf8');
    let records;
    try {
      records = parse(text, { bom: true, skip_empty_lines: true, trim: true, relax_column_count: true });
    } catch (err) {
      throw new ApiError(400, `The CSV file could not be read: ${err.message}`);
    }
    if (!records.length) return { headers: [], rows: [] };
    const headers = records[0].map(normaliseHeader);
    const rows = records.slice(1)
      .filter((cells) => cells.some((c) => String(c).trim() !== ''))
      .map((cells) => Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ''])));
    return { headers, rows };
  },
};

export const SUPPORTED_EXTENSIONS = Object.keys(PARSERS);

export async function parseReportFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const parser = PARSERS[ext];
  if (!parser) throw new ApiError(400, `Unsupported file type ${ext}. Supported: ${SUPPORTED_EXTENSIONS.join(', ')}`);
  return parser(filePath);
}
