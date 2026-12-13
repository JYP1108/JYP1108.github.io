/*!
 * 생활 계산소 - 연말정산 계산 검증 (Node 전용, 의존성 없음)
 * 실행: node tests/tax-refund.test.js
 *
 * 기준: 소득세법 제59조의3 (연금계좌 세액공제) 제1항 단서
 *  - 연금저축계좌 납입액은 연 600만원까지만 인정
 *  - 연금저축 600만원 이내 금액 + 퇴직연금계좌(IRP) 납입액 합계 900만원 한도
 *  - 총급여 5,500만원 이하 15%, 초과 12%
 * 기준: 원천징수액(기납부세액)은 빈칸일 때만 추정, 0을 넣으면 0원으로 계산
 */
'use strict';

const assert = require('assert');
const path = require('path');
const LifeCalc = require(path.join(__dirname, '..', 'assets', 'calc-core.js'));

const yearEndTax = LifeCalc.yearEndTax;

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

/* ------------------------------------------------------------------ *
 * ① 연금저축 600만원 / 연금계좌 합산 900만원 (제59조의3 제1항 단서)
 * ------------------------------------------------------------------ */
group('① 연금계좌 세액공제 한도 (연금저축 600만 + IRP 합산 900만)');

test('총급여 5,000만원 + 연금저축 900만원 + IRP 0 → 900,000원', () => {
  const r = yearEndTax({ grossSalary: 50000000, pensionSavings: 9000000, irp: 0 });
  assert.strictEqual(r.credits.pensionBase, 6000000, '연금저축은 600만원까지만 인정');
  assert.strictEqual(r.credits.pension, 900000, '600만원 × 15% = 90만원');
});

test('총급여 5,000만원 + 연금저축 600만원 + IRP 300만원 → 1,350,000원', () => {
  const r = yearEndTax({ grossSalary: 50000000, pensionSavings: 6000000, irp: 3000000 });
  assert.strictEqual(r.credits.pensionBase, 9000000);
  assert.strictEqual(r.credits.pension, 1350000, '900만원 × 15% = 135만원');
});

test('연금저축 900만원 + IRP 300만원이면 합산 900만원까지만', () => {
  const r = yearEndTax({ grossSalary: 50000000, pensionSavings: 9000000, irp: 3000000 });
  assert.strictEqual(r.credits.pensionBase, 9000000);
  assert.strictEqual(r.credits.pension, 1350000);
});

test('연금저축 600만원 + IRP 600만원도 합산 한도 900만원', () => {
  const r = yearEndTax({ grossSalary: 50000000, pensionSavings: 6000000, irp: 6000000 });
  assert.strictEqual(r.credits.pensionBase, 9000000);
});

test('IRP만 900만원이면 합산 한도 900만원 전액이 대상', () => {
  const r = yearEndTax({ grossSalary: 50000000, pensionSavings: 0, irp: 9000000 });
  assert.strictEqual(r.credits.pensionBase, 9000000);
  assert.strictEqual(r.credits.pension, 1350000);
});

test('총급여 5,500만원 이하는 15%, 넘으면 12%', () => {
  const low = yearEndTax({ grossSalary: 55000000, pensionSavings: 9000000, irp: 0 });
  const high = yearEndTax({ grossSalary: 55000001, pensionSavings: 9000000, irp: 0 });
  assert.strictEqual(low.credits.pension, 900000, '5,500만원 이하 600만원 × 15%');
  assert.strictEqual(high.credits.pension, 720000, '초과 600만원 × 12%');
  const highSplit = yearEndTax({ grossSalary: 60000000, pensionSavings: 6000000, irp: 3000000 });
  assert.strictEqual(highSplit.credits.pension, 1080000, '초과 구간 900만원 × 12%');
});

test('쉼표 문자가 들어간 입력도 같은 결과', () => {
  const r = yearEndTax({ grossSalary: '50,000,000', pensionSavings: '9,000,000', irp: '0' });
  assert.strictEqual(r.credits.pension, 900000);
});

