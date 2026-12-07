/* 자동차세 페이지 인라인 스크립트를 최소 DOM 스텁으로 실행해 보는 검사
 * 실행: node tools/check-car-tax-dom.js
 * jsdom 의존성 없이 default 렌더·제작연도 반영·전기차 표기만 확인한다.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'calc', 'car-tax', 'index.html'), 'utf8');

function extractInlineScript() {
  const blocks = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  return blocks[blocks.length - 1];
}

function el(id, value) {
  return {
    id,
    value: value == null ? '' : String(value),
    textContent: '',
    innerHTML: '',
    hidden: false,
    style: {},
    dataset: {},
    addEventListener() {}
  };
}

const ids = {};
const elements = {
  form: {
    querySelector(sel) {
      const m = sel.match(/input\[name="([^"]+)"\]:checked/);
      if (m) return { value: state[m[1]] };
      return null;
    },
    addEventListener() {}
  },
  kind: 'passenger',
  fuel: 'gasoline',
  cc: el('cc', 1998),
  vanSize: el('vanSize', 'small'),
  payload: el('payload', 1000),
  regYear: el('regYear', 2022),
  regMonth: el('regMonth', 3),
  madeYear: el('madeYear', ''),
  groupPassenger: el('groupPassenger'),
  groupVan: el('groupVan'),
  groupTruck: el('groupTruck'),
  ccField: el('ccField'),
  fuelNote: el('fuelNote'),
  groupAge: el('groupAge'),
  dueTag: el('dueTag'),
  secondBig: el('secondBig'),
  secondNote: el('secondNote'),
  oAnnualTax: el('oAnnualTax'),
  oAnnualEdu: el('oAnnualEdu'),
  oAnnualTotal: el('oAnnualTotal'),
  oAge: el('oAge'),
  oDiscount: el('oDiscount'),
  oRate: el('oRate'),
  ageNote: el('ageNote'),
  lumpNote: el('lumpNote'),
  breakdown: el('breakdown'),
  breakdownNote: el('breakdownNote')
};
const state = { kind: 'passenger', fuel: 'gasoline' };

let handler = null;
const document = {
  addEventListener() {},
  querySelectorAll() { return []; },
  querySelector() { return null; },
  getElementById(id) {
    if (!(id in elements)) elements[id] = el(id);
    return elements[id];
  }
};
const windowStub = {
  addEventListener() {},
  document
};
windowStub.window = windowStub;
windowStub.globalThis = windowStub;

const sandbox = {
  window: windowStub,
  document,
  console,
  location: { pathname: '/calc/car-tax/' },
  localStorage: { getItem() { return null; }, setItem() {} }
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

// calc-core.js, ui.js의 브라우저 경로를 그대로 실행
vm.runInContext(fs.readFileSync(path.join(root, 'assets', 'calc-core.js'), 'utf8'), sandbox);
sandbox.window.LifeCalc = sandbox.LifeCalc;
vm.runInContext(fs.readFileSync(path.join(root, 'assets', 'ui.js'), 'utf8'), sandbox);
// UI.onInput은 폼에 handler를 달기만 하므로, 호출 가능하도록 가로챈다
sandbox.window.UI = sandbox.window.UI || sandbox.UI;
sandbox.UI = sandbox.window.UI;
const realOnInput = sandbox.UI.onInput;
sandbox.UI.onInput = function (form, fn) { handler = fn; fn(); };

vm.runInContext(extractInlineScript(), sandbox);

let passed = 0;
let failed = 0;
function check(name, actual, expected) {
  if (String(actual) === String(expected)) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + ' — 기대 ' + expected + ', 실제 ' + actual); }
}

check('기본값(1,998cc·2022년 3월) 2기분', elements.secondBig.textContent, '220,770원');
check('기본값 연간 합계', elements.oAnnualTotal.textContent, '441,540원');
check('기본값 차령', elements.oAge.textContent, '5년 / 5년');
check('기본값 기산일 행은 최초등록일', elements.breakdown.innerHTML.indexOf('2022-03') >= 0, true);

// 제작연도를 등록연도보다 앞서게
elements.cc.value = '2000';
elements.regYear.value = '2024';
elements.regMonth.value = '1';
elements.madeYear.value = '2023';
handler();
check('2,000cc·2023년 제작·2024년 1월 등록 2기분', elements.secondBig.textContent, '234,000원');
check('차령 3년/4년', elements.oAge.textContent, '3년 / 4년');
check('기산일 2023-12-31 표기', elements.breakdown.innerHTML.indexOf('2023-12-31') >= 0, true);
check('제작연도 기산 안내', elements.ageNote.textContent.indexOf('제작연도 2023년 말일 기산') >= 0, true);

// 제작연도 비우면 종전 값
elements.madeYear.value = '';
handler();
check('제작연도 비우면 2기분 247,000원', elements.secondBig.textContent, '247,000원');

// 전기차 표기
state.fuel = 'electric';
elements.madeYear.value = '';
handler();
check('전기차 2기분 65,000원', elements.secondBig.textContent, '65,000원');
check('전기차 분할 부과 기준 태그', elements.dueTag.textContent.indexOf('분할 부과 기준') >= 0, true);
check('전기차 일괄 부과 안내', elements.lumpNote.hidden, false);

// 승합 전환 (ageBase null 경로)
state.fuel = 'gasoline';
state.kind = 'van';
handler();
check('승합 소형 연 65,000원', elements.oAnnualTotal.textContent, '65,000원');
check('승합 차령 없음', elements.oAge.textContent, '해당 없음');

console.log('\n결과: ' + passed + ' 통과, ' + failed + ' 실패');
if (failed) process.exit(1);
