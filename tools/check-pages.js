/* 페이지 로딩·계산 동작 검사 (jsdom)
 * 실행: NODE_PATH=/workspace/.tools/jsdomtest/node_modules node tools/check-pages.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = path.join(__dirname, '..');

function load(rel) {
  const file = path.join(root, rel);
  let html = fs.readFileSync(file, 'utf8');
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(String((e && e.message) || e)));
  vc.on('error', (m) => errors.push(String(m)));

  // 외부 스크립트(jsdom이 불러오지 못하는 /assets/*)를 파일 내용으로 바꿔 넣는다.
  // 그래야 페이지 안의 인라인 스크립트가 실행될 때 UI·LifeCalc가 이미 준비돼 있다.
  ['calc-core.js', 'ui.js'].forEach(function (name) {
    const code = fs.readFileSync(path.join(root, 'assets', name), 'utf8');
    const tag = '<script src="/assets/' + name + '"></script>';
    html = html.split(tag).join('<script>' + code + '</script>');
  });

  const dom = new JSDOM(html, {
    url: 'https://jyp1108.github.io/' + rel.replace(/index\.html$/, ''),
    runScripts: 'dangerously',
    virtualConsole: vc,
    pretendToBeVisual: true
  });
  return { dom, errors };
}

// 외부 스크립트를 주입했으므로 추가 작업은 필요 없다. 남겨 둔 함수는 호출하지 않는다.
function inject() {}

const pages = [
  'index.html',
  'calc/car-tax/index.html',
  'calc/tax-refund/index.html',
  'calc/unemployment/index.html',
  'calc/weekly-holiday/index.html',
  'calc/loan/index.html',
  'guides/index.html',
  'guides/year-end-tax-refund.html',
  'guides/net-pay-2026.html',
  'guides/unemployment-benefit.html',
  'guides/weekly-holiday-pay.html',
  'guides/loan-repayment.html',
  'about.html',
  'privacy.html',
  'contact.html',
  '404.html'
];

let fail = 0;
pages.forEach(function (rel) {
  const { dom, errors } = load(rel);
  inject(dom);
  const w = dom.window;
  const d = w.document;
  const h1 = d.querySelector('h1');
  const big = d.getElementById('secondBig') || d.getElementById('refundBig') || d.getElementById('benefitBig') || d.getElementById('payBig');
  console.log('• ' + rel + ' | h1=' + (h1 ? h1.textContent.trim().slice(0, 24) : 'NONE') +
    (big ? ' | result=' + big.textContent.trim() : ''));
  if (!h1) { console.log('   ✗ h1 없음'); fail++; }
  errors.forEach(function (e) { console.log('   ✗ script error: ' + e); fail++; });
  dom.window.close();
});

// 자동차세 페이지 상세 검사
(function () {
  const { dom, errors } = load('calc/car-tax/index.html');
  inject(dom);
  const w = dom.window;
  const d = w.document;
  const txt = (id) => (d.getElementById(id) || {}).textContent || '';

  function check(name, cond, extra) {
    if (cond) { console.log('  ✓ ' + name); }
    else { console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); fail++; }
  }

  console.log('\n자동차세 페이지');
  check('기본값 1,998cc·2022년 3월 → 2기분 220,770원', txt('secondBig').replace(/[^0-9]/g, '') === '220770', txt('secondBig'));
  check('연간 합계 441,540원', txt('oAnnualTotal').replace(/[^0-9]/g, '') === '441540', txt('oAnnualTotal'));
  check('차령 5년 / 5년', txt('oAge').indexOf('5년 / 5년') >= 0, txt('oAge'));
  check('경감 15% / 15%', txt('oDiscount').indexOf('15%') >= 0, txt('oDiscount'));
  check('근거 표 행 12개 이상', d.querySelectorAll('#breakdown tr').length >= 12, String(d.querySelectorAll('#breakdown tr').length));

  // 전기차
  d.querySelector('input[name="fuel"][value="electric"]').checked = true;
  d.getElementById('form').dispatchEvent(new w.Event('change', { bubbles: true }));
  check('전기차 → 2기분 65,000원', txt('secondBig').replace(/[^0-9]/g, '') === '65000', txt('secondBig'));
  check('전기차 → 연간 130,000원', txt('oAnnualTotal').replace(/[^0-9]/g, '') === '130000', txt('oAnnualTotal'));
  check('전기차 → 배기량 칸 숨김', d.getElementById('ccField').hidden === true);
  check('전기차 → 10만원 이하 안내 표시', d.getElementById('lumpNote').hidden === false);

  // 승합
  d.querySelector('input[name="kind"][value="van"]').checked = true;
  d.getElementById('form').dispatchEvent(new w.Event('change', { bubbles: true }));
  check('승합 → 2기분 32,500원', txt('secondBig').replace(/[^0-9]/g, '') === '32500', txt('secondBig'));
  check('승합 → 승용 조건 숨김', d.getElementById('groupPassenger').hidden === true);
  check('승합 → 지방교육세 없음', txt('oAnnualEdu') === '없음', txt('oAnnualEdu'));

  // 화물
  d.querySelector('input[name="kind"][value="truck"]').checked = true;
  d.getElementById('payload').value = '1500';
  d.getElementById('form').dispatchEvent(new w.Event('input', { bubbles: true }));
  check('화물 1,500kg → 2기분 17,250원', txt('secondBig').replace(/[^0-9]/g, '') === '17250', txt('secondBig'));

  // 하반기 등록 차이
  d.querySelector('input[name="kind"][value="passenger"]').checked = true;
  d.querySelector('input[name="fuel"][value="gasoline"]').checked = true;
  d.getElementById('cc').value = '1598';
  d.getElementById('regYear').value = '2024';
  d.getElementById('regMonth').value = '10';
  d.getElementById('form').dispatchEvent(new w.Event('input', { bubbles: true }));
  check('1,598cc 2024-10 → 2기분 138,130원', txt('secondBig').replace(/[^0-9]/g, '') === '138130', txt('secondBig'));
  check('차령 2년 / 3년 표시', txt('oAge').indexOf('2년 / 3년') >= 0, txt('oAge'));
  check('세율표 마지막 구간은 1,600cc 초과', d.body.textContent.indexOf('1,600cc 초과') >= 0, '1,600cc 초과 없음');
  check('세율표에 1,601cc 초과 표기는 없다', d.body.textContent.indexOf('1,601cc 초과') < 0, '1,601cc 초과 남음');
  check('2024년 등록 차 일할계산 안내', txt('prorateNote').indexOf('1월 1일부터 12월 31일까지 보유한 차 기준') >= 0, txt('prorateNote'));

  // 올해(2026년) 신규등록 차 → 일할계산 문구가 등록 월을 짚어 준다
  d.getElementById('regYear').value = '2026';
  d.getElementById('regMonth').value = '11';
  d.getElementById('form').dispatchEvent(new w.Event('input', { bubbles: true }));
  check('2026년 11월 등록 차 일할계산 안내', txt('prorateNote').indexOf('2026년 11월에 신규등록') >= 0, txt('prorateNote'));

  errors.forEach(function (e) { console.log('  ✗ script error: ' + e); fail++; });
  dom.window.close();
})();

// 연말정산 페이지 상세 검사 (국민연금 소득공제 구간)
(function () {
  const { dom, errors } = load('calc/tax-refund/index.html');
  const w = dom.window;
  const d = w.document;
  const txt = (id) => (d.getElementById(id) || {}).textContent || '';

  function check(name, cond, extra) {
    if (cond) { console.log('  ✓ ' + name); }
    else { console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); fail++; }
  }

  console.log('\n연말정산 페이지');
  d.getElementById('gross').value = '100000000';
  d.getElementById('form').dispatchEvent(new w.Event('input', { bubbles: true }));
  const np = txt('nationalPensionDetail');
  check('연봉 1억 국민연금 공제 3,693,600원', np.replace(/[^0-9]/g, '').indexOf('3693600') >= 0, np);
  check('1~6월 상한 6,370,000원 표시', np.indexOf('6,370,000') >= 0, np);
  check('7~12월 상한 6,590,000원 표시', np.indexOf('6,590,000') >= 0, np);
  check('상반기 금액 1,815,450원', np.indexOf('1,815,450') >= 0, np);
  check('하반기 금액 1,878,150원', np.indexOf('1,878,150') >= 0, np);
  check('구 값 3,756,300원은 사라졌다', np.indexOf('3,756,300') < 0, np);
  errors.forEach(function (e) { console.log('  ✗ script error: ' + e); fail++; });
  dom.window.close();
})();

console.log('\n결과: ' + (fail === 0 ? '전체 통과' : fail + '건 실패'));
process.exit(fail ? 1 : 0);