test('연금계좌 납입이 없으면 0원', () => {
  const r = yearEndTax({ grossSalary: 50000000, pensionSavings: 0, irp: 0 });
  assert.strictEqual(r.credits.pension, 0);
  assert.strictEqual(r.credits.pensionBase, 0);
});

test('legacy 단일 키 pensionAccount는 합산액으로 보고 그대로 인정 (하위 호환)', () => {
  const r = yearEndTax({ grossSalary: 50000000, pensionAccount: 9000000 });
  assert.strictEqual(r.credits.pensionBase, 9000000);
  assert.strictEqual(r.credits.pension, 1350000, '수정 전과 같은 결과 유지');
  const capped = yearEndTax({ grossSalary: 50000000, pensionAccount: 12000000 });
  assert.strictEqual(capped.credits.pension, 1350000, '900만원 초과분은 인정하지 않음');
});

/* ------------------------------------------------------------------ *
 * ② 원천징수액 0 입력 vs 빈칸
 * ------------------------------------------------------------------ */
group('② 원천징수액(기납부세액) 0 입력과 빈칸 구분');

test('총급여 6,000만원 + 기납부세액 0 입력 → 0원 적용 (추정치 미사용)', () => {
  const r = yearEndTax({ grossSalary: 60000000, prepaidTax: 0 });
  assert.strictEqual(r.prepaid, 0);
  assert.strictEqual(r.prepaidIsEstimate, false, '0을 직접 넣었으므로 추정이 아님');
  assert.strictEqual(r.refund, -r.determinedTax);
});

test('문자열 "0"·"0원"도 직접 입력한 0으로 처리', () => {
  ['0', '0원', ' 0 '].forEach((v) => {
    const r = yearEndTax({ grossSalary: 60000000, prepaidTax: v });
    assert.strictEqual(r.prepaid, 0, v + ' → 기납부 0원');
    assert.strictEqual(r.prepaidIsEstimate, false);
  });
});

test('빈칸("")·공백만·null·undefined는 추정치 적용', () => {
  const estimate = yearEndTax({ grossSalary: 60000000 });
  assert.strictEqual(estimate.prepaid, 4515000, '총급여 6,000만원 추정 원천징수액');
  assert.strictEqual(estimate.prepaidIsEstimate, true);

  ['', '   ', null, undefined].forEach((v) => {
    const r = yearEndTax({ grossSalary: 60000000, prepaidTax: v });
    assert.strictEqual(r.prepaid, estimate.prepaid, String(v) + ' → 추정치');
    assert.strictEqual(r.prepaidIsEstimate, true);
  });
});

test('직접 넣은 원천징수액은 그대로 기납부세액으로 사용', () => {
  const r = yearEndTax({ grossSalary: 60000000, prepaidTax: '1,200,000' });
  assert.strictEqual(r.prepaid, 1200000);
  assert.strictEqual(r.prepaidIsEstimate, false);
  assert.strictEqual(r.refund, 1200000 - r.determinedTax);
});

test('기납부 0원이면 환급액은 결정세액만큼 추가 납부로 표시', () => {
  const r = yearEndTax({ grossSalary: 60000000, prepaidTax: 0 });
  assert.strictEqual(r.refund, -r.determinedTax);
  assert.ok(Math.abs(r.refundWithLocal + r.determinedTotal) <= 1, '지방소득세 포함 금액도 음수');
});

/* ------------------------------------------------------------------ *
 * ③ 기존 계산 흐름이 깨지지 않았는지
 * ------------------------------------------------------------------ */
group('③ 통합·회귀');

