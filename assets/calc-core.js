/*!
 * 생활 계산소 - 계산 엔진 (calc-core.js)
 * 순수 함수만 담당합니다. DOM을 건드리지 않으므로 브라우저와 Node 테스트에서 그대로 실행됩니다.
 *
 * 기준: 2026년 확정 법령·고시 (2026년 11월 확인)
 *  - 최저임금 시급 10,320원 / 월 209시간 2,156,880원
 *  - 구직급여 상한 68,100원, 하한 66,048원 (2026.1.1 이후 이직, 1일 8시간)
 *  - 국민연금 4.75%(2026.1~, 총 9.5%), 건강보험 3.595%, 장기요양 건보료의 13.14%, 고용보험 0.9%
 *    기준소득월액 상·하한은 매년 7월 1일에 바뀐다(2025.7.~2026.6. 40만~637만, 2026.7.~2027.6. 41만~659만)
 *  - 소득세율 6~45%, 근로소득공제·인적공제·근로소득세액공제·자녀세액공제
 *  - 신용카드 등 소득공제: 총급여 25% 초과분, 신용 15%·체크/현금 30%·전통시장/대중교통 40%·문화체육 30%
 *    기본한도 300만원(총급여 7,000만원 초과 250만원)에 기본공제대상 자녀·손자녀(만 20세 이하) 1명당
 *    50만원(초과 구간 25만원)씩 최대 2명분 가산, 전통시장·대중교통(+문화체육) 추가한도 300만원/200만원
 *  - 교육비 세액공제(소득세법 제59조의4 제3항): 취학 전·초·중·고 1명당 연 300만원, 대학생 1명당 연 900만원,
 *    납입액의 15%. 한도는 사람별이므로 자녀별 금액을 받아 각각 적용한다(합계에 한도를 곱하지 않는다).
 *  - 연금계좌 세액공제(소득세법 제59조의3): 연금저축 600만원 + IRP 합산 900만원 한도, 15%/12%
 *  - 고향사랑기부금 세액공제(조세특례제한법 제58조, 2026년 1월 1일 이후 기부분):
 *    10만원 이하 100/110, 10만원 초과 20만원 이하 40%, 20만원 초과 2,000만원 이하 15%
 *    (특별재난지역 30%). 지방소득세 10%를 더하면 100%/44%/16.5%. 상한 2,000만원.
 *  - 의료비 세액공제(소득세법 제59조의4 제2항): 일반 15%(연 700만원 한도), 본인·65세 이상·장애인 15%,
 *    미숙아·선천성이상아 20%, 난임시술비 30%. 총급여 3% 문턱은 일반 의료비부터 차감
 *  - 원천징수액(기납부세액): 빈칸일 때만 추정, 0을 넣으면 0원으로 계산
 *  - 자동차세(지방세법 제127조·제128조·제150조·제151조, 시행령 제122조): 비영업용 승용 cc당
 *    80원(1,000cc 이하)·140원(1,600cc 이하)·200원(1,600cc 초과), 차령 3년차부터 5%씩 최대 50%,
 *    비영업용 승용에만 지방교육세 30%, 전기·수소 승용은 연 10만원 정액
 */
