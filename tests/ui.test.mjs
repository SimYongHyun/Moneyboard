import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (request, response) => {
  try {
    const requestPath = new URL(request.url, 'http://127.0.0.1').pathname;
    const path = resolve(root, '.' + (requestPath === '/' ? '/index.html' : requestPath));
    if (!path.startsWith(root)) { response.writeHead(403).end(); return; }
    const body = await readFile(path);
    response.writeHead(200, { 'content-type': `${mime[extname(path)] || 'text/plain'}; charset=utf-8` }).end(body);
  } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const authModule = `
export function getAuth(){return {}}
export class GoogleAuthProvider{}
export function onAuthStateChanged(auth,callback){queueMicrotask(()=>callback({uid:'test-y',email:'test@example.com',displayName:'테스트'}));return ()=>{}}
export async function signInWithPopup(){}
export async function signInWithRedirect(){}
export async function signOut(){}
`;
const appModule = `export function initializeApp(){return {}}`;
const firestoreModule = `
const data = new Map(); const watchers = new Map(); let serial = 0;
data.set('households/family/transactions', [
 {id:'income-y', person:'y',type:'income',title:'테스트 수입',date:'2026-11-01',amount:10000,paid:true},
 {id:'cost-y', person:'y',type:'expense',title:'테스트 식비',date:'2026-11-02',amount:3000,paid:false,paymentMethod:'카드'},
 {id:'previous-y', person:'y',type:'expense',title:'지난달 식비',date:'2026-10-31',amount:1200,paid:true,category:'식비'},
 {id:'income-s', person:'s',type:'income',title:'테스트 수입',date:'2026-11-01',amount:8000,paid:true},
 {id:'cost-s', person:'s',type:'expense',title:'테스트 교통비',date:'2026-11-02',amount:2000,paid:false,paymentMethod:'현금'}
]);
data.set('households/family/recurringRules',[
 {id:'repeat-y',person:'y',type:'expense',title:'테스트 반복 지출',amount:1500,category:'식비',paymentMethod:'자동이체',account:'',memo:'',startMonth:'2026-11',endMonth:'',day:3,installments:0}
]);
data.set('households/family/cardDetails',[]);
data.set('users/test-y/deliveryEarnings',[]);
data.set('users/test-y/deliveryExpenses',[]);
data.set('users/test-y/deliveryInvestments',[{id:'initial',kind:'investment',workDate:'',workMonth:'',category:'차량',amount:2000,memo:'시험 장비'}]);
const path = parts => parts.join('/');
export function getFirestore(){return {}}
export function collection(db,...parts){return {path:path(parts),kind:'collection'}}
export function doc(first,...parts){if(first?.kind==='collection')return {path:first.path+'/'+(++serial),kind:'doc'};return {path:path(parts),kind:'doc'}}
export function query(ref){return ref}
export function limit(){return 5000}
export async function getDoc(ref){const value=ref.path==='allowedUsers/test-y'?{householdId:'family',deliveryEnabled:true}:ref.path==='households/family'?{recurringSkips:{'2026-12':['repeat-y']},members:['test-y','test-s'],ownerUid:'test-y',name:'테스트 가구'}:null;return {exists:()=>value!==null,data:()=>value}}
function snapshot(ref){if(ref.kind==='doc'){const value=data.get(ref.path);return {exists:()=>!!value,data:()=>value,metadata:{fromCache:false}}}return {docs:(data.get(ref.path)||[]).map(row=>({id:row.id,data:()=>({...row})})),metadata:{fromCache:false}}}
function emit(path){for(const callback of watchers.get(path)||[])queueMicrotask(()=>callback(snapshot({path,kind:path.endsWith('/app')?'doc':'collection'})))}
export function onSnapshot(ref,a,b){const callback=typeof a==='function'?a:b;const key=ref.path;const callbacks=watchers.get(key)||[];callbacks.push(callback);watchers.set(key,callbacks);queueMicrotask(()=>callback(snapshot(ref)));return ()=>watchers.set(key,(watchers.get(key)||[]).filter(x=>x!==callback))}
function mutate(ref,value,remove=false){const bits=ref.path.split('/'), id=bits.pop(), key=bits.join('/');if(ref.path.endsWith('/app')){data.set(ref.path,value);emit(ref.path);return}const rows=data.get(key)||[];const index=rows.findIndex(r=>r.id===id);if(remove){if(index>=0)rows.splice(index,1)}else if(index>=0)rows[index]={...rows[index],...value};else rows.push({id,...value});data.set(key,rows);emit(key)}
export async function setDoc(ref,value){mutate(ref,value)}
export async function updateDoc(ref,value){mutate(ref,value)}
export async function deleteDoc(ref){mutate(ref,null,true)}
export function writeBatch(){const work=[];return {set(ref,value){work.push([ref,value])},update(ref,value){work.push([ref,value])},async commit(){for(const [ref,value] of work)mutate(ref,value)}}}
export function serverTimestamp(){return new Date()}
`;

async function pageAt(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.route('**/firebase-config.js', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: `export const firebaseConfig={apiKey:'test',authDomain:'test.firebaseapp.com',projectId:'test',appId:'test'};` }));
  await context.route('https://www.gstatic.com/firebasejs/13.1.0/firebase-*.js', route => {
    const name = route.request().url().split('/').at(-1);
    route.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: name.includes('firebase-app') ? appModule : name.includes('firebase-auth') ? authModule : firestoreModule });
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2026-11-05T03:00:00Z'));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + "/?classic", { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: '이번 달 가계 현황' }).waitFor();
  assert.deepEqual(errors, []);
  return { context, page, errors };
}
function launchBrowser() {
  const executablePath = process.env.CHROME_PATH || (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : undefined);
  return chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
}

