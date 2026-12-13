// 일괄 업로드: 상품코드와 페이지 주소 두 칸짜리 양식을 만들고, 올린 파일이나 붙여 넣은 글에서 행을 읽습니다.
export const BULK_MAX_ROWS = 100;
export const BULK_MAX_BYTES = 2 * 1024 * 1024;

const CODE_MAX = 40;
const URL_MAX = 2000;
const HEAD_CODE = /^(상품\s*)?코드$|^(product\s*)?code$/i;
const HEAD_URL = /^(상품\s*)?(페이지\s*)?(주소|링크)$|^(page\s*)?(url|link)$/i;
const PASTE_INSTEAD = '엑셀에서 상품코드와 페이지 주소 두 칸을 복사해 붙여 넣기 칸에 넣어 주세요.';

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function isPageUrl(text) {
  if (!/^https?:\/\//i.test(text) || text.length > URL_MAX) return false;
  try {
    return Boolean(new URL(text).hostname);
  } catch {
    return false;
  }
}

// 엑셀 칸의 값(글, 숫자, 서식 있는 글, 수식, 링크)을 글로 바꿉니다.
function plain(value) {
  if (value == null || value instanceof Date) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value !== 'object') return '';
  if (Array.isArray(value.richText)) return value.richText.map(part => part?.text || '').join('');
  if ('result' in value) return plain(value.result);
  if ('text' in value) return plain(value.text);
  return '';
}

function clean(text) {
  return String(text || '').replace(/[\u200b\ufeff]/g, '').trim();
}

async function sheetLines(buffer) {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(buffer);
  } catch {
    fail(`엑셀 파일을 읽지 못했습니다. 양식을 다시 받아 적어 올리거나, ${PASTE_INSTEAD}`);
  }
  const sheet = book.worksheets[0];
  if (!sheet) fail('엑셀 파일에 시트가 없습니다.');
  const lines = [];
  sheet.eachRow({ includeEmpty: false }, (row, number) => {
    const code = clean(plain(row.getCell(1).value));
    const cell = row.getCell(2).value;
    let url = clean(plain(cell));
    // 주소 칸에 다른 글이 보이고 링크만 걸려 있으면 링크 주소를 씁니다.
    if (!isPageUrl(url) && typeof cell?.hyperlink === 'string' && isPageUrl(cell.hyperlink.trim())) url = cell.hyperlink.trim();
    lines.push({ line: number, code, url });
  });
  return lines;
}

// 쉼표나 탭으로 나뉜 글을 칸으로 나눕니다. 따옴표로 감싼 칸 안의 쉼표와 줄바꿈은 그대로 둡니다.
function splitCells(text, delimiter) {
  const records = [];
  let record = [];
  let cell = '';
  let quoted = false;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === delimiter) {
      record.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[at + 1] === '\n') at += 1;
      record.push(cell);
      records.push(record);
      record = [];
      cell = '';
    } else cell += char;
  }
  if (cell || record.length) {
    record.push(cell);
    records.push(record);
  }
  return records;
}

function textLines(text) {
  const body = String(text || '').replace(/^\ufeff/, '');
  const delimiter = body.includes('\t') ? '\t' : ',';
  return splitCells(body, delimiter).map((cells, index) => {
    let code = clean(cells[0]);
    let url = clean(cells[1]);
    // 칸을 나누는 표시 없이 "코드 주소"로 띄어 쓴 줄도 받습니다.
    const spaced = cells.length === 1 ? /^(\S+)\s+(https?:\/\/\S+)$/i.exec(code) : null;
    if (spaced) [, code, url] = spaced;
    return { line: index + 1, code, url };
  });
}

function decodeText(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder('utf-16le').decode(buffer);
  if (buffer.subarray(0, 4096).includes(0)) {
    fail(`읽을 수 없는 파일입니다. .xlsx나 .csv 파일을 올려 주세요. 회사 문서보안으로 잠긴 파일이면 ${PASTE_INSTEAD}`);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    // 한글 엑셀이 기본으로 저장하는 CSV는 UTF-8이 아닙니다.
    return new TextDecoder('euc-kr').decode(buffer);
  }
}

function checkRows(lines) {
  const filled = lines.filter(row => row.code || row.url);
  const first = filled[0];
  // 첫 줄이 양식의 제목 줄이면 뺍니다. 제목과 꼭 같은 글일 때만 빼서, 주소가 빠진 상품 줄을 제목으로 잘못 보지 않게 합니다.
  if (first && (HEAD_CODE.test(first.code) || HEAD_URL.test(first.url))) filled.shift();
  if (!filled.length) fail('상품코드와 페이지 주소가 적힌 행이 없습니다. 첫째 칸에 상품코드, 둘째 칸에 페이지 주소를 적어 주세요.');
  if (filled.length > BULK_MAX_ROWS) {
    fail(`한 번에 ${BULK_MAX_ROWS}행까지만 올릴 수 있습니다. 지금은 ${filled.length}행입니다. ${BULK_MAX_ROWS}행 이하로 나누어 올려 주세요.`);
  }
  const seen = new Map();
  return filled.map(({ line, code, url }) => {
    let error = '';
    if (!code) error = '상품코드가 없습니다.';
    else if (code.length > CODE_MAX) error = `상품코드가 ${CODE_MAX}자를 넘습니다.`;
    else if (!url) error = '페이지 주소가 없습니다.';
    else if (!isPageUrl(url)) error = '페이지 주소가 http:// 또는 https://로 시작하는 주소가 아닙니다.';
    else {
      const key = `${code}\n${url}`;
      if (seen.has(key)) error = `${seen.get(key)}행과 같은 코드와 주소라 한 번만 가져옵니다.`;
      else seen.set(key, line);
    }
    return { line, code, url, error };
  });
}

// 붙여 넣은 글에서 행을 읽습니다.
export function readBulkText(text) {
  if (!clean(text)) fail('붙여 넣은 내용이 없습니다.');
  return checkRows(textLines(text));
}

// 올린 파일(.xlsx, .csv)에서 행을 읽습니다.
export async function readBulkFile(buffer) {
  if (!buffer?.length) fail('빈 파일입니다.');
  if (buffer.subarray(0, 64).includes('DRMONE')) {
    fail(`회사 문서보안(DRM)으로 잠긴 파일이라 읽지 못했습니다. ${PASTE_INSTEAD}`);
  }
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) return checkRows(await sheetLines(buffer));
  if (buffer.length >= 4 && buffer.readUInt32BE(0) === 0xd0cf11e0) {
    fail('예전 엑셀 형식(.xls)이나 암호가 걸린 엑셀 파일은 읽지 못합니다. .xlsx나 .csv로 저장해 올려 주세요.');
  }
  return checkRows(textLines(decodeText(buffer)));
}

// 받아서 그대로 적어 올리는 양식입니다. 코드 앞자리 0이 사라지지 않도록 두 칸 모두 글 서식으로 둡니다.
export async function bulkTemplate() {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('일괄 업로드', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [
    { header: '상품코드', key: 'code', width: 20, style: { numFmt: '@' } },
    { header: '페이지 주소', key: 'url', width: 80, style: { numFmt: '@' } }
  ];
  sheet.getRow(1).font = { bold: true };
  return Buffer.from(await book.xlsx.writeBuffer());
}