test('총급여 6,000만원 + 기납부 0 + 연금저축 900만원 → 세액공제 72만원', () => {
  const r = yearEndTax({ grossSalary: 60000000, prepaidTax: 0, pensionSavings: 9000000, irp: 0 });
  assert.strictEqual(r.credits.pensionBase, 6000000, '연금저축 900만원 중 600만원만 인정');
  assert.strictEqual(r.credits.pension, 720000, '600만원 × 12%');
  assert.strictEqual(r.prepaid, 0);
});

test('카드 공제·표준세액공제 비교 결과가 유지된다', () => {
  const r = yearEndTax({ grossSalary: 50000000, credit: 40000000, market: 22500000, children: 2 });
  assert.strictEqual(r.card.deduction, 7000000);
  assert.ok(Number.isFinite(r.refundWithLocal));
  assert.ok(Number.isFinite(r.determinedTax));
});

/* ------------------------------------------------------------------ *
 * ④ 의료비 세액공제 세분화 (소득세법 제59조의4 제2항)
 *  제1호 일반 15%(연 700만 한도), 제2호 본인·6세 이하·65세 이상·장애인 15%,
 *  제3호 미숙아·선천성이상아 20%, 제4호 난임시술비 30%. 총급여 3% 문턱은 낮은 항목부터.
 * ------------------------------------------------------------------ */
group('④ 의료비 세액공제 항목별 공제율·한도');

test('총급여 5,000만원 + 난임시술비 250만원(일반 0) → 100만원 × 30% = 300,000원', () => {
  const r = yearEndTax({ grossSalary: 50000000, medicalInfertility: 2500000 });
  assert.strictEqual(r.medical.threshold, 1500000, '총급여 3% = 150만원');
  assert.strictEqual(r.medical.general.credit, 0);
  assert.strictEqual(r.medical.infertility.applied, 1000000, '250만원 − 150만원');
  assert.strictEqual(r.credits.medical, 300000, '100만원 × 30%');
});

test('총급여 5,000만원 + 일반 의료비 1,000만원 → 850만원 중 700만원 한도 × 15% = 1,050,000원', () => {
  const r = yearEndTax({ grossSalary: 50000000, medical: 10000000 });
  assert.strictEqual(r.medical.general.overThreshold, 8500000, '1,000만원 − 150만원');
  assert.strictEqual(r.medical.general.applied, 7000000, '연 700만원 한도');
  assert.strictEqual(r.medical.general.capped, true);
  assert.strictEqual(r.credits.medical, 1050000, '700만원 × 15%');
});

test('일반 + 난임 혼합: 총급여 3%를 일반 의료비에서 먼저 차감', () => {
  const r = yearEndTax({ grossSalary: 50000000, medical: 1000000, medicalInfertility: 3000000 });
  assert.strictEqual(r.medical.general.thresholdUsed, 1000000, '일반 100만원이 문턱을 모두 채움');
  assert.strictEqual(r.medical.general.credit, 0);
  assert.strictEqual(r.medical.infertility.thresholdUsed, 500000, '남은 문턱 50만원은 난임에서');
  assert.strictEqual(r.medical.infertility.applied, 2500000);
  assert.strictEqual(r.credits.medical, 750000, '250만원 × 30%');
});

test('본인·65세 이상·장애인 의료비는 한도 없이 15%', () => {
  const r = yearEndTax({ grossSalary: 50000000, medicalSelf: 20000000 });
  assert.strictEqual(r.medical.self.applied, 18500000, '2,000만원 − 150만원');
  assert.strictEqual(r.medical.self.cap, null, '한도 없음');
  assert.strictEqual(r.credits.medical, 2775000, '1,850만원 × 15%');
});

test('일반 의료비가 한도를 넘어도 본인분은 문턱이 걸리지 않는다', () => {
  const r = yearEndTax({ grossSalary: 50000000, medical: 10000000, medicalSelf: 10000000 });
  assert.strictEqual(r.medical.general.applied, 7000000, '일반은 700만원 한도');
  assert.strictEqual(r.medical.self.applied, 10000000, '본인분은 전액');
  assert.strictEqual(r.credits.medical, 2550000, '700만원 × 15% + 1,000만원 × 15%');
});

