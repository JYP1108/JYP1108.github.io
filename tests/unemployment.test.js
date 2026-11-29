/*!
 * 생활 계산소 - 실업급여(구직급여) 계산 검증 (Node 전용, 의존성 없음)
 * 실행: node tests/unemployment.test.js
 *
 * 기준: 고용보험법 제45조(기초일액)·제46조(구직급여일액·최저구직급여일액)·제50조·별표 1,
 *       시행령 제68조(기초일액 상한 113,500원 = 1일 상한 68,100원), 2026년 최저임금 10,320원
 *  - 하한액 = 10,320 × 0.8 × 1일 소정근로시간 = 8,256원 × 시간
 *  - 1일 소정근로시간은 근로기준법 제50조상 8시간이 상한 → 8시간을 넘겨도 하한액은 66,048원에서 멈춘다
 *  - 어떤 입력에서도 1일 구직급여는 상한 68,100원을 넘지 않는다
 */
'use strict';

const assert = require('assert');
const path = require('path');
const LifeCalc = require(path.join(__dirname, '..', 'assets', 'calc-core.js'));

const unemployment = LifeCalc.unemployment;
const CAP = 68100;
const FLOOR_8H = 66048;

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

// 제보 조건: 최근 3개월 임금 800만원, 92일, 만 40세, 가입 3년
function reportCase(hours) {
  return unemployment({
    wage3m: 8000000,
    periodDays: 92,
    dailyHours: hours,
    age: 40,
    insuredYears: 3
  });
}

/* ------------------------------------------------------------------ *
 * ① 제보 사례 — 8시간과 12시간이 같아야 한다
 * ------------------------------------------------------------------ */
group('① 제보 사례 (800만원·92일·만 40세·가입 3년)');

test('8시간: 66,048원 · 180일 · 11,888,640원', function () {
  const r = reportCase(8);
  assert.strictEqual(r.dailyAverage, 86957);
  assert.strictEqual(r.rawBenefit, 52174);
  assert.strictEqual(r.dailyBenefit, FLOOR_8H);
  assert.strictEqual(r.applied, '하한액');
  assert.strictEqual(r.benefitDays, 180);
  assert.strictEqual(r.total, FLOOR_8H * 180);
});

test('12시간: 8시간과 같은 66,048원 (수정 전 99,072원)', function () {
  const r = reportCase(12);
  assert.strictEqual(r.dailyBenefit, FLOOR_8H);
  assert.strictEqual(r.applied, '하한액');
  assert.strictEqual(r.total, FLOOR_8H * 180);
});

test('10시간·12시간·20시간 모두 상한 68,100원을 넘지 않는다', function () {
  [9, 10, 11, 12, 20, 100].forEach(function (h) {
    const r = reportCase(h);
    assert.ok(r.dailyBenefit <= CAP, h + '시간 결과 ' + r.dailyBenefit + '원이 상한 초과');
    assert.strictEqual(r.dailyBenefit, FLOOR_8H, h + '시간이 8시간과 다름');
  });
});

/* ------------------------------------------------------------------ *
 * ② 상한액 — 고액 임금
 * ------------------------------------------------------------------ */
group('② 상한액 (68,100원)');

test('3개월 1,500만원: 평균임금 60%가 상한을 넘어 68,100원', function () {
  const r = unemployment({ wage3m: 15000000, periodDays: 92, dailyHours: 8, age: 40, insuredYears: 3 });
  assert.strictEqual(r.rawBenefit, 97826);
  assert.strictEqual(r.dailyBenefit, CAP);
  assert.strictEqual(r.applied, '상한액');
  assert.strictEqual(r.total, CAP * 180);
});

test('12시간 + 고액 임금도 68,100원', function () {
  const r = unemployment({ wage3m: 15000000, periodDays: 92, dailyHours: 12, age: 40, insuredYears: 3 });
  assert.strictEqual(r.dailyBenefit, CAP);
});

test('기초일액 상한 경계(3개월 10,442,000원)에서 68,100원', function () {
  const r = unemployment({ wage3m: 10442000, periodDays: 92, dailyHours: 8, age: 40, insuredYears: 3 });
  assert.strictEqual(r.dailyAverage, 113500);
  assert.strictEqual(r.rawBenefit, 68100);
  assert.strictEqual(r.dailyBenefit, CAP);
});

test('경계를 넘는 10,450,000원: 68,100원 · 상한액', function () {
  const r = unemployment({ wage3m: 10450000, periodDays: 92, dailyHours: 8, age: 40, insuredYears: 3 });
  assert.strictEqual(r.dailyBenefit, CAP);
  assert.strictEqual(r.applied, '상한액');
});

/* ------------------------------------------------------------------ *
 * ③ 중간 구간 — 평균임금의 60%가 그대로
 * ------------------------------------------------------------------ */
group('③ 중간 구간 (평균임금의 60%)');

test('3개월 10,304,000원: 1일 평균 112,000원 → 67,200원', function () {
  const r = unemployment({ wage3m: 10304000, periodDays: 92, dailyHours: 8, age: 40, insuredYears: 3 });
  assert.strictEqual(r.dailyAverage, 112000);
  assert.strictEqual(r.rawBenefit, 67200);
  assert.strictEqual(r.dailyBenefit, 67200);
  assert.strictEqual(r.applied, '평균임금의 60%');
});

