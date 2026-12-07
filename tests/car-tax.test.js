/*!
 * 생활 계산소 - 자동차세 계산 검증 (Node 전용, 의존성 없음)
 * 실행: node tests/car-tax.test.js
 *
 * 기준: 2026년 현행 지방세법(법률 제21308호, 2026. 7. 1. 시행)
 *  - 제127조제1항제1호: 비영업용 승용 cc당 80원(1,000cc 이하)·140원(1,600cc 이하)·200원(1,600cc 초과)
 *    (구간 누진이 아니라 해당 구간 단가를 배기량 전체에 곱한다)
 *  - 제127조제1항제2호: 차령 3년 이상, 기분세액 = A/2 - (A/2 × 5/100)(n-2), n은 2 이상 12 이하(12년 초과는 12년)
 *  - 제127조제1항제3호: 그 밖의 승용(전기·수소 등) 비영업용 연 100,000원, 차령 경감 없음
 *  - 제127조제1항제4호·제5호: 승합·화물 비영업용 정액
 *  - 제128조제1항: 1기분 6.16~6.30, 2기분 12.16~12.31 / 제4항: 연세액 10만원 이하이면 6월 일괄 부과 가능
 *  - 제150조제7호·제151조제1항제7호: 비영업용 승용자동차에만 자동차세액의 30% 지방교육세
 *  - 시행령 제122조제2항: 차령 = 기산일이 1~6월이면 과세연도-기산연도+1(두 기분 동일),
 *    7~12월이면 1기분은 과세연도-기산연도, 2기분은 +1
 *  - 끝수: 10원 미만 버림(지방세기본법 제59조 → 국고금 관리법 제47조). 자동차세와 교육세를 각각 버린다.
 */
'use strict';

const assert = require('assert');
const path = require('path');
const LifeCalc = require(path.join(__dirname, '..', 'assets', 'calc-core.js'));

const carTax = LifeCalc.carTax;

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

// 기준 케이스: 1,998cc 승용, 2022년 3월 최초 등록 → 2026년 차령 5년
function case1998() {
  return carTax({ kind: 'passenger', fuel: 'gasoline', cc: 1998, regYear: 2022, regMonth: 3, year: 2026 });
}

/* ------------------------------------------------------------------ *
 * ① 대표 사례 — 1,998cc 5년차 승용 2기분
 * ------------------------------------------------------------------ */
group('① 1,998cc · 2022년 3월 등록 (2026년 차령 5년)');

test('연세액 399,600원 (1,998 × 200원)', function () {
  const r = case1998();
  assert.strictEqual(r.rate, 200);
  assert.strictEqual(r.baseAnnual, 399600);
});

test('차령 5년 · 경감 15% (두 기분 동일)', function () {
  const r = case1998();
  assert.strictEqual(r.first.age, 5);
  assert.strictEqual(r.second.age, 5);
  assert.strictEqual(r.first.discountRate, 0.15);
  assert.strictEqual(r.second.discountRate, 0.15);
});

test('2기분: 자동차세 169,830원 + 지방교육세 50,940원 = 220,770원', function () {
  const r = case1998();
  assert.strictEqual(r.second.half, 199800);
  assert.strictEqual(r.second.tax, 169830); // 199,800 - 29,970
  assert.strictEqual(r.second.education, 50940); // 50,949 → 10원 미만 버림
  assert.strictEqual(r.second.total, 220770);
});

test('1기분도 같고, 연간 합계는 441,540원', function () {
  const r = case1998();
  assert.strictEqual(r.first.total, 220770);
  assert.strictEqual(r.annualTax, 339660);
  assert.strictEqual(r.annualEducation, 101880);
  assert.strictEqual(r.annualTotal, 441540);
});

/* ------------------------------------------------------------------ *
 * ② 차령이 없거나 짧은 차 — 1·2년차는 경감 없음
 * ------------------------------------------------------------------ */
group('② 차령 1~2년차 (경감 없음)');

test('1,598cc 2026년 2월 등록: 1년차, 2기분 145,410원 · 연 290,820원', function () {
  const r = carTax({ cc: 1598, regYear: 2026, regMonth: 2, year: 2026 });
  assert.strictEqual(r.rate, 140);
  assert.strictEqual(r.baseAnnual, 223720);
  assert.strictEqual(r.first.age, 1);
  assert.strictEqual(r.first.discountRate, 0);
  assert.strictEqual(r.second.tax, 111860);
  assert.strictEqual(r.second.education, 33550); // 33,558 → 33,550
  assert.strictEqual(r.second.total, 145410);
  assert.strictEqual(r.annualTotal, 290820);
});