test('미숙아·선천성이상아 의료비 20%', () => {
  const r = yearEndTax({ grossSalary: 50000000, medicalPremature: 3000000 });
  assert.strictEqual(r.medical.premature.applied, 1500000);
  assert.strictEqual(r.credits.medical, 300000, '150만원 × 20%');
});

test('네 항목을 모두 넣으면 문턱은 일반 → 본인 → 미숙아 → 난임 순서로 차감', () => {
  const r = yearEndTax({
    grossSalary: 50000000,
    medical: 500000,
    medicalSelf: 500000,
    medicalPremature: 500000,
    medicalInfertility: 2000000
  });
  assert.strictEqual(r.medical.general.thresholdUsed, 500000);
  assert.strictEqual(r.medical.self.thresholdUsed, 500000);
  assert.strictEqual(r.medical.premature.thresholdUsed, 500000);
  assert.strictEqual(r.medical.infertility.thresholdUsed, 0);
  assert.strictEqual(r.credits.medical, 600000, '미숙아분은 문턱에 모두 썼고, 난임 200만원 × 30%만 남는다');
});

test('의료비 합계가 총급여 3% 이하면 공제액 0원', () => {
  const r = yearEndTax({ grossSalary: 50000000, medicalInfertility: 1000000 });
  assert.strictEqual(r.credits.medical, 0);
  assert.strictEqual(r.medical.thresholdRemaining, 500000);
});

test('legacy medical 키는 일반 의료비로 보고 결과가 같다', () => {
  const legacy = yearEndTax({ grossSalary: 50000000, medical: 10000000 });
  const same = yearEndTax({ grossSalary: 50000000, medical: 10000000, medicalSelf: 0 });
  assert.strictEqual(legacy.credits.medical, 1050000);
  assert.strictEqual(same.credits.medical, legacy.credits.medical);
  const both = yearEndTax({ grossSalary: 50000000, medical: 10000000, medicalInfertility: 0 });
  assert.strictEqual(both.credits.medical, 1050000);
});

test('의료비 항목이 세액공제 합계·결정세액에 반영된다', () => {
  const none = yearEndTax({ grossSalary: 50000000, prepaidTax: 0 });
  const withInfertility = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, medicalInfertility: 2500000 });
  assert.strictEqual(withInfertility.credits.medical, 300000);
  assert.strictEqual(withInfertility.credits.total - none.credits.total >= 300000, true, '세액공제 합계에 반영');
  assert.ok(withInfertility.determinedTax <= none.determinedTax, '결정세액이 늘지 않음');
});

/* ------------------------------------------------------------------
 * ⑤ 교육비 세액공제 자녀별 한도 (소득세법 제59조의4 제3항)
 *  취학 전·초·중·고 1명당 연 300만원, 대학생 1명당 연 900만원, 15%
 *  한도는 사람별이라 한 자녀의 초과분을 다른 자녀 한도로 옮길 수 없다.
 * ------------------------------------------------------------------ */
group('⑤ 교육비 세액공제 자녀별 한도');

test('제보 사례: 초·중·고 2명 500만원·100만원 → (300만+100만) × 15% = 600,000원', () => {
  const r = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, educationChildren: [5000000, 1000000] });
  assert.strictEqual(r.education.base, 4000000, '500만원은 300만원으로 잘리고 100만원은 그대로');
  assert.strictEqual(r.credits.education, 600000, '90만원이 아니라 60만원');
  assert.strictEqual(r.education.people[0].capped, true);
  assert.strictEqual(r.education.people[1].capped, false);
});

