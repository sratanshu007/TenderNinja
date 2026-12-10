import { existsSync } from 'node:fs';
import path from 'node:path';

export const READER_DIR = path.resolve(__dirname, '../../../gem_bid_reader');

/**
 * Python used by the tests to make sample PDFs: the bid reader's own venv when it exists
 * (that is where reportlab is installed), else the system Python. On Windows plain `python3` is the
 * Microsoft Store stub, so it is never used there.
 */
export const READER_PYTHON =
  process.env.BID_READER_PYTHON ||
  [path.join(READER_DIR, '.venv', 'bin', 'python'), path.join(READER_DIR, '.venv', 'Scripts', 'python.exe')].find((p) =>
    existsSync(p),
  ) ||
  (process.platform === 'win32' ? 'python' : 'python3');