test('A안 카드 순서와 다섯 화면 폭의 가로 맞춤', async () => {
  const browser = await launchBrowser();
  try {
    for (const width of [360, 390, 430, 1024, 1440]) {
      const { context, page, errors } = await pageAt(browser, width);
      const positions = await page.locator('.family-card,.household-quick,.home-chart,.business-mini').evaluateAll(elements => elements.map(el => el.getBoundingClientRect().top));
      assert.ok(positions.every((top, i) => i === 0 || top > positions[i - 1]), `카드 순서 ${width}`);
      await page.getByText('누적 총수입', { exact: true }).waitFor();
      const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(horizontalOverflow, false, `가로 넘침 ${width}`);
      assert.equal(await page.locator('.sidebar').isVisible(), width > 760);
      assert.equal(await page.locator('.bottom-nav').isVisible(), width <= 760);
      assert.deepEqual(errors, []);
      await page.screenshot({ path: `tools/ui-${width}.png`, fullPage: true });
      await context.close();
    }
  } finally { await browser.close(); }
});

test('챗봇 플로팅 창, 추천 질문, 키보드 입력, 화면 전환 및 모바일 배치', async () => {
  const browser = await launchBrowser();
  try {
    for (const width of [375, 390, 430, 768, 1440]) {
      const { context, page, errors } = await pageAt(browser, width);
      const fab = page.getByRole('button', { name: '용비서 열기' });
      await fab.waitFor();
      assert.equal(await page.locator('#mb-chat-panel').isVisible(), false);
      await fab.click();
      const panel = page.locator('#mb-chat-panel');
      assert.equal(await panel.isVisible(), true);
      if (width === 375 || width === 1440) await page.screenshot({ path: `tools/ui-chat-${width}.png` });
      const bounds = await panel.boundingBox(), buttonBounds = await page.locator('.mb-chat-fab').boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width, `채팅창 가로 위치 ${width}`);
      assert.ok(bounds.y >= 0 && bounds.y + bounds.height < buttonBounds.y, `채팅창 세로 위치 ${width}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      if (width === 375) {
        const outgoing = [];
        page.on('request', request => outgoing.push(request.url()));
        await page.getByRole('button', { name: '이번 달 지출' }).click();
        assert.match(await page.locator('.mb-chat-messages').innerText(), /6,500원/);
        await page.getByRole('button', { name: '부부 가계부' }).first().click();
        assert.equal(await panel.isVisible(), true);
        assert.match(await page.locator('.mb-chat-messages').innerText(), /6,500원/);
        const input = page.getByPlaceholder('궁금한 내용을 입력해 주세요.');
        await input.fill('쿠팡 수익');
        await input.press('Shift+Enter');
        assert.match(await input.inputValue(), /\n/);
        await input.press('Enter');
        assert.match(await page.locator('.mb-chat-messages').innerText(), /수익 기록이 없습니다/);
        await input.fill('<img src=x onerror=alert(1)>');
        await input.press('Enter');
        assert.equal(await page.locator('.mb-chat-messages img').count(), 0);
        assert.equal(await page.locator('.mb-chat-suggestions').isVisible(), true);
        assert.equal(await page.getByRole('button', { name: '이번 달 지출' }).isVisible(), true);
        for (let index = 0; index < 12; index++) { await input.fill('이번 달 지출'); await input.press('Enter'); }
        assert.equal(await page.locator('.mb-chat-messages').evaluate(element => element.scrollHeight > element.clientHeight && element.scrollTop > 0), true);
        assert.deepEqual(outgoing, []);
        await page.locator('.mb-chat-close').click();
        assert.equal(await panel.isVisible(), false);
        await page.getByRole('button', { name: '용비서 열기' }).click();
        assert.match(await page.locator('.mb-chat-messages').innerText(), /6,500원/);
      }
      if (width === 390) {
        await page.setViewportSize({ width: 390, height: 500 });
        const compactBounds = await panel.boundingBox();
        assert.ok(compactBounds.y >= 0 && compactBounds.y + compactBounds.height <= 500, '낮은 모바일 화면 안에 채팅창 표시');
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally { await browser.close(); }
});

test('카드 상세 내역은 가계부와 별도로 등록하고 카테고리별로 표시한다', async () => {
  const browser = await launchBrowser();
  try {
    const { context, page, errors } = await pageAt(browser, 1440);
    assert.deepEqual(await page.locator('.side-nav .navtext').allTextContents(), ['홈', '부부 가계부', '카드 상세 내역', '부업']);
    await page.getByRole('button', { name: '카드 상세 내역' }).first().click();
    await page.getByRole('heading', { name: '카드 상세 내역' }).waitFor();
    assert.match((await page.locator('.card-picker').innerText()), /생활비 카드\s*·\s*공용/);
    assert.match(await page.locator('.card-detail-summary').innerText(), /등록 지출 합계\s*0원/);
    await page.getByRole('button', { name: '+ 상세 지출 등록' }).click();
    await page.locator('#cardDetailForm [name=date]').fill('2026-11-05');
    await page.locator('#cardDetailForm [name=title]').fill('테스트 휴대폰 케이스');
    await page.locator('#cardDetailForm [name=category]').selectOption('쇼핑');
    await page.locator('#cardDetailForm [name=paymentType]').selectOption('installment');
    await page.locator('#cardDetailForm [name=installmentMonths]').fill('6');
    await page.locator('#cardDetailForm [name=amount]').fill('22300');
    await page.getByRole('button', { name: '기록 저장' }).click();
    await page.getByText('테스트 휴대폰 케이스').waitFor();
    assert.match(await page.locator('.card-category-chart').innerText(), /쇼핑[\s\S]*3,717원/);
    assert.match(await page.locator('.card-detail-grid').innerText(), /할부 6개월 · 남은 5개월/);
    assert.match(await page.locator('.card-detail-grid').innerText(), /총 22,300원/);
    assert.match(await page.locator('.card-detail-summary').innerText(), /등록 지출 합계\s*3,717원/);
    await page.getByRole('button', { name: '부부 가계부' }).first().click();
    assert.equal(await page.getByText('테스트 휴대폰 케이스').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
});

test('승인되지 않은 계정에서는 챗봇이 생성되지 않는다', async () => {
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext();
    await context.route('**/firebase-config.js', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: `export const firebaseConfig={apiKey:'test',authDomain:'test.firebaseapp.com',projectId:'test',appId:'test'};` }));
    await context.route('https://www.gstatic.com/firebasejs/13.1.0/firebase-*.js', route => {
      const name = route.request().url().split('/').at(-1);
      route.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: name.includes('firebase-app') ? appModule : name.includes('firebase-auth') ? authModule.replace("uid:'test-y'", "uid:'outsider'") : firestoreModule });
    });
    const page = await context.newPage();
    await page.goto(base + "/?classic");
    await page.getByText('승인되지 않은 계정입니다.', { exact: false }).waitFor();
    assert.equal(await page.locator('#moneyboard-chat').count(), 0);
    await context.close();
  } finally { await browser.close(); }
});

test('가계부 입력과 부업 정산 화면이 사용자 조작으로 갱신된다', async () => {
  const browser = await launchBrowser();
  try {
    const { context, page, errors } = await pageAt(browser, 1440);
    await page.getByRole('button', { name: '부부 가계부' }).first().click();
    await page.getByRole('heading', { name: '카테고리별 지출 순위' }).waitFor();
    assert.match(await page.locator('.category-rank').innerText(), /미분류/);
    assert.match(await page.locator('.ledger-table tr').filter({ hasText: '테스트 수입' }).first().innerText(), /수입/);
    assert.match(await page.locator('.ledger-table tr').filter({ hasText: '테스트 식비' }).first().innerText(), /지출/);
    await page.getByLabel('거래 분류 필터').selectOption('expense');
    assert.equal(await page.locator('.ledger-panel tbody tr').count(), 3);
    assert.equal(await page.locator('.ledger-panel').first().innerText().then(text => text.includes('테스트 수입')), false);
    await page.getByLabel('거래 분류 필터').selectOption('all');
    const yRows = page.locator('.ledger-panel').first().locator('tbody tr[data-drag-id]');
    assert.equal(await yRows.count(), 3);
    await yRows.filter({ hasText: '테스트 수입' }).dragTo(yRows.filter({ hasText: '테스트 식비' }));
    await page.getByText('장부 순서를 변경했습니다.').waitFor();
    let order = await yRows.allTextContents();
    assert.ok(order.findIndex(text => text.includes('테스트 수입')) < order.findIndex(text => text.includes('테스트 식비')));
    await yRows.filter({ hasText: '테스트 수입' }).dragTo(yRows.filter({ hasText: '테스트 반복 지출' }));
    await page.getByText('장부 순서를 변경했습니다.').waitFor();
    order = await yRows.allTextContents();
    assert.match(order[0], /테스트 수입/);
    await yRows.filter({ hasText: '테스트 반복 지출' }).dragTo(yRows.filter({ hasText: '테스트 식비' }));
    await page.getByText('장부 순서를 변경했습니다.').waitFor();
    order = await yRows.allTextContents();
    assert.ok(order.findIndex(text => text.includes('테스트 반복 지출')) > order.findIndex(text => text.includes('테스트 식비')));
    assert.equal(await page.locator('.ledger-panel .overflow-x').evaluateAll(elements => elements.every(element => element.scrollWidth <= element.clientWidth)), true);
    const controls = page.locator('.ledger-panel').first().locator('tbody tr').first().locator('button[data-ledger-delete]');
    assert.equal(await controls.isVisible(), true);
    assert.ok((await controls.boundingBox()).width > 20);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '이전월 복사' }).click();
    await page.getByText('지난달 식비').waitFor();
    assert.ok((await page.locator('[data-ledger-add]').boundingBox()).height >= 43);
    assert.match(await page.locator('[data-ledger-add]').evaluate(el => getComputedStyle(el).backgroundImage), /linear-gradient/);
    assert.match(await page.locator('[data-rule-add]').evaluate(el => getComputedStyle(el).backgroundImage), /linear-gradient/);
    await page.getByRole('button', { name: '+ 지출 등록' }).click();
    assert.deepEqual(await page.locator('#ledgerForm [name=type] option').evaluateAll(options => options.map(option => option.value)), ['income', 'expense']);
    await page.locator('#ledgerForm [name=title]').fill('새 지출');
    await page.locator('#ledgerForm [name=amount]').fill('100');
    assert.equal(await page.locator('#ledgerForm [name=amount]').inputValue(), '100원');
    await page.locator('#ledgerForm textarea[name=memo]').fill('카드값 1차 내역');
    await page.locator('#ledgerForm textarea[name=memo]').press('Shift+Enter');
    await page.locator('#ledgerForm textarea[name=memo]').pressSequentially('카드값 2차 내역');
    assert.match(await page.locator('#ledgerForm textarea[name=memo]').inputValue(), /\n/);
    await page.locator('#ledgerForm [name=date]').fill('2026-11-02');
    await page.getByRole('button', { name: '기록 저장' }).click();
    await page.getByText('새 지출').waitFor();
    await page.screenshot({ path: 'tools/ui-ledger-1440.png', fullPage: true });
    await page.screenshot({ path: 'tools/ui-ledger-viewport.png' });
    await page.getByRole('button', { name: '부업' }).first().click();
    assert.match(await page.locator('[data-add="income"]').first().evaluate(el => getComputedStyle(el).backgroundImage), /linear-gradient/);
    assert.match(await page.locator('[data-add="investment"]').evaluate(el => getComputedStyle(el).backgroundImage), /linear-gradient/);
    await page.getByRole('button', { name: /쿠팡이츠 부업 수익/ }).click();
    await page.locator('#deliveryForm [name=workDate]').fill('2026-11-02');
    await page.locator('#deliveryForm [name=grossIncome]').fill('1000');
    assert.equal(await page.locator('#deliveryForm [name=grossIncome]').inputValue(), '1,000원');
    assert.equal(await page.getByText('정산 공제액 (원)', { exact: true }).count(), 0);
    await page.getByRole('button', { name: '기록 저장' }).click();
    await page.getByText('이번 달 등록 수익').waitFor();
    assert.match(await page.locator('.side-metrics').innerText(), /누적 총합 부업 수익[\s\S]*1,000원/);
    assert.equal(await page.locator('[data-calendar-date="2026-11-06"] .calendar-deposit').innerText(), '쿠팡 입금 예정 1,000원');
    assert.equal(await page.getByRole('button', { name: /주유·정비·보험료 등/ }).count(), 0);
    assert.equal(await page.locator('[data-calendar-date="2026-11-02"] .calendar-amount').innerText(), '+1,000원');
    assert.match(await page.locator('[data-calendar-title]').innerText(), /2026년 11월/);
    await page.getByRole('button', { name: '이전 달' }).click();
    assert.match(await page.locator('[data-calendar-title]').innerText(), /2026년 10월/);
    await page.getByRole('button', { name: '다음 달' }).click();
    assert.match(await page.locator('[data-calendar-title]').innerText(), /2026년 11월/);
    await page.screenshot({ path: 'tools/ui-side-1440.png', fullPage: true });
    await page.screenshot({ path: 'tools/ui-side-viewport.png' });
    await page.locator('.record-table [data-delivery-edit^="income:"]').click();
    await page.locator('#deliveryForm [name=workDate]').fill('2026-10-31');
    await page.getByRole('button', { name: '수정 저장' }).click();
    assert.match(await page.locator('.side-metrics').innerText(), /1,000원/);
    assert.match(await page.locator('.app-title .yearbar').innerText(), /10월/);
    assert.equal(await page.locator('[data-calendar-date="2026-10-31"] .calendar-amount').innerText(), '+1,000원');
    await page.locator('[data-pick-month="11"]').click();
    assert.match(await page.locator('.side-metrics').innerText(), /이번 달 등록 수익\s*0원/);
    await page.locator('[data-pick-month="10"]').click();
    page.once('dialog', dialog => dialog.accept());
    await page.locator('.record-table [data-delivery-delete^="income:"]').click();
    await page.getByText('2026년 10월 기록이 없습니다.').waitFor();
    await page.locator('[data-add="investment"]').click();
    await page.locator('#deliveryForm [name=amount]').fill('500');
    await page.getByRole('button', { name: '기록 저장' }).click();
    assert.match(await page.locator('.initial-invest .counter').innerText(), /2,500원/);
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
});

test('모바일 장부와 부업 카드가 세로로 쌓이고 입력창을 사용할 수 있다', async () => {
  const browser = await launchBrowser();
  try {
    const { context, page, errors } = await pageAt(browser, 390);
    await page.locator('.bottom-nav [data-page="ledger"]').click();
    const panels = await page.locator('.ledger-panel').evaluateAll(elements => elements.map(el => ({ x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y })));
    assert.equal(panels.length, 2); assert.equal(panels[0].x, panels[1].x); assert.ok(panels[1].y > panels[0].y);
    assert.ok(await page.locator('[data-ellipsis-tooltip="true"]').count() > 0);
    await page.screenshot({ path: 'tools/ui-ledger-390.png', fullPage: true });
    await page.locator('.bottom-nav [data-page="side"]').click();
    const cards = await page.locator('.side-analytics > .card').evaluateAll(elements => elements.map(el => ({ x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y })));
    assert.equal(cards[0].x, cards[1].x); assert.ok(cards[1].y > cards[0].y);
    await page.getByRole('button', { name: /쿠팡이츠 부업 수익/ }).click();
    assert.equal(await page.locator('#deliveryForm [name=workDate]').isVisible(), true);
    await page.screenshot({ path: 'tools/ui-delivery-form-390.png' });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
});

test('개인 설정, 반복 납부, JSON 백업과 중복 가져오기', async () => {
  const browser = await launchBrowser();
  try {
    const { context, page, errors } = await pageAt(browser, 1440);
    await page.locator('.sidebar [data-settings]').click();
    await page.locator('#settingsForm [name=displayName]').fill('새 이름');
    await page.locator('#settingsForm [name=defaultPlatform]').selectOption('배민커넥트');
    await page.getByRole('button', { name: '기록 저장' }).click();
    await page.locator('.side-footer').getByText('새 이름').waitFor();
    await page.locator('.sidebar [data-page="ledger"]').click();
    await page.locator('[data-year]').selectOption('2026');
    await page.locator('[data-month]').selectOption('11');
    await page.locator('[data-rule-add]').click();
    await page.locator('#ledgerForm [name=title]').fill('정기 테스트');
    await page.locator('#ledgerForm [name=amount]').fill('300');
    await page.locator('#ledgerForm [name=startMonth]').fill('2026-11');
    await page.getByRole('button', { name: '기록 저장' }).click();
    await page.locator('details.card summary').click();
    await page.getByText('남편', { exact: true }).first().waitFor();
    await page.locator('.sidebar [data-audit]').click();
    await page.getByRole('heading', { name: '수정 이력' }).waitFor();
    await page.getByText('반복 거래 등록').waitFor();
    await page.getByRole('button', { name: '닫기' }).click();
    const recurringRows = page.locator('.ledger-panel').first().locator('tbody tr[data-drag-id^="virtual:"]');
    assert.equal(await recurringRows.count(), 2);
    assert.equal(await recurringRows.first().getAttribute('draggable'), 'true');
    const downloadPromise = page.waitForEvent('download');
    await page.locator('[data-backup="json"]').click();
    const download = await downloadPromise;
    const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(backup.version, 1);
    assert.ok(backup.recurringRules.some(r => r.title === '정기 테스트'));
    const csvPromise = page.waitForEvent('download');
    await page.locator('[data-backup="csv"]').click();
    const csv = await csvPromise;
    assert.match(await readFile(await csv.path(), 'utf8'), /테스트 수입/);
    await page.locator('[data-import]').click();
    await page.locator('#importFile').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    await page.getByRole('button', { name: '검토 후 가져오기' }).click();
    await page.getByText('새로 가져올 기록이 없습니다.').waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
});

test('Firebase 설정 전에는 거래 금액을 표시하지 않는다', async () => {
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.route('**/firebase-config.js', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: `export const firebaseConfig={apiKey:'REPLACE_ME',authDomain:'REPLACE_ME.firebaseapp.com',projectId:'REPLACE_ME',appId:'REPLACE_ME'};` }));
    await context.route('https://www.gstatic.com/firebasejs/13.1.0/firebase-*.js', route => {
      const name = route.request().url().split('/').at(-1);
      route.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: name.includes('firebase-app') ? appModule : name.includes('firebase-auth') ? authModule : firestoreModule });
    });
    const page = await context.newPage();
    await page.goto(base + "/?classic");
    await page.getByText('Firebase 웹 설정을 입력해 주세요.').waitFor();
    assert.equal(await page.locator('.family-card').count(), 0);
    assert.match(await page.locator('.notice-right').innerText(), /설정 필요/);
    await context.close();
  } finally { await browser.close(); }
});

test('가계부 기본 화면 · 달력 월 · 카드 청구액 및 대출 상환 관리', {timeout:60000}, async () => {
 const browser = await launchBrowser();
 try {
  const page = await browser.newPage({viewport:{width:390,height:850}});
  page.setDefaultTimeout(6000);
  page.on('pageerror', e=>console.error(e.message));
  await page.clock.setFixedTime(new Date('2026-11-05T03:00:00Z'));
  await page.route('**/firebase-config.js',route=>route.fulfill({contentType:'text/javascript',body:'export const firebaseConfig={}' }));
  const f = firestoreModule + `
  window.remoteChange=()=>mutate({path:'households/family/transactions/previous-y'},{amount:1300,updatedAt:new Date()})
  export async function getDocsFromServer(ref){return snapshot(ref)}
  export async function runTransaction(db,cb){
    const ops=[];
    await cb({get:async ref=>{const parts=ref.path.split('/'),id=parts.pop(),rec=(data.get(parts.join('/'))||[]).find(x=>x.id===id);return {exists:()=>!!rec,data:()=>rec}},
      set:(ref,value)=>ops.push([ref,value]),update:(ref,value)=>ops.push([ref,value]),delete:ref=>ops.push([ref,null,true])});
    ops.forEach(args=>mutate(...args))
  }`;
  await page.route('https://www.gstatic.com/firebasejs/13.1.0/firebase-*.js',route=>{
    const url=route.request().url();
    return route.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:url.includes('firebase-app')?appModule:url.includes('firebase-auth')?authModule.replace('getAuth(){return {}}',"getAuth(){return {currentUser:{uid:'test-y'}}}"):f})
  });
  await page.goto(base);
  assert.equal(await page.innerText('.money'),'11,500원');
  assert.equal(await page.innerText('.period'),'2026.11.01 ~ 2026.11.30');
  await page.click('#next');
  assert.equal(await page.innerText('.period'),'2026.12.01 ~ 2026.12.31');
  assert.equal(await page.innerText('.money'),'0원');
  assert.equal(await page.innerText('nav button:first-child'),'한눈에 보기');
  await page.click('#write');
  assert.equal(await page.innerText('.period'),'2026.11.01 ~ 2026.11.30');
  assert.equal(await page.innerText('#stat1'),'6,500원');
  for(let step=0; step<3; step++) await page.click('#next');
  assert.equal(await page.innerText('.period'),'2027.02.01 ~ 2027.02.28');
  assert.equal(await page.innerText('#stat1'),'0원');
  await page.click('#history');
  await page.click('#write');
  assert.equal(await page.innerText('.period'),'2026.11.01 ~ 2026.11.30');
  await page.setViewportSize({width:1440,height:900});
  const firstRow=page.locator('#lines0 .item').first();
  assert.ok((await firstRow.boundingBox()).height<=106,'기본 2줄 행 높이');
  assert.equal(await page.locator('.s0 .columnHead').evaluate(el=>getComputedStyle(el).position),'sticky');
  for(const w of [0,1,2]){
    await page.click('#fold'+w);
    assert.equal(await page.isVisible('#section'+w),false);
    await page.click('#fold'+w);
    assert.equal(await page.isVisible('#section'+w),true);
  }
  await page.setViewportSize({width:390,height:850});
  await page.click('.s1 [data-card]');
  const card=page.locator('#lines1 .item').last();
  await card.locator('[data-f=t]').fill('테스트카드');
  const amount=card.locator('[data-f=v]');
  await amount.pressSequentially('1234567');
  assert.equal(await amount.inputValue(),'1,234,567');
  await amount.evaluate(x=>x.setSelectionRange(3,3));
  await amount.press('9');
  assert.equal(await amount.inputValue(),'12,934,567');
  assert.equal(await amount.evaluate(x=>x.selectionStart),4);
  await amount.fill('₩ 1,234원');
  assert.equal(await amount.inputValue(),'1,234');
  await page.fill('[data-pay="0"]','1234567');
  assert.equal(await page.inputValue('[data-pay="0"]'),'1,234,567');
  await page.fill('[data-pay="0"]','10000');
  await card.locator('[data-f=day]').selectOption('1');
  assert.equal(await page.title(),'가계부');
  assert.equal(await page.innerText('.brand'),'가계부');
  const note=card.locator('[data-f=note]');
  await card.locator('[data-f=t]').fill('장기 할부 정기 결제 테스트카드 청구 금액');
  await card.locator('[data-f=bank]').fill('테스트은행 생활비 계좌');
  await note.fill('할부 메모와 결제 상세 내역 '.repeat(9));
  for(const width of [360,390,768,1024,1280,1440,390]){
    await page.setViewportSize({width,height:850});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'작성 화면 가로 넘침 '+width);
    assert.ok(await card.locator('.entryMain textarea').evaluateAll(fields=>fields.length===2 && fields.every(el=>el.clientHeight>=el.scrollHeight-1 && el.clientWidth>=el.scrollWidth-1)),'내용과 은행 줄바꿈 '+width);
    assert.ok(await note.evaluate(el=>el.clientHeight>=el.scrollHeight-1 && el.clientWidth>=el.scrollWidth-1),'비고 줄바꿈 '+width);
    assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && [...el.querySelectorAll('input,select,textarea,button')].every(x=>x.offsetHeight>=(el.closest('.sheet').clientWidth<=575?42:36))),'행 너비와 조작 영역 '+width);
  }
  await card.locator('[data-f=t]').fill('테스트카드');
  await note.fill('할부 500원');
  const titles=page.locator('#lines1 [data-f=t]');
  assert.equal(await card.locator('[data-move="1"]').isDisabled(),true);
  await card.locator('[data-move="-1"]').click();
  assert.deepEqual(await titles.evaluateAll(nodes=>nodes.map(n=>n.value)),['테스트카드','테스트 교통비']);
  await page.evaluate(()=>window.remoteChange());
  await page.click('#savebook');
  await page.waitForSelector('#savebook:disabled');
  await page.waitForFunction(()=>document.querySelector('#savebook').disabled && document.querySelector('#lines1 [data-f=t]').value==='테스트카드');
  assert.equal(await page.innerText('#card1'),'1,234원');
  assert.equal(await page.innerText('#stat3'),'10,266원');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.click('#overview');
  assert.equal(await page.innerText('.money'),'10,266원');
  await page.click('#write');
  assert.equal(await titles.first().inputValue(),'테스트카드');
  await page.locator('#lines1 [data-move="1"]').first().click();
  assert.equal(await titles.first().inputValue(),'테스트 교통비');
  const creditRow=page.locator('#lines1 .item').filter({has:page.locator('.credit')});
  const status=creditRow.locator('[data-f=paid]');
  const rowColor=()=>creditRow.evaluate(el=>getComputedStyle(el).backgroundColor);
  const unpaid=await rowColor();
  await status.selectOption('1');
  assert.equal(await rowColor(),'rgb(220, 246, 231)');
  const fields=creditRow.locator('[data-f]:not([data-f=paid])');
  assert.deepEqual(await fields.evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).backgroundColor)),Array(6).fill('rgb(233, 251, 240)'));
  assert.equal(await page.locator('#lines1 .item').first().evaluate(el=>getComputedStyle(el).backgroundColor),unpaid);
  await page.check('#hidePaid');
  assert.equal(await creditRow.isVisible(),false);
  assert.equal(await page.innerText('#stat1'),'7,734원');
  await page.click('[data-view-paid=paid]');
  assert.equal(await creditRow.isVisible(),true);
  assert.equal(await page.locator('#lines1 .item:visible').count(),1);
  await page.click('[data-view-paid=all]');
  await status.selectOption('0');
  assert.equal(await rowColor(),unpaid);
  await status.selectOption('1');
  await page.click('[data-view-paid=open]');
  assert.equal(await creditRow.isVisible(),false);
  await page.click('#savebook');
  await page.waitForSelector('#savebook:disabled');
  assert.equal(await page.innerText('#stat2'),'6,500원');
  await page.click('[data-view-paid=all]');
  await page.click('#overview');
  await page.click('#write');
  assert.equal(await rowColor(),'rgb(220, 246, 231)');
  assert.equal(await creditRow.locator('[data-f=bank]').inputValue(),'테스트은행 생활비 계좌');
  await page.click('#overview');
  await page.click('#pay');
  await page.fill('#p0','3000000');
  assert.equal(await page.inputValue('#p0'),'3,000,000');
  await page.click('#close');
  await page.click('#add');
  await page.fill('#value','-12345');
  assert.equal(await page.inputValue('#value'),'-12,345');
  await page.fill('#desc','환불 테스트');
  await page.click('#close');
  await page.click('#history');
  assert.equal(await page.innerText('#spent'),'7,734원');
  assert.equal(await page.locator('.bars button').count(),6);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.REPORT_SHOT)await page.screenshot({path:'phone.png',fullPage:true});
  await page.setViewportSize({width:1320,height:1000});
  if(process.env.REPORT_SHOT)await page.screenshot({path:'desk.png',fullPage:true});
  await page.click('#byCard');
  assert.equal(await page.innerText('#donut .ring b'),'1,234원');
  await page.selectOption('#owner','1');
  assert.match(await page.innerText('#total'),/3,234원/);
  await page.click('[data-month="2026-10"]');
  assert.equal(await page.innerText('#spent'),'1,300원');
  await page.click('#next');await page.click('#next');
  assert.equal(await page.innerText('#spent'),'0원');
  assert.match(await page.innerText('.report'),/이번 달 기록 없음/);
  await page.click('#loans')
  assert.equal(await page.innerText('#loanBalance'),'0원')
  const saveLoan=async()=>{await page.click('#save');await page.waitForSelector('#modal',{state:'hidden'})}
  const loan=async(bank,label,total,remaining)=>{
   await page.click('#newLoan')
   await page.fill('#bankName',bank);await page.fill('#loanName',label)
   await page.fill('#loanStart','2025-08');await page.fill('#principal',total);await page.fill('#remaining',remaining)
   assert.equal(await page.innerText('#computedPaid'),(+total-remaining).toLocaleString('ko-KR')+'원')
   await saveLoan()
  }
  await loan('가온은행','주택담보대출','100000000','75000000')
  assert.equal(await page.innerText('#loanPaid'),'25,000,000원')
  assert.equal(await page.innerText('#loanBalance'),'75,000,000원')
  await page.click('[data-repay]')
  await page.fill('#repaid','1000000')
  assert.equal(await page.inputValue('#repaid'),'1,000,000')
  await page.fill('#interest','150000');await page.fill('#loanNote','정기 납부')
  await saveLoan()
  assert.equal(await page.innerText('#loanBalance'),'74,000,000원')
  await page.click('#loanPrev')
  assert.equal(await page.innerText('#loanBalance'),'75,000,000원')
  await page.click('[data-repay]');await page.fill('#repaid','2000000');await saveLoan()
  await page.click('#loanNext')
  assert.equal(await page.innerText('#loanBalance'),'72,000,000원')
  await page.click('#fullYear')
  assert.equal(await page.locator('.payRow').count(),2)
  await page.click('[data-payment="0"]');await page.fill('#repaid','80000000');await page.click('#save')
  assert.match(await page.innerText('#error'),/초과/)
  await page.fill('#repaid','1500000');await saveLoan()
  assert.equal(await page.innerText('#loanBalance'),'71,500,000원')
  await page.click('[data-edit]')
  assert.equal(await page.inputValue('#remaining'),'71,500,000')
  assert.equal(await page.innerText('#computedPaid'),'28,500,000원')
  await page.fill('#remaining','101000000')
  await page.click('#save')
  assert.match(await page.innerText('#error'),/빌린 원금/)
  await page.fill('#remaining','0')
  assert.equal(await page.innerText('#computedPaid'),'100,000,000원')
  await page.fill('#remaining','71500000')
  await saveLoan()
  assert.equal(await page.innerText('#loanBalance'),'71,500,000원')
  await loan('가온은행','신용대출','10000000','6500000')
  await loan('다온은행','자동차 대출','28000000','20500000')
  assert.equal(await page.innerText('#loanBalance'),'98,500,000원')
  assert.equal(await page.locator('.bankGroup').count(),2)
  await page.waitForTimeout(180)
  if(process.env.LOAN_SHOT)await page.screenshot({path:'loans.png',fullPage:true})
  await page.setViewportSize({width:375,height:810})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  if(process.env.LOAN_SHOT)await page.screenshot({path:'loans-phone.png',fullPage:true})
  await page.selectOption('#bankFilter','가온은행')
  assert.equal(await page.innerText('#loanBalance'),'78,000,000원')
  await page.click('[data-payment="0"]');await page.click('#removePay');await saveLoan()
  assert.equal(await page.innerText('#loanBalance'),'79,500,000원')
  await page.locator('[data-edit]').first().click()
  await page.fill('#loanName','대출명 변경');await saveLoan()
  assert.match(await page.innerText('.loanList'),/대출명 변경/)
  await page.locator('[data-edit]').first().click();await page.click('#removeLoan');await saveLoan()
  assert.equal(await page.locator('.loanRow').count(),1)
  await page.selectOption('#loanYear','2024')
  assert.equal(await page.innerText('#loanBalance'),'0원')
  await page.click('#overview')
  assert.equal(await page.innerText('.money'),'0원')
  await page.click('#prev')
  assert.equal(await page.innerText('.money'),'10,266원')
 }finally{await browser.close()}
});

test.after(async () => server.close());