test('998cc 2025년 4월 등록: 2년차, 연 103,780원', function () {
  const r = carTax({ cc: 998, regYear: 2025, regMonth: 4, year: 2026 });
  assert.strictEqual(r.rate, 80);
  assert.strictEqual(r.second.age, 2);
  assert.strictEqual(r.second.tax, 39920);
  assert.strictEqual(r.second.education, 11970);
  assert.strictEqual(r.annualTotal, 103780);
});

test('연세액 10만원 이하(998cc)는 6월 일괄 부과 대상으로 표시된다', function () {
  const r = carTax({ cc: 998, regYear: 2025, regMonth: 4, year: 2026 });
  assert.strictEqual(r.juneLumpSum, true);
  assert.strictEqual(case1998().juneLumpSum, false);
});

/* ------------------------------------------------------------------ *
 * ③ 하반기 기산 — 1기분과 2기분의 차령이 다르다
 * ------------------------------------------------------------------ */
group('③ 하반기 등록 (시행령 제122조제2항)');

test('1,598cc 2024년 10월 등록: 1기분 차령 2년(0%) · 2기분 차령 3년(5%)', function () {
  const r = carTax({ cc: 1598, regYear: 2024, regMonth: 10, year: 2026 });
  assert.strictEqual(r.first.age, 2);
  assert.strictEqual(r.second.age, 3);
  assert.strictEqual(r.first.tax, 111860);
  assert.strictEqual(r.first.education, 33550);
  assert.strictEqual(r.first.total, 145410);
  assert.strictEqual(r.second.tax, 106260); // 111,860 - 5,593 → 106,260
  assert.strictEqual(r.second.education, 31870); // 31,878 → 31,870
  assert.strictEqual(r.second.total, 138130);
  assert.strictEqual(r.annualTotal, 283540);
});

test('carAge 직접 계산: 1~6월 기산은 두 기분이 같고, 7~12월 기산은 2기분이 1년 많다', function () {
  assert.strictEqual(LifeCalc.carAge(2022, 1, 2026, 1), 5);
  assert.strictEqual(LifeCalc.carAge(2022, 6, 2026, 2), 5);
  assert.strictEqual(LifeCalc.carAge(2022, 7, 2026, 1), 4);
  assert.strictEqual(LifeCalc.carAge(2022, 7, 2026, 2), 5);
  assert.strictEqual(LifeCalc.carAge(2022, 12, 2026, 1), 4);
  assert.strictEqual(LifeCalc.carAge(2022, 12, 2026, 2), 5);
});

test('올해 말 등록한 차도 차령은 1년으로 잡힌다', function () {
  const r = carTax({ cc: 1998, regYear: 2026, regMonth: 11, year: 2026 });
  assert.strictEqual(r.first.age, 1);
  assert.strictEqual(r.second.age, 1);
  assert.strictEqual(r.second.discountRate, 0);
});

/* ------------------------------------------------------------------ *
 * ④ 12년 상한 — 최대 50%
 * ------------------------------------------------------------------ */
group('④ 차령 12년 상한');

test('1,999cc 2006년 1월 등록(차령 21년): 50% 경감, 연 259,860원', function () {
  const r = carTax({ cc: 1999, regYear: 2006, regMonth: 1, year: 2026 });
  assert.strictEqual(r.first.age, 21);
  assert.strictEqual(r.first.discountRate, 0.5);
  assert.strictEqual(r.first.tax, 99950);
  assert.strictEqual(r.first.education, 29980); // 29,985 → 29,980
  assert.strictEqual(r.second.total, 129930);
  assert.strictEqual(r.annualTotal, 259860);
});

test('차령 11년은 45%, 12년은 50%에서 멈춘다', function () {
  assert.strictEqual(carTax({ cc: 1999, regYear: 2016, regMonth: 5, year: 2026 }).first.discountRate, 0.45);
  assert.strictEqual(carTax({ cc: 1999, regYear: 2015, regMonth: 5, year: 2026 }).first.discountRate, 0.5);
  assert.strictEqual(carTax({ cc: 1999, regYear: 2010, regMonth: 5, year: 2026 }).first.discountRate, 0.5);
});

