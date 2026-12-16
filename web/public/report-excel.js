// 화면에서만 보이는 엑셀 실패를 기록합니다. 파일을 만드는 중 실패한 경우는 서버가 이미 남깁니다.
export function reportExcelFailure(entry) {
  fetch('/api/excel-logs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry)
  }).catch(() => {});
}