test('자녀 0명이면 교육비를 넣어도 공제 0원', () => {
  const none = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, educationChildren: [] });
  assert.strictEqual(none.credits.education, 0);
  assert.strictEqual(none.education.childCount, 0);

  const legacy = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, schoolChildren: 0, educationSchool: 3000000 });
  assert.strictEqual(legacy.credits.education, 0, '자녀 수 0명 + 합계 입력은 0원');
  assert.strictEqual(legacy.education.blockedByNoChild, true, '안내용 플래그');

  const legacyCollege = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, collegeChildren: 0, educationCollege: 9000000 });
  assert.strictEqual(legacyCollege.credits.education, 0);
});

test('한 자녀가 한도를 넘어도 다른 자녀 한도로 넘길 수 없다', () => {
  const r = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, educationChildren: [10000000, 0] });
  assert.strictEqual(r.credits.education, 450000, '300만원 × 15%');
  assert.strictEqual(r.education.base, 3000000);
});

test('한도까지 채운 자녀 3명 → 900만원 × 15% = 1,350,000원', () => {
  const r = yearEndTax({
    grossSalary: 50000000,
    prepaidTax: 0,
    educationChildren: [3000000, 3000000, 3000000]
  });
  assert.strictEqual(r.credits.education, 1350000);
});

test('대학생은 1명당 900만원 한도 (1,200만원 → 900만원 × 15%)', () => {
  const r = yearEndTax({
    grossSalary: 50000000,
    prepaidTax: 0,
    educationChildren: [{ type: 'college', paid: 12000000 }]
  });
  assert.strictEqual(r.education.base, 9000000);
  assert.strictEqual(r.credits.education, 1350000);
});

test('초·중·고와 대학생을 섞어도 각자 한도 적용', () => {
  const r = yearEndTax({
    grossSalary: 50000000,
    prepaidTax: 0,
    educationChildren: [
      { type: 'school', paid: 5000000 },
      { type: 'college', paid: 12000000 }
    ]
  });
  assert.strictEqual(r.education.base, 12000000, '300만원 + 900만원');
  assert.strictEqual(r.credits.education, 1800000);
});

test('취학 전 아동도 초·중·고와 같은 1명당 300만원', () => {
  const r = yearEndTax({
    grossSalary: 50000000,
    prepaidTax: 0,
    educationChildren: [{ type: 'preschool', paid: 4000000 }]
  });
  assert.strictEqual(r.education.base, 3000000);
  assert.strictEqual(r.credits.education, 450000);
});

test('숫자 배열과 쉼표 문자열도 자녀별 금액으로 읽는다', () => {
  const r = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, educationChildren: ['5,000,000', 1000000] });
  assert.strictEqual(r.credits.education, 600000);
});

test('자녀별 배열로 educationSchool·educationCollege를 넘겨도 각자 한도 적용', () => {
  const r = yearEndTax({
    grossSalary: 50000000,
    prepaidTax: 0,
    educationSchool: [5000000, 1000000],
    educationCollege: [12000000]
  });
  assert.strictEqual(r.education.base, 13000000, '300만원 + 100만원 + 900만원');
  assert.strictEqual(r.credits.education, 1950000);
});

test('예전 합계 입력은 그대로 동작한다 (600만원·2명 → 6,000,000원, 15% = 900,000원)', () => {
  const r = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, schoolChildren: 2, educationSchool: 6000000 });
  assert.strictEqual(r.education.base, 6000000);
  assert.strictEqual(r.credits.education, 900000);
  assert.strictEqual(r.education.legacySplit, true, '자녀 수로 나눠 배분한 예전 입력');

  const one = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, schoolChildren: 1, educationSchool: 3000000 });
  assert.strictEqual(one.credits.education, 450000);
});

test('교육비가 0원이면 공제도 0원', () => {
  const r = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, educationChildren: [0, 0] });
  assert.strictEqual(r.credits.education, 0);
  assert.strictEqual(r.credits.total >= 0, true);
});

