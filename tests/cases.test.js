/*!
 * 생활 계산소 - 사례 표·내부 링크 검증 (Node 전용, 의존성 없음)
 * 실행: node tests/cases.test.js
 *
 * ① 사례 비교표 검증
 *   페이지에 적어 둔 사례 표의 금액이 계산 엔진(assets/calc-core.js) 결과와 같은지 확인한다.
 *   표의 각 행은 data-case='{...}' 로 입력값을, 각 칸은 data-out="키" 로 출력 키를 표시한다(calc/car-tax, calc/tax-refund, guides/car-tax-2026).
 *   일할계산 행은 계산기가 다루지 않는 영역이라 지방세법 시행령 제126조의 식(연세액 × 사용일수 ÷ 365, 10원 미만 버림)으로 따로 확인한다.
 * ② 내부 링크 검증
 *   모든 HTML의 href·src 가 실제 파일을 가리키는지, #앵커가 그 문서 안에 있는지 확인한다.
 *   다른 저장소에 있는 경로(/salary-calc/)는 이 저장소에 파일이 없으므로 존재 확인에서 제외한다.
 * ③ 상호 연결 검증
 *   계산기 6종과 가이드 6편이 서로 오갈 수 있도록 모든 페이지에 전체 목록이 들어 있는지 확인한다.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const LifeCalc = require(path.join(__dirname, '..', 'assets', 'calc-core.js'));

const ROOT = path.join(__dirname, '..');

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    failed++;
    failures.push({ name, message: err.message });
    console.log('  ✗ ' + name + ' — ' + err.message);
  }
}

function group(title) {
  console.log('\n' + title);
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function won(n) {
  return Math.round(n).toLocaleString('ko-KR') + '원';
}

function pct(rate) {
  return (Math.round(rate * 1000) / 10) + '%';
}

function floor10(value) {
  return Math.floor(value / 10 + 1e-7) * 10;
}

/* ------------------------------------------------------------------ *
 * ① 사례 표 검증
 * ------------------------------------------------------------------ */

// data-cases="이름" 인 표를 찾아 그 안의 행(tr)을 돌려준다.
function caseRows(html, name) {
  const tableRe = new RegExp('<table[^>]*data-cases="' + name + '"[^>]*>([\\s\\S]*?)</table>', 'g');
  const rows = [];
  let table;
  while ((table = tableRe.exec(html)) !== null) {
    const rowRe = /<tr data-case='([^']+)'>([\s\S]*?)<\/tr>/g;
    let row;
    while ((row = rowRe.exec(table[1])) !== null) {
      rows.push({ input: JSON.parse(row[1]), body: row[2] });
    }
  }
  return rows;
}

function outputs(body) {
  const out = {};
  const re = /data-out="([^"]+)"[^>]*>([^<]*)</g;
  let m;
  while ((m = re.exec(body)) !== null) out[m[1]] = m[2].trim();
  return out;
}

function checkCarTax(rel) {
  const html = read(rel);
  const rows = caseRows(html, 'car-tax');
  assert.ok(rows.length >= 4, rel + '의 자동차세 사례가 4개 미만입니다');
  rows.forEach(function (row, i) {
    const r = LifeCalc.carTax(Object.assign({ kind: 'passenger', fuel: 'gasoline' }, row.input));
    const out = outputs(row.body);
    const expected = {
      agePair: r.first.age + '년 / ' + r.second.age + '년',
      discountPair: pct(r.first.discountRate) + ' / ' + pct(r.second.discountRate),
      secondTotal: won(r.second.total),
      annualTotal: won(r.annualTotal)
    };
    Object.keys(expected).forEach(function (key) {
      assert.strictEqual(out[key], expected[key], rel + ' ' + (i + 1) + '행 ' + key + ': 표=' + out[key] + ' 계산=' + expected[key]);
    });
  });
}