test('차령 3년차에 처음 5%가 붙는다', function () {
  const r = carTax({ cc: 1999, regYear: 2024, regMonth: 3, year: 2026 });
  assert.strictEqual(r.first.age, 3);
  assert.strictEqual(r.first.discountRate, 0.05);
  assert.strictEqual(r.first.tax, 189900); // 199,900 - 9,995 → 189,905 → 189,900
  assert.strictEqual(r.first.education, 56970); // 56,970
});

/* ------------------------------------------------------------------ *
 * ⑤ 배기량 경계 — 1cc 차이로 단가가 바뀐다
 * ------------------------------------------------------------------ */
group('⑤ 배기량 구간 경계');

test('1,000cc는 80원, 1,001cc는 140원', function () {
  assert.strictEqual(LifeCalc.carTaxRate(1000), 80);
  assert.strictEqual(LifeCalc.carTaxRate(1001), 140);
  assert.strictEqual(carTax({ cc: 1000, regYear: 2026, regMonth: 3, year: 2026 }).baseAnnual, 80000);
  assert.strictEqual(carTax({ cc: 1001, regYear: 2026, regMonth: 3, year: 2026 }).baseAnnual, 140140);
});

test('1,600cc는 140원, 1,601cc는 200원 (연세액 96,200원 차이)', function () {
  assert.strictEqual(LifeCalc.carTaxRate(1600), 140);
  assert.strictEqual(LifeCalc.carTaxRate(1601), 200);
  const a = carTax({ cc: 1600, regYear: 2018, regMonth: 3, year: 2026 });
  const b = carTax({ cc: 1601, regYear: 2018, regMonth: 3, year: 2026 });
  assert.strictEqual(a.baseAnnual, 224000);
  assert.strictEqual(b.baseAnnual, 320200);
  assert.strictEqual(b.baseAnnual - a.baseAnnual, 96200);
});

/* ------------------------------------------------------------------ *
 * ⑥ 전기·수소차 — 정액 10만원 + 교육세 30%, 차령 경감 없음
 * ------------------------------------------------------------------ */
group('⑥ 전기차·수소차');

test('전기차: 연 130,000원 (10만원 + 교육세 3만원), 2기분 65,000원', function () {
  const r = carTax({ kind: 'passenger', fuel: 'electric', cc: 0, regYear: 2016, regMonth: 5, year: 2026 });
  assert.strictEqual(r.baseAnnual, 100000);
  assert.strictEqual(r.fixed, true);
  assert.strictEqual(r.first.age, null);
  assert.strictEqual(r.first.tax, 50000);
  assert.strictEqual(r.first.education, 15000);
  assert.strictEqual(r.second.total, 65000);
  assert.strictEqual(r.annualTotal, 130000);
});

test('전기차는 10년을 타도 경감이 없다', function () {
  const old = carTax({ fuel: 'electric', regYear: 2010, regMonth: 3, year: 2026 });
  const young = carTax({ fuel: 'electric', regYear: 2026, regMonth: 3, year: 2026 });
  assert.strictEqual(old.annualTotal, young.annualTotal);
});

test('수소차도 같은 정액으로 계산된다', function () {
  const r = carTax({ fuel: 'hydrogen', regYear: 2021, regMonth: 3, year: 2026 });
  assert.strictEqual(r.baseAnnual, 100000);
  assert.strictEqual(r.annualTotal, 130000);
});

test('전기차는 연세액이 10만원 이하라 6월 일괄 부과 대상이다', function () {
  assert.strictEqual(carTax({ fuel: 'electric', regYear: 2020, regMonth: 3, year: 2026 }).juneLumpSum, true);
});

/* ------------------------------------------------------------------ *
 * ⑦ 승합·화물 — 정액, 지방교육세 없음
 * ------------------------------------------------------------------ */
group('⑦ 승합자동차·화물자동차');

test('소형 승합(15인승 이하): 연 65,000원, 교육세 없음', function () {
  const r = carTax({ kind: 'van', vanSize: 'small', regYear: 2020, regMonth: 3, year: 2026 });
  assert.strictEqual(r.baseAnnual, 65000);
  assert.strictEqual(r.educationApplies, false);
  assert.strictEqual(r.first.tax, 32500);
  assert.strictEqual(r.first.education, 0);
  assert.strictEqual(r.annualTotal, 65000);
});