test('교육비 공제가 세액공제 합계와 결정세액에 반영된다', () => {
  const none = yearEndTax({ grossSalary: 50000000, prepaidTax: 0 });
  const edu = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, educationChildren: [5000000, 1000000] });
  assert.strictEqual(edu.credits.total - none.credits.total >= 600000, true, '세액공제 합계에 60만원 반영');
  assert.ok(edu.determinedTax <= none.determinedTax);
  assert.strictEqual(edu.refund - none.refund >= 600000, true, '환급액도 60만원 이상 늘어난다');
});

/* ------------------------------------------------------------------
 * ⑥ 고향사랑기부금 세액공제 (조세특례제한법 제58조, 2026년 1월 1일 이후 기부분)
 *  10만원 이하 100/110, 10만원 초과 20만원 이하 40%, 20만원 초과 2,000만원 이하 15%
 *  (특별재난지역 30%). 지방소득세 10%를 더하면 100%/44%/16.5%.
 * ------------------------------------------------------------------ */
group('⑥ 고향사랑기부금 세액공제 (조특법 제58조)');

const hometownCredit = LifeCalc.hometownDonationCredit;

test('제보 사례: 10만원 기부 → 일반 기부금 15,000원이 아니라 90,909원', () => {
  const general = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, donation: 100000 });
  const hometown = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, hometownDonation: 100000 });
  assert.strictEqual(general.credits.donation, 15000, '일반 기부금 15%');
  assert.strictEqual(hometown.credits.hometown, 90909, '10만원 × 100/110');
  assert.strictEqual(hometown.credits.donation, 0, '전용 칸 입력은 일반 기부금 공제에 잡히지 않는다');
});

test('10만원 이하는 지방소득세까지 합하면 기부액 전액', () => {
  [10000, 50000, 100000].forEach((amount) => {
    const h = hometownCredit(amount);
    assert.strictEqual(Math.round(h.creditWithLocal), amount, amount + '원 기부 → 전액');
  });
});

test('10만원 초과 20만원 이하 40% (20만원 → 130,909원, 지방세 포함 144,000원)', () => {
  const h = hometownCredit(200000);
  assert.strictEqual(h.first.credit, 100000 * (100 / 110));
  assert.strictEqual(h.second.amount, 100000);
  assert.strictEqual(h.second.credit, 40000);
  assert.strictEqual(Math.round(h.credit), 130909);
  assert.strictEqual(Math.round(h.creditWithLocal), 144000);
});

test('구간별 공제액: 5만·12만·15만·30만원 (원 미만 반올림)', () => {
  assert.strictEqual(Math.round(hometownCredit(50000).credit), 45455, '50,000 × 100/110 = 45,454.5…');
  assert.strictEqual(Math.round(hometownCredit(120000).credit), 98909);
  assert.strictEqual(Math.round(hometownCredit(150000).credit), 110909);
  assert.strictEqual(Math.round(hometownCredit(300000).credit), 145909);
});

test('20만원 초과는 15%, 100만원 → 250,909원 (지방세 포함 276,000원)', () => {
  const h = hometownCredit(1000000);
  assert.strictEqual(h.third.amount, 800000);
  assert.strictEqual(h.third.rate, 0.15);
  assert.strictEqual(Math.round(h.credit), 250909);
  assert.strictEqual(Math.round(h.creditWithLocal), 276000);
});

test('특별재난지역은 20만원 초과분 30% (100만원 → 370,909원, 지방세 포함 408,000원)', () => {
  const h = hometownCredit({ amount: 1000000, disaster: true });
  assert.strictEqual(h.third.rate, 0.3);
  assert.strictEqual(Math.round(h.credit), 370909);
  assert.strictEqual(Math.round(h.creditWithLocal), 408000);
  const normal = hometownCredit({ amount: 1000000, disaster: false });
  assert.strictEqual(Math.round(normal.credit), 250909, '특별재난지역이 아니면 15%');
});