test('중간 구간에서는 근로시간을 늘려도 값이 그대로다', function () {
  const a = unemployment({ wage3m: 10304000, periodDays: 92, dailyHours: 4, age: 40, insuredYears: 3 });
  const b = unemployment({ wage3m: 10304000, periodDays: 92, dailyHours: 12, age: 40, insuredYears: 3 });
  assert.strictEqual(a.dailyBenefit, 67200);
  assert.strictEqual(b.dailyBenefit, 67200);
});

/* ------------------------------------------------------------------ *
 * ④ 8시간 미만 — 하한액 비례
 * ------------------------------------------------------------------ */
group('④ 8시간 미만 단시간 근로');

test('4시간(임금 낮음): 하한 33,024원', function () {
  const r = unemployment({ wage3m: 1000000, periodDays: 92, dailyHours: 4, age: 40, insuredYears: 3 });
  assert.strictEqual(r.floor, 33024);
  assert.strictEqual(r.dailyBenefit, 33024);
  assert.strictEqual(r.applied, '하한액');
});

test('6시간(임금 낮음): 하한 49,536원', function () {
  const r = unemployment({ wage3m: 1000000, periodDays: 92, dailyHours: 6, age: 40, insuredYears: 3 });
  assert.strictEqual(r.floor, 49536);
  assert.strictEqual(r.dailyBenefit, 49536);
});

test('1시간(임금 낮음): 하한 8,256원', function () {
  const r = unemployment({ wage3m: 1000000, periodDays: 92, dailyHours: 1, age: 40, insuredYears: 3 });
  assert.strictEqual(r.floor, 8256);
  assert.strictEqual(r.dailyBenefit, 8256);
});

test('단시간은 평균임금의 60%가 하한보다 크면 평균임금 기준', function () {
  const r = reportCase(4);
  assert.strictEqual(r.floor, 33024);
  assert.strictEqual(r.dailyBenefit, 52173);
  assert.strictEqual(r.applied, '평균임금의 60%');
});

test('단시간이라도 평균임금의 60%가 높으면 평균임금 기준', function () {
  const r = unemployment({ wage3m: 15000000, periodDays: 92, dailyHours: 4, age: 40, insuredYears: 3 });
  assert.strictEqual(r.dailyBenefit, CAP);
  assert.strictEqual(r.applied, '상한액');
});

/* ------------------------------------------------------------------ *
 * ⑤ 여러 조건을 훑어 상한 초과가 없는지
 * ------------------------------------------------------------------ */
group('⑤ 전수 점검');

test('임금 0~3,000만원 × 시간 1~12시간 × 나이·가입기간 조합에서 상한 미초과', function () {
  const wages = [0, 1000000, 5000000, 8000000, 10442000, 15000000, 30000000];
  const hours = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12];
  const ages = [25, 40, 50, 60];
  const years = [0.5, 1, 3, 5, 10];
  wages.forEach(function (w) {
    hours.forEach(function (h) {
      ages.forEach(function (a) {
        years.forEach(function (y) {
          const r = unemployment({ wage3m: w, periodDays: 92, dailyHours: h, age: a, insuredYears: y });
          assert.ok(r.dailyBenefit <= CAP, 'w=' + w + ' h=' + h + ' a=' + a + ' y=' + y + ' → ' + r.dailyBenefit);
          assert.ok(r.dailyBenefit >= 0);
          assert.strictEqual(r.total, r.dailyBenefit * r.benefitDays);
          assert.strictEqual(r.monthly, r.dailyBenefit * 30);
        });
      });
    });
  });
});

test('입력이 비어도 8시간 기준으로 계산된다', function () {
  const r = reportCase(undefined);
  assert.strictEqual(r.dailyBenefit, FLOOR_8H);
});

/* ------------------------------------------------------------------ *
 * ⑥ 소정급여일수 (별표 1)
 * ------------------------------------------------------------------ */
group('⑥ 소정급여일수');

test('가입 3년·만 40세: 180일 / 만 50세: 210일 / 장애인: 210일', function () {
  assert.strictEqual(unemployment({ wage3m: 8000000, periodDays: 92, dailyHours: 8, age: 40, insuredYears: 3 }).benefitDays, 180);
  assert.strictEqual(unemployment({ wage3m: 8000000, periodDays: 92, dailyHours: 8, age: 50, insuredYears: 3 }).benefitDays, 210);
  assert.strictEqual(unemployment({ wage3m: 8000000, periodDays: 92, dailyHours: 8, age: 40, insuredYears: 3, disabled: true }).benefitDays, 210);
  assert.strictEqual(unemployment({ wage3m: 8000000, periodDays: 92, dailyHours: 8, age: 40, insuredYears: 10 }).benefitDays, 240);
  assert.strictEqual(unemployment({ wage3m: 8000000, periodDays: 92, dailyHours: 8, age: 55, insuredYears: 12 }).benefitDays, 270);
});

/* ------------------------------------------------------------------ */
console.log('\n결과: ' + passed + ' 통과, ' + failed + ' 실패');
if (failed > 0) {
  failures.forEach(function (f) {
    console.log('  - ' + f.name + ': ' + f.message);
  });
  process.exit(1);
}
