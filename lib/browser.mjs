// PNG 캡처용 브라우저. 받아 둔 Chrome이 없으면 설치된 Chrome·Edge를 씁니다.
import fs from 'node:fs';

const CANDIDATES = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser'
].filter(Boolean);

export function findBrowser() {
  return CANDIDATES.find(file => {
    try { return fs.existsSync(file); }
    catch { return false; }
  }) || null;
}

export async function launchBrowser() {
  let puppeteer;
  try { puppeteer = (await import('puppeteer')).default; }
  catch {
    throw Object.assign(new Error('PNG 저장을 쓰려면 프로젝트 폴더에서 npm install을 먼저 실행해 주세요.'), { status: 503 });
  }
  const executablePath = findBrowser();
  try {
    return await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
      ...(executablePath ? { executablePath } : {})
    });
  } catch (error) {
    throw Object.assign(
      new Error('PNG용 브라우저를 열지 못했습니다. Chrome 또는 Edge가 설치돼 있는지 확인해 주세요.'),
      { status: 503, cause: error }
    );
  }
}