test('1인당 연간 2,000만원까지만 공제 (2,500만원 → 상한 초과분 제외)', () => {
  const cap = hometownCredit(20000000);
  const over = hometownCredit(25000000);
  assert.strictEqual(Math.round(cap.credit), 3100909);
  assert.strictEqual(Math.round(over.credit), Math.round(cap.credit), '2,000만원 초과분은 공제 없음');
  assert.strictEqual(over.overLimit, 5000000);
});

test('고향사랑기부금과 일반 기부금은 따로 더해진다', () => {
  const only = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, donation: 3000000 });
  const both = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, donation: 3000000, hometownDonation: 200000 });
  assert.strictEqual(only.credits.donation, 450000);
  assert.strictEqual(both.credits.donation, 450000, '일반 기부금 공제는 그대로');
  assert.strictEqual(both.credits.hometown, 130909);
  assert.strictEqual(both.credits.total - only.credits.total >= 130909, true, '세액공제 합계에 반영');
});

test('고향사랑기부금 공제가 결정세액·환급액에 반영된다', () => {
  const none = yearEndTax({ grossSalary: 50000000, prepaidTax: '3,000,000' });
  const some = yearEndTax({ grossSalary: 50000000, prepaidTax: '3,000,000', hometownDonation: 1000000 });
  assert.strictEqual(some.determinedTax, none.determinedTax - 250909);
  assert.strictEqual(some.refund, none.refund + 250909);
  assert.strictEqual(some.refundWithLocal - none.refundWithLocal, 276000, '지방소득세 10%까지 함께 늘어난다');
});

test('입력이 없거나 0원이면 공제 0원 (기존 계산 결과 유지)', () => {
  const r = yearEndTax({ grossSalary: 50000000, prepaidTax: 0, hometownDonation: 0 });
  assert.strictEqual(r.credits.hometown, 0);
  assert.strictEqual(r.hometown.amount, 0);
  const legacy = yearEndTax({ grossSalary: 50000000, prepaidTax: 0 });
  assert.strictEqual(legacy.credits.hometown, 0);
});

/* ------------------------------------------------------------------
 * ⑦ 결정세액 0원과 기납부세액·환급액 (FAQ 오류 수정 근거)
 *  결정세액이 0원이면 미리 낸 소득세 전액을 돌려받는다.
 *  세액공제는 산출세액을 한도로 하므로 결정세액이 음수가 되지 않는다.
 * ------------------------------------------------------------------ */
group('⑦ 결정세액 0원이면 기납부세액을 돌려받는다');

test('기납부 20만원·결정세액 0원 → 소득세 200,000원, 지방세 포함 220,000원 환급', () => {
  const r = yearEndTax({
    grossSalary: 30000000,
    prepaidTax: 200000,
    pensionSavings: 9000000,
    dependents: 3,
    childrenTaxCredit: 2,
    insurancePremium: 1000000,
    medical: 3000000,
    hometownDonation: 1000000
  });
  assert.strictEqual(r.determinedTax, 0);
  assert.strictEqual(r.prepaid, 200000);
  assert.strictEqual(r.refund, 200000, '결정세액이 0원이므로 기납부세액 전액');
  assert.strictEqual(r.refundWithLocal, 220000, '지방소득세 10% 포함');
});

test('기납부가 0원이면 결정세액 0원일 때 환급도 0원', () => {
  const r = yearEndTax({
    grossSalary: 30000000,
    prepaidTax: 0,
    pensionSavings: 9000000,
    dependents: 3,
    childrenTaxCredit: 2,
    insurancePremium: 1000000,
    medical: 3000000,
    hometownDonation: 1000000
  });
  assert.strictEqual(r.determinedTax, 0);
  assert.strictEqual(r.refund, 0);
  assert.strictEqual(r.refundWithLocal, 0);
});

test('공제가 산출세액을 넘어도 결정세액은 음수가 되지 않는다', () => {
  const r = yearEndTax({ grossSalary: 30000000, prepaidTax: 0, pensionSavings: 9000000, hometownDonation: 2000000 });
  assert.strictEqual(r.determinedTax, 0);
  assert.ok(r.credits.total >= r.calculatedTax, '공제 합계가 산출세액보다 크다');
  assert.strictEqual(r.refund, 0);
});