test('대형 승합(16인승 이상): 연 115,000원', function () {
  const r = carTax({ kind: 'van', vanSize: 'large', regYear: 2020, regMonth: 3, year: 2026 });
  assert.strictEqual(r.baseAnnual, 115000);
  assert.strictEqual(r.second.tax, 57500);
  assert.strictEqual(r.second.education, 0);
});

test('화물 1,000kg 이하 28,500원 · 1,500kg 34,500원 · 12,000kg 187,500원', function () {
  assert.strictEqual(LifeCalc.truckTax(1000), 28500);
  assert.strictEqual(LifeCalc.truckTax(1000.5), 34500);
  assert.strictEqual(LifeCalc.truckTax(1500), 34500);
  assert.strictEqual(LifeCalc.truckTax(5000), 79500);
  assert.strictEqual(LifeCalc.truckTax(10000), 157500);
  assert.strictEqual(LifeCalc.truckTax(12000), 187500); // 157,500 + 30,000
  assert.strictEqual(LifeCalc.truckTax(25000), 217500); // 157,500 + 30,000 × 2
});

test('화물도 차령 경감과 지방교육세가 없다', function () {
  const r = carTax({ kind: 'truck', payloadKg: 2500, regYear: 2005, regMonth: 3, year: 2026 });
  assert.strictEqual(r.baseAnnual, 48000);
  assert.strictEqual(r.first.age, null);
  assert.strictEqual(r.second.education, 0);
});

/* ------------------------------------------------------------------ *
 * ⑧ 전수 점검 — 합계·끝수·교육세 적용 범위
 * ------------------------------------------------------------------ */
group('⑧ 전수 점검');

test('배기량 500~3,000cc × 등록연도 2002~2026 조합에서 1·2기분 합이 연간 합계와 같다', function () {
  const ccs = [500, 998, 1000, 1001, 1350, 1598, 1600, 1601, 1998, 1999, 2200, 3000];
  for (let y = 2002; y <= 2026; y++) {
    [1, 4, 7, 10, 12].forEach(function (m) {
      ccs.forEach(function (cc) {
        const r = carTax({ cc: cc, regYear: y, regMonth: m, year: 2026 });
        assert.strictEqual(r.annualTotal, r.first.total + r.second.total);
        assert.strictEqual(r.annualTax, r.first.tax + r.second.tax);
        assert.strictEqual(r.annualEducation, r.first.education + r.second.education);
        assert.strictEqual(r.second.total - r.second.tax, r.second.education);
        // 차령 경감은 0~50% 사이
        assert.ok(r.first.discountRate >= 0 && r.first.discountRate <= 0.5);
        assert.ok(r.second.discountRate >= 0 && r.second.discountRate <= 0.5);
        // 10원 미만 끝수는 남지 않는다
        assert.strictEqual(r.first.tax % 10, 0);
        assert.strictEqual(r.first.education % 10, 0);
        assert.strictEqual(r.second.tax % 10, 0);
        assert.strictEqual(r.second.education % 10, 0);
        // 비영업용 승용만 지방교육세가 붙는다
        assert.ok(r.first.education > 0);
      });
    });
  }
});

test('승합·화물·전기차를 포함해 어떤 입력에서도 음수나 소수가 나오지 않는다', function () {
  const inputs = [
    { kind: 'van', vanSize: 'small' },
    { kind: 'van', vanSize: 'large' },
    { kind: 'truck', payloadKg: 0 },
    { kind: 'truck', payloadKg: 12000 },
    { fuel: 'electric' },
    { fuel: 'hydrogen' },
    { cc: 0 },
    { cc: 1998, regMonth: 13 },
    { cc: 1998, regYear: 0 }
  ];
  inputs.forEach(function (i) {
    const r = carTax(Object.assign({ year: 2026 }, i));
    assert.ok(r.annualTotal >= 0);
    [r.first.tax, r.first.education, r.second.tax, r.second.education].forEach(function (v) {
      assert.ok(Number.isInteger(v), '정수가 아님: ' + v);
      assert.ok(v >= 0, '음수: ' + v);
    });
    if (r.kind !== 'passenger' || (r.fuel !== 'gasoline')) {
      // 승합·화물에는 지방교육세가 없다
      if (r.kind !== 'passenger') assert.strictEqual(r.annualEducation, 0);
    }
  });
});