(function (global) {
  'use strict';

  var YEAR = 2026;

  var RATES = {
    minimumWage: 10320,
    monthlyHours: 209,
    // minBase·maxBase는 2026년 7월~12월 값이다. 한 해 안에서 7월 1일에 바뀌므로
    // 연 단위 계산은 아래 PENSION_BASE의 두 구간을 나눠 쓴다.
    pension: { employee: 0.0475, minBase: 410000, maxBase: 6590000 },
    health: { employee: 0.03595 },
    ltc: { ofHealth: 0.1314 },
    employment: { employee: 0.009 },
    localTaxRate: 0.1
  };

  // 2026년 종합소득세율 (소득세법 제55조)
  var TAX_BRACKETS = [
    { limit: 14000000, rate: 0.06, deduction: 0 },
    { limit: 50000000, rate: 0.15, deduction: 1260000 },
    { limit: 88000000, rate: 0.24, deduction: 5760000 },
    { limit: 150000000, rate: 0.35, deduction: 15440000 },
    { limit: 300000000, rate: 0.38, deduction: 19940000 },
    { limit: 500000000, rate: 0.4, deduction: 25940000 },
    { limit: 1000000000, rate: 0.42, deduction: 35940000 },
    { limit: Infinity, rate: 0.45, deduction: 65940000 }
  ];

  // 국민연금 기준소득월액 상·하한 (국민연금공단 고시, 매년 7월 1일부터 다음 해 6월 30일까지 적용)
  //  2026년 귀속 연말정산은 같은 해 7월 1일에 상한이 바뀌므로 상반기·하반기를 나눠 계산해야 한다.
  var PENSION_BASE = [
    { fromMonth: 1, toMonth: 6, min: 400000, max: 6370000, period: '2025.7.~2026.6.' },
    { fromMonth: 7, toMonth: 12, min: 410000, max: 6590000, period: '2026.7.~2027.6.' }
  ];

  var UNEMPLOYMENT = {
    dailyCap: 68100,
    minHourlyWage: 10320,
    ratio: 0.6,
    floorRatio: 0.8,
    // 1일 소정근로시간은 근로기준법 제50조의 법정근로시간(1일 8시간)을 넘을 수 없다.
    maxDailyHours: 8
  };

  var CARD = {
    thresholdRate: 0.25,
    credit: 0.15,
    debit: 0.3,
    market: 0.4,
    transit: 0.4,
    culture: 0.3,
    cultureSalaryLimit: 70000000,
    baseLimits: {
      low: [3000000, 3500000, 4000000], // 총급여 7,000만 이하: 자녀 0·1·2명 이상
      high: [2500000, 2750000, 3000000] // 총급여 7,000만 초과
    },
    addLimitLow: 3000000,
    addLimitHigh: 2000000
  };

  /* ---------------------------------------------------------------- *
   * 공통 유틸
   * ---------------------------------------------------------------- */

  function toNumber(value) {
    if (typeof value === 'number') return isFinite(value) ? value : 0;
    if (value === null || value === undefined || value === '') return 0;
    var n = Number(String(value).replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? n : 0;
  }

  // 사용자가 아무것도 넣지 않은 상태("", null, undefined, 공백)와
  // 직접 넣은 0을 구별해야 하는 입력란에서 쓴다.
  function isBlank(value) {
    if (value === null || value === undefined) return true;
    if (typeof value === 'string') return value.replace(/\s/g, '') === '';
    return false;
  }

  // 빈칸이면 null, 값이 있으면 숫자(0 포함)를 돌려준다.
  function optionalNumber(value) {
    if (isBlank(value)) return null;
    return toNumber(value);
  }

  function floor10(value) {
    return Math.floor(value / 10 + 1e-7) * 10;
  }

  function clamp(value, lo, hi) {
    return Math.min(Math.max(value, lo), hi);
  }

  function round(value) {
    return Math.round(value + 1e-7);
  }

  /* ---------------------------------------------------------------- *
   * 1. 신용카드 등 사용금액 소득공제 (조세특례제한법 제126조의2)
   * ---------------------------------------------------------------- */

  function cardDeduction(opts) {
    var o = opts || {};
    var gross = Math.max(0, toNumber(o.grossSalary));
    // 한도 상향 대상은 기본공제대상 자녀·손자녀 등(만 20세 이하, 시행령 제121조의2 제18항).
    // childrenUnder18은 2026년 개정 전 이름이라 계속 받아 준다.
    var childrenInput = o.children !== undefined && o.children !== null && o.children !== '' ? o.children : o.childrenUnder18;
    var children = Math.max(0, Math.floor(toNumber(childrenInput)));
    var credit = Math.max(0, toNumber(o.credit));
    var debit = Math.max(0, toNumber(o.debit));
    var cash = Math.max(0, toNumber(o.cash));
    var market = Math.max(0, toNumber(o.market));
    var transit = Math.max(0, toNumber(o.transit));
    var culture = Math.max(0, toNumber(o.culture));

    var isLow = gross <= CARD.cultureSalaryLimit;
    if (!isLow) culture = 0; // 문화체육 30%는 총급여 7,000만원 이하만

    var total = credit + debit + cash + market + transit + culture;
    var threshold = gross * CARD.thresholdRate;

    // 최저사용금액은 공제율이 낮은 결제수단부터 차감한다(제2항 제6호).
    // 신용 15% → 체크·현금 30% → 문화체육 30% → 전통시장·대중교통 40% 순서이며,
    // 문화체육 사용분은 총급여 7,000만원 이하일 때만 이 30% 묶음에 들어간다.
    var remaining = threshold;
    function consume(amount) {
      var used = Math.min(amount, remaining);
      remaining -= used;
      return amount - used;
    }
    var cCredit = consume(credit);
    var cDebit = consume(debit);
    var cCash = consume(cash);
    var cCulture = consume(culture);
    var cMarket = consume(market);
    var cTransit = consume(transit);

    var baseAmount = cCredit * CARD.credit + (cDebit + cCash) * CARD.debit;
    var addAmount = cMarket * CARD.market + cTransit * CARD.transit + cCulture * CARD.culture;

    var tier = children >= 2 ? 2 : children;
    var baseLimit = (isLow ? CARD.baseLimits.low : CARD.baseLimits.high)[tier];
    var addLimit = isLow ? CARD.addLimitLow : CARD.addLimitHigh;

    // 제10항 기본한도는 신용·체크·시장·교통·문화를 합친 공제금액 전체에 씌우고,
    // 한도를 넘는 금액은 제11항에 따라 시장·교통(7,000만원 이하는 문화체육 포함) 공제액 범위에서
    // 추가한도까지 더 인정한다.
    var rawTotal = baseAmount + addAmount;
    var baseApplied = Math.min(rawTotal, baseLimit);
    var excess = Math.max(0, rawTotal - baseLimit);
    var addApplied = Math.min(excess, addAmount, addLimit);

    return {
      gross: gross,
      totalUsage: total,
      threshold: threshold,
      overThreshold: Math.max(0, total - threshold),
      children: children,
      childrenUnder18: children,
      baseLimit: baseLimit,
      addLimit: addLimit,
      baseAmount: baseAmount,
      addAmount: addAmount,
      rawTotal: rawTotal,
      baseApplied: baseApplied,
      excess: excess,
      addApplied: addApplied,
      deduction: baseApplied + addApplied,
      creditEligible: isLow
    };
  }

  /* ---------------------------------------------------------------- *
   * 2. 근로소득공제·세율·세액공제 기본 (소득세법)
   * ---------------------------------------------------------------- */

  function workIncomeDeduction(grossAnnual) {
    var g = Math.max(0, grossAnnual);
    if (g <= 5000000) return g * 0.7;
    if (g <= 15000000) return 3500000 + (g - 5000000) * 0.4;
    if (g <= 45000000) return 7500000 + (g - 15000000) * 0.15;
    if (g <= 100000000) return 12000000 + (g - 45000000) * 0.05;
    return Math.min(14750000 + (g - 100000000) * 0.02, 20000000);
  }

  function progressiveTax(taxBase) {
    var base = Math.max(0, taxBase);
    for (var i = 0; i < TAX_BRACKETS.length; i++) {
      if (base <= TAX_BRACKETS[i].limit) {
        return Math.max(0, base * TAX_BRACKETS[i].rate - TAX_BRACKETS[i].deduction);
      }
    }
    return 0;
  }

  function workTaxCreditLimit(grossAnnual) {
    var g = grossAnnual;
    if (g <= 33000000) return 740000;
    if (g <= 70000000) return Math.max(660000, 740000 - (g - 33000000) * 0.008);
    if (g <= 120000000) return Math.max(500000, 660000 - (g - 70000000) * 0.5);
    return Math.max(200000, 500000 - (g - 120000000) * 0.5);
  }

  function workTaxCredit(calculatedTax, grossAnnual) {
    if (calculatedTax <= 0) return 0;
    var raw =
      calculatedTax <= 1300000 ? calculatedTax * 0.55 : 715000 + (calculatedTax - 1300000) * 0.3;
    return Math.max(0, Math.min(raw, workTaxCreditLimit(grossAnnual)));
  }

  function childTaxCredit(children) {
    var n = Math.max(0, Math.floor(toNumber(children)));
    if (n <= 0) return 0;
    if (n === 1) return 250000;
    if (n === 2) return 550000;
    return 550000 + (n - 2) * 400000;
  }

  /* ---------------------------------------------------------------- *
   * 3. 연말정산 (2026년 귀속) - 소득공제·세액공제·환급액 추정
   * ---------------------------------------------------------------- */

  var TAX = {
    personalDeduction: 1500000,
    medicalThresholdRate: 0.03,
    medicalGeneralLimit: 7000000,
    medicalRate: 0.15,
    medicalGeneralRate: 0.15,
    medicalSelfRate: 0.15, // 본인·65세 이상·장애인
    medicalPrematureRate: 0.2, // 미숙아·선천성이상아
    medicalInfertilityRate: 0.3, // 난임시술비
    educationSchoolLimit: 3000000,
    educationCollegeLimit: 9000000,
    educationRate: 0.15,
    insuranceLimit: 1000000,
    // 고향사랑기부금(조세특례제한법 제58조)은 일반 기부금과 계산식이 달라 따로 둔다.
    hometownAnnualLimit: 20000000,
    hometownFirstLimit: 100000,
    hometownFirstRate: 100 / 110,
    hometownSecondLimit: 200000,
    hometownSecondRate: 0.4,
    hometownThirdRate: 0.15,
    hometownThirdRateDisaster: 0.3,
    insuranceRate: 0.12,
    pensionLimit: 9000000,
    pensionSavingsLimit: 6000000,
    pensionRateLow: 0.15,
    pensionSalaryLimit: 55000000,
    pensionRateHigh: 0.12,
    rentLimit: 10000000,
    rentSalaryLimit: 80000000,
    rentRateLow: 0.17,
    rentRateHigh: 0.15,
    donationThreshold: 10000000,
    donationRate: 0.15,
    donationRateHigh: 0.3,
    standardCredit: 130000
  };

  /*
   * 교육비 세액공제 (소득세법 제59조의4 제3항, 국세청 연말정산 안내)
   *  취학 전 아동·초·중·고등학생 1명당 연 300만원, 대학생 1명당 연 900만원까지 15%
   *  (대학원생은 공제 대상 아님, 본인 교육비는 한도 없음)
   *
   * 한도는 '사람별'이다. 자녀 한 명이 한도를 넘겨 써도 그 초과분을 다른 자녀의
   * 남은 한도로 옮길 수 없으므로, 자녀별 금액을 받아 각각 잘라야 한다.
   * 합계 600만원에 "1명당 300만원 × 2명 = 600만원"처럼 한도를 곱하면
   * 500만원·100만원인 경우에도 90만원이 나와 30만원을 더 돌려주는 것으로 계산된다.
   *
   * 입력 키 (권장)
   *  educationChildren: [5000000, 1000000]                     // 전부 취학 전·초·중·고
   *  educationChildren: [{ type: 'college', paid: 12000000 }]  // type: preschool|school|college
   *
   * 예전 키(합계만 넘기던 호출)는 그대로 동작한다.
   *  educationSchool + schoolChildren, educationCollege + collegeChildren
   *  → 합계를 자녀 수로 균등 배분해 1명당 한도를 적용한다. 자녀 수가 0명이면 0원.
   */
  function educationLimit(type) {
    return String(type || '').toLowerCase() === 'college' ? TAX.educationCollegeLimit : TAX.educationSchoolLimit;
  }

  function educationExpense(opts) {
    var o = opts || {};
    var people = [];
    var legacySplit = false;
    var blockedByNoChild = false;

    function add(type, paid) {
      var amount = Math.max(0, toNumber(paid));
      var limit = educationLimit(type);
      var applied = Math.min(amount, limit);
      people.push({
        type: String(type || 'school').toLowerCase(),
        paid: amount,
        limit: limit,
        applied: applied,
        capped: amount > applied,
        credit: applied * TAX.educationRate
      });
    }

    function addGroup(type, value, count) {
      var n = Math.max(0, Math.floor(toNumber(count)));
      if (Array.isArray(value)) {
        value.forEach(function (v) {
          add(type, v);
        });
        return;
      }
      var paid = Math.max(0, toNumber(value));
      if (paid <= 0) return;
      // 자녀 수가 0명이면 교육비를 넣어도 공제하지 않는다.
      if (n <= 0) {
        blockedByNoChild = true;
        return;
      }
      if (n === 1) {
        add(type, paid);
        return;
      }
      // 합계만 넘어온 예전 입력: 자녀 수로 나눠 1명당 한도를 적용한다.
      legacySplit = true;
      for (var i = 0; i < n; i++) add(type, paid / n);
    }

    if (Array.isArray(o.educationChildren)) {
      o.educationChildren.forEach(function (item) {
        if (item && typeof item === 'object') {
          var t = item.type || item.school || 'school';
          add(t, item.paid !== undefined ? item.paid : item.amount);
        } else {
          add('school', item);
        }
      });
    } else {
      addGroup('school', o.educationSchool, o.schoolChildren);
      addGroup('college', o.educationCollege, o.collegeChildren);
    }

    var paidTotal = 0;
    var base = 0;
    var credit = 0;
    var capped = false;
    people.forEach(function (p) {
      paidTotal += p.paid;
      base += p.applied;
      credit += p.credit;
      if (p.capped) capped = true;
    });

    return {
      rate: TAX.educationRate,
      childCount: people.length,
      people: people,
      paid: paidTotal,
      base: base,
      credit: credit,
      capped: capped,
      legacySplit: legacySplit,
      blockedByNoChild: blockedByNoChild
    };
  }

  /*
   * 의료비 세액공제 (소득세법 제59조의4 제2항)
   *  제1호 일반 의료비        15%, 연 700만원 한도
   *  제2호 본인·65세 이상·장애인 15%, 한도 없음
   *  제3호 미숙아·선천성이상아   20%, 한도 없음
   *  제4호 난임시술비          30%, 한도 없음
   *
   * 최저사용금액(총급여 3%)은 공제율이 낮고 한도가 있는 항목부터 차감한다.
   * 일반 → 본인·65세 이상·장애인 → 미숙아·선천성이상아 → 난임시술비 순서이며,
   * 일반 의료비가 700만원을 넘더라도 문턱은 일반 의료비에서 먼저 빠지므로
   * 한도 없는 항목의 공제액이 줄지 않는다.
   *
   * 입력 키: medical(일반, 예전 이름 그대로), medicalSelf, medicalPremature,
   *          medicalInfertility. medical만 넘기던 예전 호출도 같은 결과가 나온다.
   */
  function medicalCredit(opts, grossAnnual) {
    var o = opts || {};
    var gross = Math.max(0, toNumber(grossAnnual));
    var threshold = gross * TAX.medicalThresholdRate;

    var buckets = [
      { key: 'general', paid: Math.max(0, toNumber(o.medical)), rate: TAX.medicalGeneralRate, cap: TAX.medicalGeneralLimit },
      { key: 'self', paid: Math.max(0, toNumber(o.medicalSelf)), rate: TAX.medicalSelfRate, cap: Infinity },
      { key: 'premature', paid: Math.max(0, toNumber(o.medicalPremature)), rate: TAX.medicalPrematureRate, cap: Infinity },
      { key: 'infertility', paid: Math.max(0, toNumber(o.medicalInfertility)), rate: TAX.medicalInfertilityRate, cap: Infinity }
    ];

    var remaining = threshold;
    var paidTotal = 0;
    var creditTotal = 0;
    var detail = {};
    buckets.forEach(function (b) {
      var consumed = Math.min(b.paid, remaining);
      remaining -= consumed;
      var overThreshold = b.paid - consumed;
      var applied = Math.min(overThreshold, b.cap);
      var credit = applied * b.rate;
      paidTotal += b.paid;
      creditTotal += credit;
      detail[b.key] = {
        paid: b.paid,
        thresholdUsed: consumed,
        overThreshold: overThreshold,
        applied: applied,
        capped: overThreshold > applied,
        rate: b.rate,
        cap: b.cap === Infinity ? null : b.cap,
        credit: credit
      };
    });

    return {
      gross: gross,
      paid: paidTotal,
      threshold: threshold,
      thresholdRemaining: remaining,
      general: detail.general,
      self: detail.self,
      premature: detail.premature,
      infertility: detail.infertility,
      credit: creditTotal
    };
  }

  /*
   * 고향사랑기부금 세액공제 (조세특례제한법 제58조, 2026년 1월 1일 이후 기부분)
   *  1호  10만원 이하            : 기부금 × 100/110
   *  2호  10만원 초과 20만원 이하  : 10만원 × 100/110 + (기부금 − 10만원) × 40%
   *  3호  20만원 초과 2,000만원 이하: 위 10만원·10만원분 + (기부금 − 20만원) × 15%
   *       (특별재난지역 선포일부터 3개월 내 기부는 그 구간 30%, 시행령 제53조의2)
   *
   *  여기서 나오는 금액은 모두 '소득세' 세액공제액이다. 소득세가 줄면 그 10%인
   *  지방소득세도 함께 줄어들므로(지방세특례제한법 제167조의2), 10만원 이하는
   *  지방세를 더하면 100%, 40% 구간은 44%, 15% 구간은 16.5%가 된다.
   *  이 계산기는 환급액을 지방소득세까지 곱해 보여 주므로(refundWithLocal),
   *  여기서는 소득세분만 계산하고 creditWithLocal에 참고값을 담는다.
   *
   *  같은 칸에 일반 기부금(소득세법 제59조의4 제4항, 15%/30%)으로 넣으면
   *  10만원짜리 기부가 1만 5,000원으로 계산된다. 그래서 입력칸을 따로 받는다.
   *  공제는 그해 종합소득산출세액을 한도로 하고(제58조 제2항), 한도를 넘는
   *  기부금은 일반 기부금으로 다시 공제받을 수 없다(같은 조 제3항).
   */
  function hometownDonationCredit(opts) {
    var o = opts && typeof opts === 'object' ? opts : { amount: opts };
    var amount = Math.max(0, toNumber(o.amount));
    var disaster = !!o.disaster;
    var eligible = Math.min(amount, TAX.hometownAnnualLimit);
    var first = Math.min(eligible, TAX.hometownFirstLimit);
    var second = Math.max(0, Math.min(eligible, TAX.hometownSecondLimit) - TAX.hometownFirstLimit);
    var third = Math.max(0, eligible - TAX.hometownSecondLimit);
    var thirdRate = disaster ? TAX.hometownThirdRateDisaster : TAX.hometownThirdRate;

    var creditFirst = first * TAX.hometownFirstRate;
    var creditSecond = second * TAX.hometownSecondRate;
    var creditThird = third * thirdRate;
    var credit = creditFirst + creditSecond + creditThird;

    return {
      amount: amount,
      eligible: eligible,
      overLimit: amount - eligible,
      disaster: disaster,
      first: { amount: first, rate: TAX.hometownFirstRate, credit: creditFirst },
      second: { amount: second, rate: TAX.hometownSecondRate, credit: creditSecond },
      third: { amount: third, rate: thirdRate, credit: creditThird },
      credit: credit,
      creditWithLocal: credit * (1 + RATES.localTaxRate)
    };
  }

  /*
   * 국민연금 소득공제(근로자 부담분) 추정 — 소득세법 제51조제1항제1호
   *   연금보험료 가운데 근로자가 부담한 금액을 소득공제한다(사용자 부담분 제외).
   *   기준소득월액 상·하한은 7월 1일에 바뀌므로 1~6월과 7~12월을 나눠 더한다.
   *   2026년 귀속: 1~6월 40만~637만원(2025.7. 고시), 7~12월 41만~659만원(2026.7. 고시).
   *   보험료율은 2026년 1월 1일부터 연 9.5%, 근로자 부담 4.75%로 한 해 내내 같다.
   *   올해 상한(659만원)을 1~6월에도 쓰면 고소득자의 소득공제가 실제보다 커진다.
   */
  function nationalPensionDeduction(grossSalary) {
    var gross = Math.max(0, toNumber(grossSalary));
    var monthly = gross / 12;
    var halves = [];
    var total = 0;
    for (var i = 0; i < PENSION_BASE.length; i++) {
      var p = PENSION_BASE[i];
      var monthCount = p.toMonth - p.fromMonth + 1;
      // 소득이 없으면 하한액을 적용하지 않는다(보험료 자체가 없다).
      var base = monthly > 0 ? clamp(monthly, p.min, p.max) : 0;
      var amount = base * RATES.pension.employee * monthCount;
      total += amount;
      halves.push({
        months: p.fromMonth + '~' + p.toMonth + '월',
        period: p.period,
        min: p.min,
        max: p.max,
        monthCount: monthCount,
        base: Math.round(base),
        amount: Math.round(amount)
      });
    }
    return {
      rate: RATES.pension.employee,
      monthly: Math.round(monthly),
      total: total,
      halves: halves
    };
  }

  function yearEndTax(opts) {
    var o = opts || {};
    var gross = Math.max(0, toNumber(o.grossSalary));
    var dependents = Math.max(0, Math.floor(toNumber(o.dependents)));
    var children9 = Math.max(0, Math.floor(toNumber(o.childrenTaxCredit)));

    var card = cardDeduction(o);

    // 소득공제
    var earnedDeduction = workIncomeDeduction(gross);
    var personal = TAX.personalDeduction * (1 + dependents);
    // 국민연금은 7월 1일에 기준소득월액 상·하한이 바뀌므로 상반기·하반기를 나눠 계산한다.
    var pension = nationalPensionDeduction(gross);
    var nationalPension = Math.max(0, pension.total);
    // 근로자 부담 건강보험 + 장기요양 + 고용보험 (소득 기준 추정)
    var socialInsurance =
      gross * (RATES.health.employee + RATES.health.employee * RATES.ltc.ofHealth + RATES.employment.employee);

    var incomeDeduction = earnedDeduction + personal + nationalPension + socialInsurance + card.deduction;
    var taxBase = Math.max(0, gross - incomeDeduction);
    var calculatedTax = progressiveTax(taxBase);

    // 세액공제 (특별세액공제)
    // 소득세법 제59조의3 제1항 단서: 연금저축계좌 납입액은 600만원까지만 인정하고,
    // 연금저축 600만원 이내 금액과 퇴직연금계좌(IRP) 납입액을 합해 900만원을 넘으면 그 초과분은 인정하지 않는다.
    var pensionPaid;
    if (!isBlank(o.pensionSavings) || !isBlank(o.irp)) {
      var savingsApplied = Math.min(Math.max(0, toNumber(o.pensionSavings)), TAX.pensionSavingsLimit);
      var irpPaid = Math.max(0, toNumber(o.irp));
      pensionPaid = Math.min(savingsApplied + irpPaid, TAX.pensionLimit);
    } else {
      // 예전 단일 입력란(pensionAccount)은 두 계좌를 합친 금액으로 본다.
      pensionPaid = Math.min(Math.max(0, toNumber(o.pensionAccount)), TAX.pensionLimit);
    }
    var pensionRate = gross <= TAX.pensionSalaryLimit ? TAX.pensionRateLow : TAX.pensionRateHigh;
    var pensionCredit = pensionPaid * pensionRate;

    var insuranceCredit = Math.min(Math.max(0, toNumber(o.insurancePremium)), TAX.insuranceLimit) * TAX.insuranceRate;

    var medical = medicalCredit(o, gross);

    // 교육비는 자녀별로 1명당 한도를 적용한다(educationExpense 주석 참고).
    var education = educationExpense(o);
    var educationCredit = education.credit;

    var donation = Math.max(0, toNumber(o.donation));
    var donationCredit =
      Math.min(donation, TAX.donationThreshold) * TAX.donationRate +
      Math.max(0, donation - TAX.donationThreshold) * TAX.donationRateHigh;

    // 고향사랑기부금은 일반 기부금과 공제식이 달라 전용 칸(hometownDonation)으로 받는다.
    var hometown = hometownDonationCredit({ amount: o.hometownDonation, disaster: o.hometownDonationDisaster });
    var hometownCredit = hometown.credit;

    var rent = Math.max(0, toNumber(o.rent));
    var rentCredit = 0;
    var rentApplied = 0;
    if (gross <= TAX.rentSalaryLimit && rent > 0) {
      rentApplied = Math.min(rent, TAX.rentLimit);
      rentCredit = rentApplied * (gross <= TAX.pensionSalaryLimit ? TAX.rentRateLow : TAX.rentRateHigh);
    }

    var specialCreditSum = insuranceCredit + medical.credit + educationCredit + donationCredit + rentCredit;
    var childCredit = childTaxCredit(children9);

    // 고향사랑기부금 공제는 특별세액공제(소득세법 제59조의4)가 아니라 조세특례제한법 제58조에
    // 근거를 두므로, 표준세액공제를 고르는 경우에도 그대로 받는다. 두 시나리오 모두에 넣는다.
    // 시나리오 A: 특별소득공제(건강보험료 등)와 특별세액공제를 모두 받는 경우
    var creditA = specialCreditSum + pensionCredit + childCredit + hometownCredit + workTaxCredit(calculatedTax, gross);
    var decisionA = Math.max(0, calculatedTax - creditA);

    // 시나리오 B: 표준세액공제(13만원)만 받는 경우 (건강보험료 공제·특별세액공제·월세 공제 포기)
    var taxBaseB = Math.max(0, gross - (earnedDeduction + personal + nationalPension + card.deduction));
    var calculatedB = progressiveTax(taxBaseB);
    var creditB = TAX.standardCredit + pensionCredit + childCredit + hometownCredit + workTaxCredit(calculatedB, gross);
    var decisionB = Math.max(0, calculatedB - creditB);

    var useStandard = decisionB < decisionA - 1;
    var determinedTax = useStandard ? decisionB : decisionA;

    // 기납부(원천징수) 추정: 간이세액표 방식을 단순화 (인적공제·국민연금만 반영)
    var withholdingBase = Math.max(0, gross - earnedDeduction - personal - nationalPension);
    var withholdingTax = progressiveTax(withholdingBase);
    var withholdingCredit = workTaxCredit(withholdingTax, gross) + childCredit;
    var estimatedWithheld = Math.max(0, Math.floor(withholdingTax - withholdingCredit));

    // 빈칸일 때만 추정값을 쓰고, 0을 직접 넣었으면 0원으로 계산한다.
    var prepaid = optionalNumber(o.prepaidTax);
    var prepaidIsEstimate = prepaid === null;
    var prepaidApplied = prepaidIsEstimate ? estimatedWithheld : Math.max(0, prepaid);

    var refund = prepaidApplied - determinedTax;
    var refundWithLocal = refund * (1 + RATES.localTaxRate);

    return {
      year: YEAR,
      gross: gross,
      card: card,
      medical: medical,
      education: education,
      hometown: hometown,
      incomeDeduction: {
        earned: Math.round(earnedDeduction),
        personal: personal,
        nationalPension: Math.round(nationalPension),
        pension: pension,
        socialInsurance: Math.round(socialInsurance),
        card: card.deduction,
        total: Math.round(useStandard ? earnedDeduction + personal + nationalPension + card.deduction : incomeDeduction)
      },
      taxBase: Math.round(useStandard ? taxBaseB : taxBase),
      calculatedTax: Math.round(useStandard ? calculatedB : calculatedTax),
      credits: {
        pension: Math.round(pensionCredit),
        pensionBase: Math.round(pensionPaid),
        insurance: Math.round(insuranceCredit),
        medical: Math.round(medical.credit),
        education: Math.round(educationCredit),
        donation: Math.round(donationCredit),
        hometown: Math.round(hometownCredit),
        rent: Math.round(rentCredit),
        rentApplied: Math.round(rentApplied),
        child: childCredit,
        work: Math.round(workTaxCredit(useStandard ? calculatedB : calculatedTax, gross)),
        standard: useStandard ? TAX.standardCredit : 0,
        total: Math.round(useStandard ? creditB : creditA)
      },
      specialCreditSum: Math.round(specialCreditSum),
      usedStandardCredit: useStandard,
      determinedTax: Math.round(determinedTax),
      localTax: Math.round(determinedTax * RATES.localTaxRate),
      determinedTotal: Math.round(determinedTax * (1 + RATES.localTaxRate)),
      prepaid: Math.round(prepaidApplied),
      prepaidIsEstimate: prepaidIsEstimate,
      refund: Math.round(refund),
      refundWithLocal: Math.round(refundWithLocal),
      effectiveRate: gross > 0 ? determinedTax / gross : 0
    };
  }

  /* ---------------------------------------------------------------- *
   * 4. 구직급여(실업급여) - 2026년 이직 기준
   * ---------------------------------------------------------------- */

  function benefitDays(age, insuredYears, disabled) {
    var y = Math.max(0, toNumber(insuredYears));
    var over50 = toNumber(age) >= 50 || !!disabled;
    if (y < 1) return 120;
    if (y < 3) return over50 ? 180 : 150;
    if (y < 5) return over50 ? 210 : 180;
    if (y < 10) return over50 ? 240 : 210;
    return over50 ? 270 : 240;
  }

  function unemployment(opts) {
    var o = opts || {};
    var wage3m = Math.max(0, toNumber(o.wage3m));
    var days = Math.max(1, toNumber(o.periodDays) || 92);
    // 8시간을 넘겨 입력해도 소정근로시간으로는 8시간까지만 인정한다.
    var dailyHours = clamp(toNumber(o.dailyHours) || 8, 1, UNEMPLOYMENT.maxDailyHours);
    var age = toNumber(o.age);
    var insured = toNumber(o.insuredYears);
    var disabled = !!o.disabled;

    var dailyAverage = wage3m / days;
    var raw = dailyAverage * UNEMPLOYMENT.ratio;
    var floor = UNEMPLOYMENT.minHourlyWage * UNEMPLOYMENT.floorRatio * dailyHours;
    var cap = UNEMPLOYMENT.dailyCap;

    var applied = '평균임금의 60%';
    var dailyBenefit = raw;
    if (raw < floor) {
      dailyBenefit = floor;
      applied = '하한액';
    } else if (raw > cap) {
      dailyBenefit = cap;
      applied = '상한액';
    }
    // 어떤 분기에서도 1일 상한액을 넘지 않게 마지막에 한 번 더 자른다.
    if (dailyBenefit > cap) {
      dailyBenefit = cap;
      applied = '상한액';
    }
    dailyBenefit = Math.floor(dailyBenefit);

    var days_ = benefitDays(age, insured, disabled);
    var total = dailyBenefit * days_;

    return {
      dailyAverage: Math.round(dailyAverage),
      rawBenefit: Math.round(raw),
      dailyBenefit: dailyBenefit,
      applied: applied,
      floor: Math.round(floor),
      cap: cap,
      benefitDays: days_,
      total: total,
      monthly: Math.floor(dailyBenefit * 30),
      waitingDays: 7
    };
  }

  /* ---------------------------------------------------------------- *
   * 5. 주휴수당·시급·월급 (근로기준법 제55조, 시행령 제30조)
   * ---------------------------------------------------------------- */

  var WEEKS_PER_MONTH = 365 / 12 / 7; // 4.3452...

  function weeklyHoliday(opts) {
    var o = opts || {};
    var hourly = Math.max(0, toNumber(o.hourlyWage));
    var dailyHours = clamp(toNumber(o.dailyHours) || 8, 1, 24);
    var weeklyDays = clamp(toNumber(o.weeklyDays) || 5, 1, 7);

    var weeklyContractHours = dailyHours * weeklyDays;
    var eligible = weeklyContractHours >= 15;
    var holidayHours = eligible ? Math.min(8, (weeklyContractHours / 40) * 8) : 0;
    var holidayPay = holidayHours * hourly;
    var weeklyPay = weeklyContractHours * hourly;
    // 월 소정근로시간: (주 소정근로 + 주휴) × 4.345주. 급여 실무와 최저임금 고시에 맞춰 시간은 반올림한다(주 40시간 → 209시간).
    var monthlyHoursExact = (weeklyContractHours + holidayHours) * WEEKS_PER_MONTH;
    var monthlyHours = Math.round(monthlyHoursExact);
    var monthlyPay = Math.round(monthlyHours * hourly);
    var annualPay = monthlyPay * 12;

    return {
      hourlyWage: hourly,
      dailyHours: dailyHours,
      weeklyDays: weeklyDays,
      weeklyContractHours: weeklyContractHours,
      eligible: eligible,
      holidayHours: Math.round(holidayHours * 100) / 100,
      holidayPay: Math.round(holidayPay),
      weeklyPay: Math.round(weeklyPay),
      weeklyTotal: Math.round(weeklyPay + holidayPay),
      monthlyHours: monthlyHours,
      monthlyPay: monthlyPay,
      annualPay: annualPay,
      belowMinimum: hourly > 0 && hourly < RATES.minimumWage
    };
  }

  function hourlyFromMonthly(monthlyPay, dailyHours, weeklyDays) {
    var pay = Math.max(0, toNumber(monthlyPay));
    var hours = clamp(toNumber(dailyHours) || 8, 1, 24) * clamp(toNumber(weeklyDays) || 5, 1, 7);
    var holiday = hours >= 15 ? Math.min(8, (hours / 40) * 8) : 0;
    var totalHours = Math.round((hours + holiday) * WEEKS_PER_MONTH);
    return totalHours > 0 ? Math.round(pay / totalHours) : 0;
  }

  /* ---------------------------------------------------------------- *
   * 6. 대출 상환
   * ---------------------------------------------------------------- */

  function loan(opts) {
    var o = opts || {};
    var principal = Math.max(0, toNumber(o.principal));
    var annualRate = Math.max(0, toNumber(o.annualRate)) / 100;
    var months = Math.max(1, Math.floor(toNumber(o.months)));
    var method = o.method || 'equalPayment';

    var r = annualRate / 12;
    var rows = [];
    var totalInterest = 0;
    var monthlyPayment = 0;
    var balance = principal;

    if (method === 'equalPayment') {
      monthlyPayment = r === 0 ? principal / months : (principal * r) / (1 - Math.pow(1 + r, -months));
      for (var i = 1; i <= months; i++) {
        var interest = balance * r;
        var principalPart = monthlyPayment - interest;
        if (i === months) {
          principalPart = balance;
        }
        balance = Math.max(0, balance - principalPart);
        totalInterest += interest;
        rows.push({ month: i, payment: principalPart + interest, principal: principalPart, interest: interest, balance: balance });
      }
    } else if (method === 'equalPrincipal') {
      var principalPartFixed = principal / months;
      for (var j = 1; j <= months; j++) {
        var interest2 = balance * r;
        balance = Math.max(0, balance - principalPartFixed);
        totalInterest += interest2;
        rows.push({ month: j, payment: principalPartFixed + interest2, principal: principalPartFixed, interest: interest2, balance: balance });
      }
      monthlyPayment = rows[0].payment;
    } else {
      // 만기일시상환: 매월 이자만, 만기에 원금
      var interest3 = principal * r;
      monthlyPayment = interest3;
      for (var k = 1; k <= months; k++) {
        var pay = k === months ? interest3 + principal : interest3;
        totalInterest += interest3;
        rows.push({ month: k, payment: pay, principal: k === months ? principal : 0, interest: interest3, balance: k === months ? 0 : principal });
      }
    }

    return {
      principal: principal,
      annualRate: annualRate * 100,
      months: months,
      method: method,
      firstPayment: Math.round(rows[0].payment),
      lastPayment: Math.round(rows[rows.length - 1].payment),
      monthlyPayment: Math.round(monthlyPayment),
      totalInterest: Math.round(totalInterest),
      totalPayment: Math.round(principal + totalInterest),
      rows: rows
    };
  }

  /* ---------------------------------------------------------------- *
   * 7. 자동차세 (지방세법 제127조·제128조·제150조·제151조, 2026년 현행)
   * ---------------------------------------------------------------- */

  var CAR = {
    // 제127조제1항제1호: 배기량 구간별 시시당 세액.
    // 소득세처럼 구간을 쌓는 누진이 아니라, 해당 배기량이 속한 구간의 단가를 배기량 전체에 곱한다.
    // 그래서 1,600cc와 1,601cc 사이에서 연세액이 96,200원 벌어진다.
    passengerRates: [
      { max: 1000, rate: 80 },
      { max: 1600, rate: 140 },
      { max: Infinity, rate: 200 }
    ],
    // 제127조제1항제3호: 그 밖의 승용자동차(시행령 제123조제2호 전기·태양열·알코올 이용 차) 비영업용 연세액
    otherPassenger: 100000,
    // 제127조제1항제4호: 승합자동차 비영업용(일반버스). 소형은 승차정원 15명 이하, 대형은 16명 이상
    van: { small: 65000, large: 115000 },
    // 제127조제1항제5호: 화물자동차 비영업용 적재정량 구간별 연세액
    truck: [
      { max: 1000, tax: 28500 },
      { max: 2000, tax: 34500 },
      { max: 3000, tax: 48000 },
      { max: 4000, tax: 63000 },
      { max: 5000, tax: 79500 },
      { max: 8000, tax: 130500 },
      { max: 10000, tax: 157500 }
    ],
    truckAddPer10t: 30000, // 적재정량 1만kg 초과분 1만kg마다 비영업용 3만원 가산
    // 제127조제1항제2호: 차령 3년 이상이면 1년마다 5%, 12년을 넘으면 12년으로 보고 최대 50%
    ageStart: 3,
    ageStep: 0.05,
    ageMax: 12,
    ageCap: 0.5,
    // 제150조제7호·제151조제1항제7호: 비영업용 승용자동차(제127조제1항제1호·제3호)에만 세액의 30%
    education: 0.3,
    // 제128조제4항: 연세액(본세) 10만원 이하이면 제1기분에 전액 부과·징수할 수 있다
    lumpSumLimit: 100000
  };

  function carTaxRate(cc) {
    var v = Math.max(0, Math.floor(toNumber(cc)));
    for (var i = 0; i < CAR.passengerRates.length; i++) {
      if (v <= CAR.passengerRates[i].max) return CAR.passengerRates[i].rate;
    }
    return CAR.passengerRates[CAR.passengerRates.length - 1].rate;
  }

  function truckTax(payloadKg) {
    var kg = Math.max(0, toNumber(payloadKg));
    var base = CAR.truck[CAR.truck.length - 1].tax;
    for (var i = 0; i < CAR.truck.length; i++) {
      if (kg <= CAR.truck[i].max) {
        base = CAR.truck[i].tax;
        break;
      }
    }
    var over = kg > 10000 ? Math.ceil((kg - 10000) / 10000) : 0;
    return base + over * CAR.truckAddPer10t;
  }

  /*
   * 차령기산일 (자동차관리법 시행령 제3조)
   *  1. 제작연도에 등록한 자동차: 최초의 신규등록일
   *  2. 제작연도에 등록하지 않은 자동차: 제작연도의 말일(12월 31일)
   *  수입차나 재고차처럼 제작연도가 지난 뒤에 등록한 차는 기산일이 제작연도 말일이라
   *  같은 해에 등록해도 차령이 1년(그 이상) 길어진다.
   *  제작연도를 넣지 않으면 최초 등록연도에 등록한 차로 본다(가장 흔한 경우).
   */
  function carBaseDate(regYear, regMonth, madeYear) {
    var y = Math.floor(toNumber(regYear));
    var m = clamp(Math.floor(toNumber(regMonth)) || 1, 1, 12);
    var made = Math.floor(toNumber(madeYear));
    if (made > 0 && made < y) return { year: made, month: 12, reason: 'made' };
    return { year: y, month: m, reason: 'reg' };
  }

  /*
   * 차령 (지방세법 시행령 제122조제2항)
   *   - 기산일이 1월~6월: 1·2기분 모두 차령 = 과세연도 - 기산연도 + 1
   *   - 기산일이 7월~12월: 제1기분 = 과세연도 - 기산연도, 제2기분 = 과세연도 - 기산연도 + 1
   *  같은 해에 산 차라도 하반기 등록이면 1기분 경감이 한 해 늦다.
   */
  function carAge(regYear, regMonth, taxYear, period, madeYear) {
    var base = carBaseDate(regYear, regMonth, madeYear);
    var year = Math.floor(toNumber(taxYear)) || YEAR;
    if (base.year <= 0) return 1;
    var age = base.month <= 6 ? year - base.year + 1 : period === 2 ? year - base.year + 1 : year - base.year;
    return Math.max(1, age);
  }

  /*
   * 자동차세 (2026년, 비영업용 / 표준세율 기준)
   *
   * 계산 순서
   *  ① 연세액(A)  승용: 배기량 × 시시당 세액 / 전기·수소: 100,000원 / 승합·화물: 구간 정액
   *  ② 기분세액   차령 3년 이상이면 A/2 - (A/2 × 5/100)(n-2). 1·2기분을 따로 계산한다.
   *  ③ 지방교육세 비영업용 승용만 기분 자동차세의 30%
   *  ④ 끝수       10원 미만은 버린다(지방세기본법 제59조가 준용하는 국고금 관리법 제47조).
   *               자동차세와 지방교육세를 각각 버리며, 교육세는 버린 뒤의 자동차세에 30%를 곱해 구한다.
   *
   * 차령 경감은 제127조제1항제1호(배기량 기준 비영업용 승용)에만 적용된다.
   * 전기·수소차(제3호)와 승합·화물에는 차령 경감이 없고, 지방교육세도 비영업용 승용에만 붙는다.
   *
   * 지방자치단체는 조례로 자동차세를 표준세율의 50%까지, 지방교육세를 표준세율의 50% 범위에서
   * 가감할 수 있으므로(제127조제3항, 제151조제2항) 결과는 표준세율 기준 예상액이다.
   */
  function carTax(opts) {
    var o = opts || {};
    var year = Math.floor(toNumber(o.year)) || YEAR;
    var kind = o.kind === 'van' || o.kind === 'truck' ? o.kind : 'passenger';
    var fuel = o.fuel === 'electric' || o.fuel === 'hydrogen' ? o.fuel : 'gasoline';
    var cc = Math.max(0, Math.floor(toNumber(o.cc)));
    var rate = 0;
    var baseAnnual = 0;
    var fixed = false; // 차령 경감 대상이 아닌 차(전기·수소, 승합, 화물)
    var educationApplies = false;
    var label = '';

    if (kind === 'van') {
      var large = o.vanSize === 'large';
      baseAnnual = large ? CAR.van.large : CAR.van.small;
      fixed = true;
      label = large ? '승합자동차(대형 일반버스)' : '승합자동차(소형 일반버스)';
    } else if (kind === 'truck') {
      baseAnnual = truckTax(o.payloadKg);
      fixed = true;
      label = '화물자동차(적재정량 ' + Math.round(Math.max(0, toNumber(o.payloadKg))).toLocaleString('ko-KR') + 'kg)';
    } else if (fuel !== 'gasoline') {
      baseAnnual = CAR.otherPassenger;
      fixed = true;
      educationApplies = true;
      label = fuel === 'hydrogen' ? '수소전기 승용자동차' : '전기 승용자동차';
    } else {
      rate = carTaxRate(cc);
      baseAnnual = cc * rate;
      educationApplies = true;
      label = '비영업용 승용자동차';
    }

    var ageBase = fixed ? null : carBaseDate(o.regYear, o.regMonth, o.madeYear);

    var periods = [1, 2].map(function (period) {
      var age = fixed ? null : carAge(o.regYear, o.regMonth, year, period, o.madeYear);
      var half = baseAnnual / 2;
      var discountRate = 0;
      if (!fixed && age !== null && age >= CAR.ageStart) {
        var n = Math.min(age, CAR.ageMax);
        // 0.15000000000000002 같은 부동소수 오차를 없앤다
        discountRate = Math.round(Math.min((n - 2) * CAR.ageStep, CAR.ageCap) * 10000) / 10000;
      }
      var tax = floor10(half - half * discountRate);
      var education = educationApplies ? floor10(tax * CAR.education) : 0;
      return {
        period: period,
        months: period === 1 ? '1월~6월' : '7월~12월',
        due: period === 1 ? '6월 16일~6월 30일' : '12월 16일~12월 31일',
        age: age,
        discountRate: discountRate,
        half: Math.round(half),
        tax: tax,
        education: education,
        total: tax + education
      };
    });

    return {
      year: year,
      kind: kind,
      fuel: fuel,
      cc: cc,
      rate: rate,
      label: label,
      baseAnnual: baseAnnual,
      fixed: fixed,
      ageBase: ageBase,
      educationApplies: educationApplies,
      periods: periods,
      first: periods[0],
      second: periods[1],
      annualTax: periods[0].tax + periods[1].tax,
      annualEducation: periods[0].education + periods[1].education,
      annualTotal: periods[0].total + periods[1].total,
      juneLumpSum: baseAnnual <= CAR.lumpSumLimit
    };
  }

  var LifeCalc = {
    YEAR: YEAR,
    RATES: RATES,
    TAX: TAX,
    CAR: CAR,
    carTax: carTax,
    carTaxRate: carTaxRate,
    carAge: carAge,
    carBaseDate: carBaseDate,
    truckTax: truckTax,
    TAX_BRACKETS: TAX_BRACKETS,
    UNEMPLOYMENT: UNEMPLOYMENT,
    CARD: CARD,
    toNumber: toNumber,
    isBlank: isBlank,
    optionalNumber: optionalNumber,
    floor10: floor10,
    progressiveTax: progressiveTax,
    workIncomeDeduction: workIncomeDeduction,
    workTaxCredit: workTaxCredit,
    workTaxCreditLimit: workTaxCreditLimit,
    childTaxCredit: childTaxCredit,
    cardDeduction: cardDeduction,
    medicalCredit: medicalCredit,
    educationExpense: educationExpense,
    hometownDonationCredit: hometownDonationCredit,
    nationalPensionDeduction: nationalPensionDeduction,
    yearEndTax: yearEndTax,
    benefitDays: benefitDays,
    unemployment: unemployment,
    weeklyHoliday: weeklyHoliday,
    hourlyFromMonthly: hourlyFromMonthly,
    loan: loan
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = LifeCalc;
  global.LifeCalc = LifeCalc;
})(typeof globalThis !== 'undefined' ? globalThis : this);