/* ------------------------------------------------------------------ *
 * ⑧ 국민연금 소득공제 — 기준소득월액 상·하한이 7월 1일에 바뀐다
 *   근거: 소득세법 제51조제1항제1호(근로자 부담분 소득공제)
 *         국민연금공단 기준소득월액 상·하한 고시
 *           2025.7.1.~2026.6.30. 하한 40만 / 상한 637만
 *           2026.7.1.~2027.6.30. 하한 41만 / 상한 659만
 *   보험료율은 2026년 1월 1일부터 총 9.5%(근로자 4.75%)로 한 해 내내 같다.
 *   ⇒ 2026년 귀속은 1~6월과 7~12월을 나눠 계산해야 한다.
 * ------------------------------------------------------------------ */
group('⑧ 국민연금 소득공제 (상반기 637만 · 하반기 659만)')

const nationalPensionDeduction = LifeCalc.nationalPensionDeduction;

test('연봉 1억: 1~6월 302,575원 + 7~12월 313,025원 = 3,693,600원', () => {
  const p = nationalPensionDeduction(100000000);
  assert.strictEqual(p.halves[0].base, 6370000, '1~6월 기준소득월액 상한 637만원');
  assert.strictEqual(p.halves[0].amount, 1815450, '637만 × 4.75% × 6개월');
  assert.strictEqual(p.halves[1].base, 6590000, '7~12월 기준소득월액 상한 659만원');
  assert.strictEqual(p.halves[1].amount, 1878150, '659만 × 4.75% × 6개월');
  assert.strictEqual(Math.round(p.total), 3693600);
});

test('연봉 1억: 올해 상한(659만)을 1년 내내 쓰면 62,700원 과다', () => {
  const p = nationalPensionDeduction(100000000);
  const wrong = 6590000 * 0.0475 * 12;
  assert.strictEqual(Math.round(wrong - p.total), 62700, '(659만−637만) × 4.75% × 6개월');
});

test('연봉 1억의 소득공제 합계에 국민연금 3,693,600원이 들어간다', () => {
  const r = yearEndTax({ grossSalary: 100000000 });
  assert.strictEqual(r.incomeDeduction.nationalPension, 3693600);
  assert.strictEqual(r.incomeDeduction.pension.halves[0].base, 6370000);
  assert.strictEqual(r.incomeDeduction.pension.halves[1].base, 6590000);
});

test('연봉 8,000만도 상한에 걸려 연봉 1억과 같은 국민연금 공제', () => {
  assert.strictEqual(Math.round(nationalPensionDeduction(80000000).total), 3693600);
});

test('연봉 5,000만은 상한에 걸리지 않아 두 구간이 같다 (4,166,667 × 4.75% × 12)', () => {
  const p = nationalPensionDeduction(50000000);
  assert.strictEqual(p.halves[0].base, 4166667);
  assert.strictEqual(p.halves[1].base, 4166667);
  assert.strictEqual(Math.round(p.total), 2375000);
});

test('연봉 400만: 하한도 7월에 오른다 (40만 → 41만)', () => {
  const p = nationalPensionDeduction(4000000);
  assert.strictEqual(p.halves[0].base, 400000, '1~6월 하한 40만원');
  assert.strictEqual(p.halves[1].base, 410000, '7~12월 하한 41만원');
  assert.strictEqual(Math.round(p.total), 230850, '114,000 + 116,850');
});

test('소득 0원이면 하한을 적용하지 않는다', () => {
  assert.strictEqual(nationalPensionDeduction(0).total, 0);
});

/* ------------------------------------------------------------------ */
console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '개 통과, ' + failed + '개 실패');
if (failed > 0) {
  failures.forEach((f) => console.log('  · ' + f.name + ': ' + f.message));
  process.exit(1);
}