test('입력이 비어도 0원으로 계산되고 예외가 나지 않는다', function () {
  const r = carTax({});
  assert.strictEqual(r.baseAnnual, 0);
  assert.strictEqual(r.annualTotal, 0);
  assert.strictEqual(r.rate, 80);
});

/* ------------------------------------------------------------------ *
 * ⑨ 제작연도가 등록연도보다 앞선 경우 (자동차관리법 시행령 제3조)
 * ------------------------------------------------------------------ */
group('⑨ 제작연도·등록연도 불일치');

test('2,000cc · 2023년 제작 · 2024년 1월 등록: 1기분 247,000원 / 2기분 234,000원', function () {
  const r = carTax({ cc: 2000, regYear: 2024, regMonth: 1, madeYear: 2023, year: 2026 });
  assert.strictEqual(r.baseAnnual, 400000);
  assert.deepStrictEqual(r.ageBase, { year: 2023, month: 12, reason: 'made' });
  assert.strictEqual(r.first.age, 3);   // 2026 - 2023
  assert.strictEqual(r.first.discountRate, 0.05);
  assert.strictEqual(r.first.total, 247000);
  assert.strictEqual(r.second.age, 4);  // 2026 - 2023 + 1
  assert.strictEqual(r.second.discountRate, 0.1);
  assert.strictEqual(r.second.total, 234000);
});

test('같은 2,000cc라도 제작연도를 비우면 종전처럼 2기분 247,000원', function () {
  const r = carTax({ cc: 2000, regYear: 2024, regMonth: 1, year: 2026 });
  assert.strictEqual(r.ageBase.reason, 'reg');
  assert.strictEqual(r.second.age, 3);
  assert.strictEqual(r.second.total, 247000);
});

test('제작연도와 등록연도가 같으면 최초등록일이 기산일이다', function () {
  const same = carTax({ cc: 1998, regYear: 2022, regMonth: 3, madeYear: 2022, year: 2026 });
  const blank = carTax({ cc: 1998, regYear: 2022, regMonth: 3, year: 2026 });
  assert.deepStrictEqual(same.ageBase, { year: 2022, month: 3, reason: 'reg' });
  assert.strictEqual(same.annualTotal, blank.annualTotal);
});

test('제작연도가 앞설 때 12월 등록 차량과 같은 차령이 나온다', function () {
  const madeFirst = carTax({ cc: 1998, regYear: 2024, regMonth: 5, madeYear: 2023, year: 2026 });
  const decReg = carTax({ cc: 1998, regYear: 2023, regMonth: 12, year: 2026 });
  assert.strictEqual(madeFirst.first.total, decReg.first.total);
  assert.strictEqual(madeFirst.second.total, decReg.second.total);
});

test('등록연도보다 뒤인 제작연도는 무시한다', function () {
  const r = carTax({ cc: 1998, regYear: 2022, regMonth: 3, madeYear: 2025, year: 2026 });
  assert.strictEqual(r.ageBase.reason, 'reg');
  assert.strictEqual(r.ageBase.year, 2022);
});

test('제작연도를 넣어도 차령 12년 상한과 1~2년차 무경감은 그대로다', function () {
  const capped = carTax({ cc: 1998, regYear: 2020, regMonth: 2, madeYear: 2005, year: 2026 });
  assert.strictEqual(capped.first.age, 21);
  assert.strictEqual(capped.second.age, 22);
  assert.strictEqual(capped.first.discountRate, 0.5);
  assert.strictEqual(capped.second.discountRate, 0.5);
  const young = carTax({ cc: 1998, regYear: 2025, regMonth: 2, madeYear: 2024, year: 2026 });
  assert.strictEqual(young.first.age, 2);
  assert.strictEqual(young.first.discountRate, 0);
});

/* ------------------------------------------------------------------ */
console.log('\n결과: ' + passed + ' 통과, ' + failed + ' 실패');
if (failed > 0) {
  failures.forEach(function (f) {
    console.log('  - ' + f.name + ': ' + f.message);
  });
  process.exit(1);
}