function checkProrate(rel) {
  const html = read(rel);
  const tableRe = /<table[^>]*data-cases="car-tax-prorate"[^>]*>([\s\S]*?)<\/table>/g;
  const rowRe = /<tr data-prorate-annual="(\d+)" data-prorate-days="(\d+)" data-prorate-year-days="(\d+)">([\s\S]*?)<\/tr>/g;
  let table = tableRe.exec(html);
  assert.ok(table, rel + '에 일할계산 표가 없습니다');
  let count = 0;
  let m;
  while ((m = rowRe.exec(table[1])) !== null) {
    const annual = Number(m[1]);
    const days = Number(m[2]);
    const yearDays = Number(m[3]);
    const out = outputs(m[4]);
    const expected = won(floor10((annual * days) / yearDays));
    assert.strictEqual(out.prorate, expected, rel + ' 일할계산 ' + days + '일: 표=' + out.prorate + ' 계산=' + expected);
    count++;
  }
  assert.ok(count >= 1, rel + '에 일할계산 사례 행이 없습니다');
}

function checkTaxRefund(rel) {
  const html = read(rel);
  const rows = caseRows(html, 'tax-refund');
  assert.ok(rows.length >= 4, rel + '의 연말정산 사례가 4개 미만입니다');
  rows.forEach(function (row, i) {
    const r = LifeCalc.yearEndTax(row.input);
    const out = outputs(row.body);
    assert.strictEqual(out.refundWithLocal, won(r.refundWithLocal), rel + ' ' + (i + 1) + '행 환급액: 표=' + out.refundWithLocal + ' 계산=' + won(r.refundWithLocal));
  });
}

group('① 자동차세 사례 표');
test('계산기 페이지의 사례 금액이 엔진과 같다', function () {
  checkCarTax('calc/car-tax/index.html');
});
test('계산기 입력 사례와 가이드 일할계산 비교표가 중복되지 않는다', function () {
  assert.ok(!read('guides/car-tax-2026.html').includes('data-cases="car-tax"'));
  assert.ok(!read('calc/car-tax/index.html').includes('data-cases="car-tax-prorate"'));
});
test('가이드의 일할계산 금액이 식과 같다', function () {
  checkProrate('guides/car-tax-2026.html');
});

group('② 연말정산 사례 표');
test('조건별 환급액이 엔진과 같다', function () {
  checkTaxRefund('calc/tax-refund/index.html');
});
test('조건을 바꾼 차이가 표에 적힌 차이와 같다', function () {
  const html = read('calc/tax-refund/index.html');
  const rows = caseRows(html, 'tax-refund');
  const refunds = rows.map(function (row) {
    return LifeCalc.yearEndTax(row.input).refundWithLocal;
  });
  const deltas = [];
  rows.forEach(function (row) {
    const re = /<td>([+\-]?[0-9,]+)원<\/td>/;
    const m = re.exec(row.body);
    deltas.push(m ? Number(m[1].replace(/,/g, '')) : null);
  });
  for (let i = 1; i < rows.length; i++) {
    const diff = Math.round(refunds[i] - refunds[0]);
    assert.strictEqual(deltas[i], diff, (i + 1) + '행 차이: 표=' + deltas[i] + ' 계산=' + diff);
  }
});

/* ------------------------------------------------------------------ *
 * ② 내부 링크 검증
 * ------------------------------------------------------------------ */

const SKIP_PREFIX = ['/salary-calc/']; // 다른 저장소(JYP1108/salary-calc)에 있는 페이지

function htmlFiles(dir) {
  const out = [];
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (entry) {
    if (entry.name === '.git' || entry.name === 'node_modules') return;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push.apply(out, htmlFiles(full));
    else if (entry.name.endsWith('.html')) out.push(full);
  });
  return out;
}

function resolveTarget(fromFile, href) {
  const clean = href.split('#')[0].split('?')[0];
  if (!clean) return { file: fromFile, anchor: href.split('#')[1] || '' };
  let target = clean.startsWith('/') ? path.join(ROOT, clean) : path.join(path.dirname(fromFile), clean);
  if (clean.endsWith('/')) target = path.join(target, 'index.html');
  if (!path.extname(target)) target = path.join(target, 'index.html');
  return { file: target, anchor: href.split('#')[1] || '' };
}

