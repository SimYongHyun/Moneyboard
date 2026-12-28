import {collection,doc,onSnapshot,runTransaction,serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js'

export function makeLoans({db,$,esc,won,fmt,uid,current,shift,modal,toast,parseMoney,problem,names,active}){
 let items=[],family='',stop,period=current(),bank='',showYear=false,ready=false,failed=false,serial=0
 const borrowers=['y','s','both']
 const name=l=>names[borrowers.indexOf(l.borrower)]
 const add=(array,fn)=>array.reduce((n,v)=>n+fn(v),0)
 const validMonth=m=>/^\d{4}-(0[1-9]|1[012])$/.test(m)
 const paid=(l,m)=>l.opening+add(l.payments.filter(p=>!m||p.month<=m),p=>p.amount)
 const field=(id,title,val=0)=>`<label>${title}<input id="${id}" data-loan-amount inputmode="numeric" placeholder="0" value="${val?fmt(val):''}"></label>`
 const option=(key,title,selected)=>`<option value="${esc(key)}" ${key===selected?'selected':''}>${esc(title)}</option>`
 const printMonth=m=>m.slice(0,4)+'년 '+Number(m.slice(5))+'월'
 const pickMonth=(id,val)=>`<input id="${id}" type="month" required min="1900-01" max="2099-12" value="${esc(val)}" placeholder="YYYY-MM">`
 const dateOk=m=>validMonth(m)&&m>='1900-01'&&m<='2099-12'
 function validate(l){
  if(!l.bank.trim()||!l.label.trim()||!borrowers.includes(l.borrower)||!dateOk(l.start))throw problem('은행명, 대출명, 대출 시작월을 확인해 주세요.')
  const amount=n=>Number.isSafeInteger(n)&&n>=0&&n<=99999999999
  if(!amount(l.principal)||!l.principal||!amount(l.opening))throw problem('대출 원금은 1원 이상, 기존 상환액은 0원 이상이어야 합니다.')
  if(!Array.isArray(l.payments)||l.payments.length>1500)throw problem('대출 한 건당 최대 1,500건까지 기록할 수 있습니다.')
  const ids=new Set()
  for(const p of l.payments){
   if(!dateOk(p.month)||p.month<l.start)throw problem('상환월은 대출 시작월보다 빠를 수 없습니다.')
   if(!amount(p.amount)||!amount(p.interest)||!(p.amount||p.interest))throw problem('원금 또는 이자를 1원 이상 입력하세요.')
   if(typeof p.note!=='string'||p.note.length>150||typeof p.id!=='string'||ids.has(p.id))throw problem('상환 내역을 확인해 주세요.')
   ids.add(p.id)
  }
  if(paid(l)>l.principal)throw problem('누적 상환 원금이 대출 원금을 '+won(paid(l)-l.principal)+' 초과합니다.')
 }
 function reset(){
  serial++;stop?.();stop=null;items=[];ready=false;failed=false;family='';bank='';showYear=false;period=current()
 }
 function start(hid){
  if(stop&&family===hid&&!failed)return
  reset();family=hid
  const token=serial
  stop=onSnapshot(collection(db,'households',hid,'loans'),{includeMetadataChanges:true},snap=>{
   if(token!==serial||snap.metadata.hasPendingWrites||snap.metadata.fromCache)return
   try{
    const values=snap.docs.map(d=>({...d.data(),id:d.id}))
    values.forEach(validate)
    items=values.sort((a,b)=>a.bank.localeCompare(b.bank,'ko')||a.label.localeCompare(b.label,'ko'))
    ready=true;failed=false
   }catch{failed=true}
   if(active())render()
  },()=>{if(token===serial){failed=true;items=[];if(active())render()}})
 }
 async function persist(old,data){
  if(data)validate(data)
  const token=serial
  const ref=doc(db,'households',family,'loans',old?.id||uid())
  await runTransaction(db,async tx=>{
   const snapshot=await tx.get(ref)
   if(token!==serial)throw problem('로그인 상태를 확인하세요.')
   if(snapshot.exists()!==Boolean(old)||(old&&JSON.stringify(snapshot.data().updatedAt)!==JSON.stringify(old.updatedAt)))throw problem('다른 기기에서 먼저 수정했습니다. 창을 닫고 최신 기록을 확인하세요.')
   if(!data)tx.delete(ref)
   else{
    const {bank,label,borrower,start,opening,principal,payments}=data
    tx.set(ref,{bank,label,borrower,start,opening,principal,payments,createdAt:old?old.createdAt:serverTimestamp(),updatedAt:serverTimestamp()})
   }
  })
  if(token!==serial)return
  if(data&&bank&&bank!==data.bank)bank=''
  if(data&&period<data.start)period=data.start
  $('modal').close();render();toast(data?'저장했습니다.':'삭제했습니다.')
 }
 function remove(l,p){
  const warning=p?printMonth(p.month)+' 상환 내역을 삭제하면 원금 잔액을 다시 계산합니다.':l.bank+' '+l.label+' 대출과 상환 기록 '+l.payments.length+'건이 모두 삭제됩니다.'
  modal(p?'상환 기록 삭제':'대출 삭제','<p>'+esc(warning)+'</p><p>삭제 후에는 복구할 수 없습니다.</p>',async()=>persist(l,p?{...l,payments:l.payments.filter(x=>x.id!==p.id)}:null),'삭제하기')
 }
 function loan(l){
  const recorded=l?paid(l,period)-l.opening:0
  const later=l?paid(l)-paid(l,period):0
  function calculate(){
   const original=$('principal'),balance=$('remaining'),result=$('computedPaid')
   const principal=parseMoney(original),remaining=parseMoney(balance)
   const total=principal-remaining
   let error=''
   if(!original.value||!balance.value)error='두 금액을 모두 입력해 주세요.'
   else if(!original.validity.valid||!balance.validity.valid)error='원 단위로 입력해 주세요.'
   else if(principal<=0)error='빌린 원금은 1원 이상이어야 합니다.'
   else if(remaining<0||remaining>principal)error='남은 원금은 0원부터 빌린 원금까지 입력할 수 있습니다.'
   else if(total<recorded)error='월별로 기록한 상환 원금 '+won(recorded)+'보다 갚은 원금이 적습니다. 상환 내역을 확인해 주세요.'
   else if(remaining<later)error='이후에 기록한 상환 원금 '+won(later)+'보다 잔액이 적습니다.'
   result.textContent=error?'—':won(total)
   $('error').textContent=original.value&&balance.value?error:''
   return {principal,opening:total-recorded,error}
  }
  modal(l?'대출 수정':'대출 추가',`
   <label>은행명<input id="bankName" required maxlength="40" placeholder="예) 우리은행" list="banks" value="${esc(l?.bank||bank)}"></label>
   <datalist id="banks">${[...new Set(items.map(v=>v.bank))].map(b=>option(b,b)).join('')}</datalist>
   <label>대출명<input id="loanName" required maxlength="60" placeholder="예) 주택담보대출" value="${esc(l?.label||'')}"></label>
   <div class="loanPair"><label>대출자<select id="borrower">${borrowers.map((k,i)=>option(k,names[i],l?.borrower||'both')).join('')}</select></label>
   <label>대출 시작월${pickMonth('loanStart',l?.start||period)}</label></div>
   ${field('principal','처음 빌린 원금 (원)',l?.principal)}
   <label>남은 원금 (원)<input id="remaining" required data-loan-amount inputmode="numeric" placeholder="현재 대출 잔액" value="${l?fmt(l.principal-paid(l,period)):''}"></label>
   <div class="line" style="margin-top:16px;padding:14px;background:#e3f2eb;color:#155e4d;border-radius:12px"><b>갚은 원금</b><output id="computedPaid" for="principal remaining" style="font-size:18px;font-weight:700">—</output></div>
   <p>${l?printMonth(period)+' 말 기준입니다. ':''}빌린 원금에서 남은 원금을 빼서 계산합니다. 이자는 제외합니다.</p>
   ${recorded?'<p>갚은 원금에 월별 상환 기록 '+won(recorded)+'이 포함됩니다.</p>':''}
   ${l?'<button class="danger" type="button" id="removeLoan">대출 삭제</button>':''}`,async()=>{
   const {principal,opening,error}=calculate()
   if(error)throw problem(error)
   const data={bank:$('bankName').value.trim(),label:$('loanName').value.trim(),borrower:$('borrower').value,start:$('loanStart').value,principal,opening,payments:l?.payments||[]}
   if(items.some(o=>o.id!==l?.id&&o.bank===data.bank&&o.label===data.label&&o.borrower===data.borrower))throw problem('같은 은행과 대출자에 동일한 이름이 있습니다. 대출명으로 구분해 주세요.')
   await persist(l,data)
  })
  $('principal').required=true
  $('principal').oninput=$('remaining').oninput=calculate
  calculate()
  if(l)$('removeLoan').onclick=()=>remove(l)
 }
 function payment(l,p){
  const available=l.principal-paid(l)+(p?.amount||0)
  modal(p?'상환 기록 수정':'상환 기록 추가',`<p><b>${esc(l.bank)} · ${esc(l.label)}</b><br>입력 가능한 원금 ${won(available)}</p>
   <label>상환월${pickMonth('payMonth',p?.month||period)}</label>
   ${field('repaid','이번에 갚은 원금 (원)',p?.amount)}
   ${field('interest','납부 이자 (원, 선택)',p?.interest)}
   <label>비고<input id="loanNote" maxlength="150" placeholder="예) 중도 상환" value="${esc(p?.note||'')}"></label>
   <p>이자는 원금에서 차감하지 않습니다. 상환 기록은 가계부 지출에 자동으로 추가되지 않습니다.</p>
   ${p?'<button class="danger" type="button" id="removePay">상환 기록 삭제</button>':''}`,async()=>{
   const record={id:p?.id||uid(),month:$('payMonth').value,amount:parseMoney($('repaid')),interest:parseMoney($('interest')),note:$('loanNote').value.trim()}
   const payments=p?l.payments.map(v=>v.id===p.id?record:v):[...l.payments,record]
   await persist(l,{...l,payments})
   period=record.month;render()
  })
  if(p)$('removePay').onclick=()=>remove(l,p)
 }
 function render(){
  if(!active())return
  if(failed){$('app').innerHTML='<div class="card empty">대출 기록을 불러오지 못했습니다. <button id="retryLoans">다시 시도</button></div>';$('retryLoans').onclick=()=>{start(family);render()};return}
  if(!ready){$('app').innerHTML='<div class="empty">대출 기록을 불러오는 중입니다.</div>';return}
  const banks=[...new Set(items.map(l=>l.bank))]
  if(!banks.includes(bank))bank=''
  const list=items.filter(l=>!bank||l.bank===bank),visible=list.filter(l=>l.start<=period)
  const borrowed=add(visible,l=>l.principal),repaid=add(visible,l=>paid(l,period))
  const all=list.flatMap(l=>l.payments.map(p=>({l,p}))).sort((a,b)=>b.p.month.localeCompare(a.p.month))
  const entries=all.filter(({p})=>p.month.startsWith(showYear?period.slice(0,4):period))
  const monthly=all.filter(({p})=>p.month===period)
  const rate=(v,t)=>t?Math.floor(v/t*1000)/10:0
  const years=[...new Set([period,current(),...items.map(l=>l.start),...all.map(({p})=>p.month)].map(m=>+m.slice(0,4)))]
  for(let y=Math.max(1900,Math.min(...years)-3);y<=Math.min(2099,Math.max(...years)+2);y++)if(!years.includes(y))years.push(y)
  const row=l=>{
   const done=paid(l,period),remaining=l.principal-done
   return `<div class="loanRow"><div class="loanTitle"><div><b>${esc(l.label)}</b> <span class="badge">${esc(name(l))}</span><small>${printMonth(l.start)} 시작</small></div>
    <button class="link" data-edit="${items.indexOf(l)}">수정</button></div>
    <div class="loanFigures"><div>대출 원금<b>${won(l.principal)}</b></div><div>누적 상환 원금<b>${won(done)}</b></div><div>남은 원금<b>${won(remaining)}</b></div></div>
    <div class="loanProgress"><div class="meter"><div style="width:${rate(done,l.principal)}%"></div></div><small>${remaining?rate(done,l.principal)+'% 상환':'상환 완료'}</small><button class="ghost" data-repay="${items.indexOf(l)}">＋ 상환 기록</button></div>
    ${l.opening?'<small>기존 상환 원금 '+won(l.opening)+' 포함</small>':''}</div>`
  }
  $('app').innerHTML=`<section class="loans">
   <div class="line top"><div class="loanPeriod"><button class="arrow" id="loanPrev" aria-label="이전 달">‹</button><select aria-label="조회 연도" id="loanYear">${years.sort((a,b)=>b-a).map(y=>option(String(y),y+'년',period.slice(0,4))).join('')}</select><select aria-label="조회 월" id="loanMonth">${Array.from({length:12},(_,i)=>option(String(i+1).padStart(2,'0'),i+1+'월',period.slice(5))).join('')}</select><button class="arrow" id="loanNext" aria-label="다음 달">›</button></div>
   <button class="primary" id="newLoan">＋ 대출 추가</button></div>
   <div class="line loanSub"><span>선택한 달 말 기준 · 이자 제외</span><button class="link" id="loanToday">이번 달로</button></div>
   <div class="rstats"><div><small>남은 대출 원금</small><strong id="loanBalance">${won(borrowed-repaid)}</strong><span>${visible.filter(l=>paid(l,period)<l.principal).length}건 상환 중</span></div>
   <div><small>총 대출 원금</small><strong>${won(borrowed)}</strong><span>${new Set(visible.map(l=>l.bank)).size}개 은행 · ${visible.length}건</span></div>
   <div><small>누적 상환 원금</small><strong id="loanPaid">${won(repaid)}</strong><span>${rate(repaid,borrowed)}% 상환</span></div>
   <div><small>${+period.slice(5)}월 상환 원금</small><strong>${won(add(monthly,r=>r.p.amount))}</strong><span>납부 이자 ${won(add(monthly,r=>r.p.interest))}</span></div></div>
   <div class="line loanHeading"><h2>은행별 대출</h2><select id="bankFilter" aria-label="은행 선택">${option('','전체 은행',bank)+banks.map(b=>option(b,b,bank)).join('')}</select></div>
   <div class="loanList">${banks.map(b=>{
    const group=visible.filter(l=>l.bank===b)
    return group.length?`<section class="card bankGroup"><div class="line bankTop"><h3>${esc(b)}</h3><span>잔액 <b>${won(add(group,l=>l.principal-paid(l,period)))}</b></span></div>${group.map(row).join('')}</section>`:''
   }).join('')||`<div class="card empty"><h3>${items.length?'이 달에는 조회할 대출이 없습니다.':'첫 대출을 등록해 보세요.'}</h3><p>처음 빌린 원금과 남은 원금을 입력하면 갚은 원금을 계산합니다.</p><button class="ghost" id="firstLoan">＋ 대출 추가</button></div>`}</div>
   <section class="card loanHistory"><div class="line"><h2>상환 내역</h2><div class="switch"><button id="onlyMonth" aria-pressed="${!showYear}">${+period.slice(-2)}월</button><button id="fullYear" aria-pressed="${showYear}">${period.slice(0,4)}년 전체</button></div></div>
   <div class="loanSummary">원금 <b>${won(add(entries,r=>r.p.amount))}</b> · 이자 <b>${won(add(entries,r=>r.p.interest))}</b> · 총 납부 <b>${won(add(entries,r=>r.p.amount+r.p.interest))}</b></div>
   ${entries.map(({l,p},i)=>`<button class="payRow" data-payment="${i}"><span>${p.month.replace('-','.')}</span><span>${esc(l.bank)} · ${esc(l.label)}<small>${esc(name(l))} ${esc(p.note)}</small></span><span>원금 ${won(p.amount)}<small>이자 ${won(p.interest)}</small></span><span>수정</span></button>`).join('')||'<div class="empty">선택한 기간에 등록한 상환 기록이 없습니다.</div>'}</section>
   <footer>상환 내역은 가계부 지출과 별도로 관리합니다. 기존 상환 원금은 누적액에만 포함됩니다.</footer></section>`
  function select(m){if(dateOk(m)){period=m;render()}}
  $('loanYear').onchange=$('loanMonth').onchange=()=>select($('loanYear').value+'-'+$('loanMonth').value)
  $('loanToday').onclick=()=>select(current())
  $('loanPrev').onclick=()=>select(shift(period,-1));$('loanNext').onclick=()=>select(shift(period,1))
  $('bankFilter').onchange=e=>{bank=e.target.value;render()}
  $('newLoan').onclick=()=>loan()
  if($('firstLoan'))$('firstLoan').onclick=()=>loan()
  $('onlyMonth').onclick=()=>{showYear=false;render()};$('fullYear').onclick=()=>{showYear=true;render()}
  document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>loan(items[b.dataset.edit]))
  document.querySelectorAll('[data-repay]').forEach(b=>b.onclick=()=>payment(items[b.dataset.repay]))
  document.querySelectorAll('[data-payment]').forEach(b=>b.onclick=()=>{const {l,p}=entries[b.dataset.payment];payment(l,p)})
 }
 return {start,reset,render}
}