group('③ 내부 링크');
test('모든 href·src가 실제 파일을 가리킨다', function () {
  const files = htmlFiles(ROOT);
  assert.ok(files.length >= 12, 'HTML 파일이 12개 미만입니다: ' + files.length);
  const broken = [];
  files.forEach(function (file) {
    const html = fs.readFileSync(file, 'utf8');
    const attrRe = /(href|src)="([^"]+)"/g;
    let m;
    while ((m = attrRe.exec(html)) !== null) {
      const href = m[2];
      if (/^(https?:|mailto:|tel:|data:|#)/.test(href)) continue;
      if (SKIP_PREFIX.some(function (p) { return href.startsWith(p); })) continue;
      const target = resolveTarget(file, href);
      if (!fs.existsSync(target.file)) {
        broken.push(path.relative(ROOT, file) + ' → ' + href);
        continue;
      }
      if (target.anchor && target.file.endsWith('.html')) {
        const dest = fs.readFileSync(target.file, 'utf8');
        const idRe = new RegExp('id="' + target.anchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"');
        if (!idRe.test(dest)) broken.push(path.relative(ROOT, file) + ' → ' + href + ' (앵커 없음)');
      }
    }
  });
  assert.deepStrictEqual(broken, []);
});

test('sitemap의 URL이 모두 실제 파일을 가리킨다', function () {
  const xml = read('sitemap.xml');
  const re = /<loc>https:\/\/jyp1108\.github\.io(\/[^<]*)<\/loc>/g;
  const missing = [];
  let m;
  while ((m = re.exec(xml)) !== null) {
    const url = m[1];
    if (SKIP_PREFIX.some(function (p) { return url.startsWith(p); })) continue;
    const target = resolveTarget(path.join(ROOT, 'index.html'), url);
    if (!fs.existsSync(target.file)) missing.push(url);
  }
  assert.deepStrictEqual(missing, []);
});

/* ------------------------------------------------------------------ *
 * ③ 상호 연결
 * ------------------------------------------------------------------ */

const CALCULATORS = ['/salary-calc/', '/calc/tax-refund/', '/calc/car-tax/', '/calc/unemployment/', '/calc/weekly-holiday/', '/calc/loan/'];
const GUIDES = [
  '/guides/year-end-tax-refund.html',
  '/guides/net-pay-2026.html',
  '/guides/car-tax-2026.html',
  '/guides/unemployment-benefit.html',
  '/guides/weekly-holiday-pay.html',
  '/guides/loan-repayment.html'
];
const LINKED_PAGES = [
  'calc/car-tax/index.html',
  'calc/tax-refund/index.html',
  'calc/unemployment/index.html',
  'calc/weekly-holiday/index.html',
  'calc/loan/index.html',
  'guides/index.html',
  'guides/year-end-tax-refund.html',
  'guides/net-pay-2026.html',
  'guides/car-tax-2026.html',
  'guides/unemployment-benefit.html',
  'guides/weekly-holiday-pay.html',
  'guides/loan-repayment.html'
];

group('④ 상호 연결');
test('계산기·가이드 페이지마다 전체 목록이 있다', function () {
  const missing = [];
  LINKED_PAGES.forEach(function (rel) {
    const html = read(rel);
    if (!/class="foot-more/.test(html)) missing.push(rel + ' (목록 없음)');
    CALCULATORS.concat(GUIDES).forEach(function (href) {
      if (html.indexOf('href="' + href + '"') === -1) missing.push(rel + ' → ' + href);
    });
  });
  assert.deepStrictEqual(missing, []);
});

test('홈·가이드 허브와 두 자동차세 페이지의 본문 링크가 맞다', function () {
  const main = rel => read(rel).split('</main>')[0].split('<main')[1];
  const has = (rel, href) => assert.ok(main(rel).includes('href="' + href + '"'), rel + ' 본문 → ' + href);
  has('index.html', '/calc/car-tax/');
  has('index.html', '/guides/car-tax-2026.html');
  has('guides/index.html', '/calc/car-tax/#form');
  has('guides/index.html', '/guides/car-tax-2026.html#payment');
  ['payment', 'prepayment', 'assessment', 'ownership'].forEach(anchor => has('calc/car-tax/index.html', '/guides/car-tax-2026.html#' + anchor));
  ['form', 'cases'].forEach(anchor => has('guides/car-tax-2026.html', '/calc/car-tax/#' + anchor));
});

/* ------------------------------------------------------------------ */
console.log('\n결과: ' + passed + ' 통과, ' + failed + ' 실패');
if (failed > 0) {
  failures.forEach(function (f) {
    console.log('  - ' + f.name + ': ' + f.message);
  });
  process.exit(1);
}
