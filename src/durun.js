import {makeLoans} from './loans.js?v=2'
import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js'
import {getAuth,GoogleAuthProvider,onAuthStateChanged,signInWithPopup,signOut} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js'
import {getFirestore,doc,collection,getDoc,getDocsFromServer,runTransaction,onSnapshot,serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js'
import {firebaseConfig} from '../firebase-config.js'
import {activeEntry,recurringOccurrences} from './model.js?v=ledger-20261230'
const app=initializeApp(firebaseConfig),auth=getAuth(app),db=getFirestore(app)
let skips={},records=[],rules=[],stops=[],family,session=0,version=0
const stamp=r=>r?.updatedAt?.seconds!=null
 ? [r.updatedAt.seconds,r.updatedAt.nanoseconds].join(':') : JSON.stringify(r?.updatedAt??null)
const ledgerDocs=snap=>snap.docs.map(d=>({...d.data(),id:d.id})).filter(r=>activeEntry(r,r.date))
const problem=message=>Object.assign(Error(message),{status:400})
function gate(message,action){
 $('modal').close();$('fields').replaceChildren();$('account').replaceChildren()
 $('app').hidden=false
 $('app').innerHTML='<section class="welcome"><div class="homeArt">'+$('art').innerHTML+'</div><h1>가계부</h1><p>'+esc(message)+'</p><button class="primary" id="google">'+(action?'Google로 로그인':'로그아웃')+'</button><a href="?classic">클래식 화면</a></section>'
 $('google').onclick=async()=>{try{if(action)await signInWithPopup(auth,new GoogleAuthProvider());else await signOut(auth)}catch{toast('로그인 창을 확인하고 다시 시도해 주세요.')}}
}
let loanView=false
function detach(){
 paymentView='all';foldedSheets.clear()
 textObserver.disconnect()
 loanView=false;loans.reset();$('loans').classList.remove('active')
 ++session;++gen;stops.forEach(fn=>fn());stops=[];records=[];rules=[];skips={};family=null
 state=draft=null;logged=dirty=writing=historyView=false;document.body.classList.remove('writing')
 $('overview').classList.add('active');$('history').classList.remove('active');$('write').classList.remove('active')
 $('app').replaceChildren();$('account').replaceChildren();$('modal').close();$('fields').replaceChildren()
}
function account(){
 $('account').innerHTML='<a class="link" href="?classic">클래식 화면</a><button class="ghost" id="exit">로그아웃</button>'
 $('exit').onclick=async()=>{if(!busy&&guard())try{await signOut(auth)}catch{toast('로그아웃하지 못했습니다.')}}
}
function startAuth(){
 onAuthStateChanged(auth,async u=>{
 detach()
 if(!u)return gate('두 분의 Google 계정으로 로그인해 함께 기록하세요.',true)
 const id=session
 function denied(){if(id===session){detach();gate('가계부 접근 권한과 네트워크 연결을 확인하세요.',false)}}
 try{
 const access=await getDoc(doc(db,'allowedUsers',u.uid))
 if(id!==session)return
 const hid=access.data()?.householdId
 if(!hid)return denied()
 const home=(await getDoc(doc(db,'households',hid))).data()
 if(id!==session)return
 if(!home?.members?.includes(u.uid))return denied()
 user=home.ownerUid===u.uid?0:1
 skips=home.recurringSkips||{}
 family=hid
 const ready=new Set()
 for(const key of ['transactions','recurringRules']){
 stops.push(onSnapshot(collection(db,'households',hid,key),{includeMetadataChanges:true},snap=>{
 if(id!==session||snap.metadata.hasPendingWrites||snap.metadata.fromCache)return
 const values=ledgerDocs(snap)
 if(key==='transactions')records=values;else rules=values
 ready.add(key);version++
 if(ready.size!==2)return
 if(!logged){logged=true;account();load(month)}
 else if(!busy&&!dirty&&!$('modal').open&&!document.activeElement.matches('input,textarea,select'))load(month,true)
 },denied))
 }
 }catch{denied()}
 })
}
function read(m){
 const source=[...records,...recurringOccurrences(rules,records,m,skips)]
 .filter(r=>r.date.slice(0,7)===m&&r.type!=='transfer')
 .sort((a,b)=>(a.sortOrder??1e9)-(b.sortOrder??1e9)||a.date.localeCompare(b.date))
 const rows=[],pay=[0,0],income=[[],[]],original=new Map()
 for(const r of source){
 const person=r.person==='s'?1:0,category=r.category||''
 const refund=r.type==='income'&&category.startsWith('환불/')
 if(r.type==='income'&&!refund){pay[person]+=r.amount;income[person].push(r);continue}
 const label=category.replace(/^환불\//,'')
 const w=label.startsWith('공동/')?2:person
 const cat=label.replace(/^공동\//,'')
 const c=cats.includes(cat)?cats.indexOf(cat):/카드/.test(r.title)?16:r.type==='savings'?13:r.type.startsWith('loan')?12:15
 const schedule=/\|일정(\d+)$/.exec(r.paymentMethod||'')
 const day=schedule?Number(schedule[1]):r.virtual?r.day:Number(r.date.slice(-2))
 rows.push({id:r.id,t:r.title,v:refund?-r.amount:r.amount,c,w,day,date:r.date,bank:r.account||'',note:r.memo||'',paid:!!r.paid})
 original.set(r.id,r)
 }
 return {rev:version,data:{pay,rows},original,income,ruleById:new Map(rules.map(r=>[r.id,r]))}
}
// Assign ranks only within sheets where the user moved a row.
function sheetRanks(data){
 const ranks=new Map()
 for(const w of [0,1,2]){
 const group=data.rows.filter(r=>r.w===w)
 if(group.some(r=>r.moved))group.forEach((r,i)=>ranks.set(r.id,(i+1)*10))
 }
 return ranks
}
function changes(data){
 const ranks=sheetRanks(data)
 const ops=[],before=new Map(state.data.rows.map(r=>[r.id,r])),newIds=new Set(data.rows.map(r=>r.id))
 function push(old,id,value){
 if(old?.recurringRuleId&&(!value||('date' in value&&value.date!==old.date)))throw problem('반복 거래 삭제와 일정 변경은 클래식 화면에서 해 주세요.')
 const key=old?.virtual?old.recurringRuleId+'_'+old.date.slice(0,7):id
 ops.push({old,key,value,rule:old?.virtual?state.ruleById.get(old.recurringRuleId):null})
 }
 for(const r of before.values())if(!newIds.has(r.id))push(state.original.get(r.id),r.id,null)
 for(const [i,row] of data.rows.entries()){
 const prior=before.get(row.id),old=state.original.get(row.id),rank=ranks.get(row.id)
 const {moved,...fields}=row
 if(JSON.stringify(prior)===JSON.stringify(fields)){
 if(rank!=null&&rank!==old.sortOrder)push(old,row.id,old.virtual?{amount:old.amount,sortOrder:rank}:{sortOrder:rank})
 continue
 }
 const rawCategory=prior&&row.c===prior.c?(old.category||'').replace(/^환불\//,'').replace(/^공동\//,''):cats[row.c]
 const category=(row.v<0?'환불/':'')+(row.w===2?'공동/':'')+(rawCategory||cats[row.c])
 const method=(old?.paymentMethod||'').replace(/\|일정\d+$/,'')|| (row.c===16?'카드':'')
 const paymentMethod=method+(row.day!=null&&row.day!==Number(row.date.slice(-2))?'|일정'+row.day:'')
 if(category.length>80||paymentMethod.length>80||row.note?.length>150)throw problem('항목과 결제 수단은 80자, 비고는 150자 이내로 입력하세요.')
 const value={person:row.w===2?(old?.person||'y'):row.w===1?'s':'y',type:row.v<0?'income':old&&old.type!=='income'?old.type:'expense',
 title:row.t.trim(),amount:Math.abs(row.v),date:row.date,category,paymentMethod,account:row.bank||'',memo:row.note||'',paid:!!row.paid,
 paidDate:row.paid?(old?.paidDate||today()):'',recurringRuleId:old?.recurringRuleId||'',...(rank!=null?{sortOrder:rank}:old?.sortOrder!=null?{sortOrder:old.sortOrder}:!old?{sortOrder:900000000+i}:{})}
 push(old,row.id,value)
 }
 for(const i of [0,1]){
 if(data.pay[i]===state.data.pay[i])continue
 const person=i?'s':'y',id=(month.startsWith('2027-')?'durun_salary_v2_':'durun_salary_')+month+'_'+person
 const entries=state.income[i],existing=entries.find(x=>x.id===id)||entries.find(x=>/^(월급|급여|월급 수령)$/.test(x.title))
 const amount=data.pay[i]-state.data.pay[i]+(existing?.amount||0)
 if(amount<0)throw problem('기존 수입보다 낮은 금액은 클래식 화면에서 해당 수입을 수정하세요.')
 push(existing,existing?.id||id,existing?{amount}:{person,type:'income',title:'월급',amount,date:payday(),category:'급여',paymentMethod:'',account:'',memo:'',paid:true,paidDate:payday(),recurringRuleId:''})
 }
 return ops
}
async function saveData(data){
 const id=session
 const ops=changes(data)
 if(!ops.length)return read(month)
 if(ops.length>240)throw problem('한 번에 최대 240개 항목을 저장할 수 있습니다.')
 const txs=collection(db,'households',family,'transactions'),logs=collection(db,'households',family,'auditLogs')
 const actorUid=auth.currentUser.uid
 await runTransaction(db,async tx=>{
 const refs=ops.map(op=>doc(db,'households',family,'transactions',op.key))
 const snapshots=await Promise.all(refs.map(ref=>tx.get(ref)))
 const sources=await Promise.all(ops.map(({rule})=>rule?tx.get(doc(db,'households',family,'recurringRules',rule.id)):null))
 if(session!==id)throw problem('로그인 상태가 바뀌었습니다.')
 ops.forEach(({old,value,rule},i)=>{
 const found=snapshots[i],exists=old&&!old.virtual
 if(old?.virtual&&(!sources[i]?.exists()||stamp(sources[i].data())!==stamp(rule)))throw problem('반복 거래 설정이 변경됐습니다. 최신 내역을 확인하세요.')
 if(found.exists()!==!!exists||(exists&&stamp(found.data())!==stamp(old)))throw problem('다른 기기에서 먼저 저장했습니다. 최신 내역을 확인하세요.')
 if(!value)tx.delete(refs[i])
 else if(exists)tx.update(refs[i],{...value,updatedAt:serverTimestamp()})
 else{
 const payload=old?.virtual?{person:old.person,type:old.type,title:old.title,date:old.date,category:old.category,paymentMethod:old.paymentMethod,account:old.account,memo:old.memo,paid:false,paidDate:'',recurringRuleId:old.recurringRuleId,...value}:value
 tx.set(refs[i],{...payload,createdAt:serverTimestamp(),updatedAt:serverTimestamp()})
 }
 tx.set(doc(logs),{actorUid,action:!value?'삭제':exists?'수정':'등록',target:'가계부 기록',summary:(month+' · '+(value?.title||old?.title||'월급')).slice(0,150),createdAt:serverTimestamp()})
 })
 })
 if(session!==id)throw problem('로그인 상태가 바뀌었습니다.')
 // A metadata event or a change in another month does not identify this commit.
 const afterCommit=version
 const snapshot=await getDocsFromServer(txs)
 if(session!==id)throw problem('로그인 상태가 바뀌었습니다.')
 if(version===afterCommit){records=ledgerDocs(snapshot);version++}
 return read(month)
}



const $=id=>document.getElementById(id)
const cats=['식비','주거·공과금','교통·차량','생활용품','카페·간식','쇼핑·미용','통신·구독','보험','건강·의료','교육·육아','여행·여가','경조사','대출 상환','저축·투자','반려동물','기타','신용카드']
const colors=['#3182f6','#5d78d9','#43b4e9','#8871e6','#b87d51','#d08091','#538895','#698c54','#ca6d51','#597db0','#9471aa','#88a958','#627d87','#328678','#e39a52','#99a6a1','#3969a6']
const paths={plus:'M12 5v14M5 12h14',prev:'M15 6l-6 6 6 6',next:'M9 6l6 6-6 6',edit:'M4 20l4-1L20 7l-4-4L4 15zM13 6l4 4',wallet:'M20 9V6H5a2 2 0 010-4h12v4M3 4v14q0 2 2 2h15v-5M21 10h-6v5h6z',0:'M4 3v6q0 4 4 4t4-4V3M8 3v18M19 21V3q-5 3-4 11h4',1:'M3 11l9-8 9 8M5 10v11h14V10M10 21v-7h4v7',2:'M3 16v-5l3-7h12l3 7v6H3ZM3 10h18M6 17v3m12-3v3M7 14h1m8 0h1',3:'M3 4h2l3 12h10l3-9H6M9 20h1m7 0h1',4:'M3 8h14v7q0 5-7 5t-7-5zM17 9q8 0 2 6h-2M7 3v2m5-2v2',5:'M4 8h16l1 13H3zM8 11V7a4 4 0 018 0v4',etc:'M5 4h14v17l-4-2-3 2-3-2-4 2ZM9 9h6m-6 5h4'}
const icon=(k,size=18)=>'<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+(paths[k]||paths.etc)+'"/></svg>'
const esc=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const won=n=>n.toLocaleString('ko-KR')+'원',sum=rows=>rows.reduce((a,r)=>a+r.v,0),pad=n=>String(n).padStart(2,'0')
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date())
function shift(m,n){const [y,k]=m.split('-').map(Number);return new Date(Date.UTC(y,k-1+n,1)).toISOString().slice(0,7)}
const current=()=>today().slice(0,7)
let month=current(),names=['남편','아내','공동'],user=0,state,historyView=false,gen=0,timer,busy=false,logged=false
const end=()=>billDate(month,31),start=()=>month+'-01',payday=()=>month+'-25'
let writing=false,dirty=false,draft
const uid=()=>crypto.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
const fmt=n=>n.toLocaleString('ko-KR')
function billDate(m,d){
 const last=new Date(Date.UTC(+m.slice(0,4),+m.slice(5),0)).getUTCDate()
 return m+'-'+pad(Math.min(d||1,last))
}
function guard(){return !dirty||confirm('저장하지 않은 변경 사항을 버릴까요?')}
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}})
$('write').onclick=()=>{if(!logged||!state||writing||busy)return;loanView=false;writing=true;load(current())}
function mark(){dirty=true;++gen;$('savebook').disabled=false;$('unsaved').textContent='저장 전 변경 사항';$('unsaved').className='dirty';updateNumbers()}
let paymentView='all'
const foldedSheets=new Set()
function setPaymentView(mode){
 paymentView=mode
 document.querySelectorAll('[data-view-paid]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.viewPaid===mode)))
 $('hidePaid').checked=mode==='open'
 updateNumbers()
}
function foldSheet(w,fold){
 if(fold)foldedSheets.add(w);else foldedSheets.delete(w)
 $('section'+w).hidden=fold
 $('fold'+w).setAttribute('aria-expanded',String(!fold))
}
function revealRows(groups){
 for(const w of groups)foldSheet(w,false)
 if(paymentView!=='all')setPaymentView('all')
}
function updateNumbers(){
 const income=draft.pay[0]+draft.pay[1],spent=sum(draft.rows)
 const amounts=[income,spent,sum(draft.rows.filter(r=>!r.paid)),income-spent]
 amounts.forEach((v,i)=>$('stat'+i).textContent=won(v))
 for(let w=0;w<3;w++){
 const rows=draft.rows.filter(r=>r.w===w),s=sum(rows)
 const list=$('lines'+w)
 const visible=[]
 for(const el of list.children){
 el.hidden=paymentView!=='all'&&el.classList.contains('isPaid')!==(paymentView==='paid')
 if(!el.hidden)visible.push(el)
 }
 visible.forEach((el,i)=>{
 el.querySelector('[data-move="-1"]').disabled=i===0
 el.querySelector('[data-move="1"]').disabled=i===visible.length-1
 })
 $('empty'+w).hidden=visible.length>0
 $('empty'+w).textContent=rows.length?'조건에 맞는 지출이 없어요.':'등록된 지출이 없어요.'
 $('sub'+w).textContent=won(s);$('count'+w).textContent=(paymentView==='all'?'':visible.length+' / ')+rows.length+'건'
 $('card'+w).textContent=won(sum(rows.filter(r=>r.c===16)))
 $('pending'+w).textContent=won(sum(rows.filter(r=>!r.paid)))
 if(w<2)$('net'+w).textContent=won(draft.pay[w]-s)
 }
}
function sheet(w){
 return `<section class="sheet s${w}"><h2><button type="button" class="fold" id="fold${w}" aria-expanded="true" aria-controls="section${w}"><span>${+month.slice(5)}월 ${esc(names[w])} 지출 <small id="count${w}"></small></span><b id="sub${w}"></b>${icon('next',16)}</button></h2>
 <div id="section${w}">
 <div class="columnHead" aria-hidden="true">
 <div class="entryMain"><span>내용</span><span>금액 (원)</span><span>은행</span><span>납부 여부</span></div>
 <div class="entryExtra"><span>항목</span><span>결제일</span><span>비고</span><span>순서 · 삭제</span></div>
 </div>
 <div id="lines${w}"></div><div class="noMatches" id="empty${w}" hidden></div><div class="addrow"><button data-new="${w}" data-card="1">＋ 카드 추가</button><button data-new="${w}">＋ 일반 지출</button></div>
 <div class="bookfoot"><div>카드 합계 <b id="card${w}"></b></div><div>미완료 <b id="pending${w}"></b></div>
 ${w===2?'':`<label>월급 등 수입 (원)<input class="salarybox" inputmode="numeric" value="${fmt(draft.pay[w])}" data-pay="${w}"></label><div class="net">개인 잔액 <b id="net${w}"></b></div>`}</div></div></section>`
}
function fitText(el){
 el.style.height='auto'
 el.style.height=(el.scrollHeight+2)+'px'
}
const textWidths=new WeakMap()
const textObserver=new ResizeObserver(entries=>{
 for(const {target,contentRect} of entries){
 if(textWidths.get(target)===contentRect.width)continue
 textWidths.set(target,contentRect.width);fitText(target)
 }
})
function paintRow(r){
 const el=document.createElement('div'),day=r.day??Number(r.date.slice(-2))
 el.className='brow item';el.dataset.id=r.id
 el.classList.toggle('isPaid',!!r.paid)
 el.innerHTML=`<div class="entryMain">
 <div class="n"><small>내용</small><textarea rows="1" data-f="t" aria-label="내용" maxlength="100" placeholder="${r.c===16?'카드명':'내용'}">${esc(r.t)}</textarea></div>
 <div class="v"><small>금액 (원)</small><input data-f="v" aria-label="금액" inputmode="numeric" placeholder="0" value="${r.v?fmt(r.v):''}"></div>
 <div class="b"><small>은행</small><textarea rows="1" data-f="bank" aria-label="은행" maxlength="80" placeholder="은행명">${esc(r.bank||'')}</textarea></div>
 <div class="p"><small>납부 여부</small><select data-f="paid" aria-label="납부 여부" class="${r.paid?'done':''}">${options(['미완료','완료'],r.paid?1:0)}</select></div>
 </div><div class="entryExtra">
 <div class="category"><small>항목</small><select aria-label="항목" data-f="c" class="${r.c===16?'credit':''}">${options(cats,r.c)}</select></div>
 <div class="d"><small>결제일</small><select data-f="day" aria-label="결제일">${options(['미정',...Array.from({length:31},(_,i)=>i+1+'일')],day)}</select></div>
 <div class="m"><small>비고</small><textarea rows="1" data-f="note" aria-label="비고" maxlength="150" placeholder="${r.c===16?'일시불, 할부 내역':'메모 입력'}">${esc(r.note||'')}</textarea></div><div class="rowActions">
 <button type="button" data-move="-1" title="위로 이동" aria-label="위로 이동">↑</button>
 <button type="button" data-move="1" title="아래로 이동" aria-label="아래로 이동">↓</button>
 <button type="button" class="remove"  title="행 삭제" aria-label="행 삭제"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg></button></div></div>`
 const list=$('lines'+r.w)
 list.append(el)
 for(const button of el.querySelectorAll('[data-move]'))button.onclick=()=>{
 const up=button.dataset.move==='-1'
 let neighbor=up?el.previousElementSibling:el.nextElementSibling
 while(neighbor?.hidden)neighbor=up?neighbor.previousElementSibling:neighbor.nextElementSibling
 if(!neighbor||busy)return
 const i=draft.rows.indexOf(r),j=draft.rows.findIndex(row=>row.id===neighbor.dataset.id)
 if(i<0||j<0||draft.rows[j].w!==r.w)return
 const other=draft.rows[j]
 draft.rows[i]=other;draft.rows[j]=r
 other.moved=r.moved=true
 // Swap only the two visible rows, keeping filtered rows in their slots.
 const marker=document.createComment('')
 el.replaceWith(marker);neighbor.replaceWith(el);marker.replaceWith(neighbor)
 mark()
 const focus=button.disabled?el.querySelector('[data-move]:enabled'):button
 focus?.focus({preventScroll:true})
 el.scrollIntoView({block:'nearest'})
 }
 el.querySelectorAll('textarea').forEach(field=>textObserver.observe(field))
 el.querySelector('.remove').onclick=()=>{if((r.t||r.v||r.note)&&!confirm('이 행을 삭제할까요?'))return;draft.rows=draft.rows.filter(x=>x!==r);el.querySelectorAll('textarea').forEach(field=>textObserver.unobserve(field));el.remove();mark()}
 el.oninput=e=>{
 const x=e.target,f=x.dataset.f
 if(f==='c'){r.c=+x.value;x.classList.toggle('credit',r.c===16)}
 else if(f==='day'){r.day=+x.value;r.date=billDate(month,r.day)}
 else if(f==='paid'){r.paid=x.value==='1';x.classList.toggle('done',r.paid);el.classList.toggle('isPaid',r.paid)}
 else if(f==='v'){r.v=parseMoney(x)}
 else {r[f]=x.value;if(x.matches('textarea'))fitText(x)}
 mark()
 }
}
function parseMoney(x){
 const v=x.value.replace(/[₩원,\s]/g,'')
 const valid=v===''||/^-?\d{1,11}$/.test(v)
 const negative=Number(v)<0&&x.matches('[data-pay],#p0,#p1')
 x.setCustomValidity(!valid?'원 단위 숫자 11자리 이내로 입력하세요.':negative?'월급은 0원 이상으로 입력해 주세요.':'')
 return valid&&!negative?Number(v):0
}
const amountSelector='input[data-pay],input[data-f="v"],#p0,#p1,#value,input[data-loan-amount]'
function formatAmount(x){
 const raw=x.value,n=parseMoney(x)
 if(x.validity.customError)return
 const display=raw.replace(/[₩원,\s]/g,'')?fmt(n):''
 if(display===raw)return
 // Keep the same number of digits to the right of the cursor.
 let remaining=raw.slice(x.selectionStart).replace(/\D/g,'').length
 let pos=display.length
 while(pos&&remaining){if(/\d/.test(display[--pos]))remaining--}
 if(x.selectionStart===0)pos=0
 x.value=display
 x.setSelectionRange(pos,pos)
}
document.addEventListener('beforeinput',e=>{
 const x=e.target
 if(!x.matches(amountSelector)||x.selectionStart!==x.selectionEnd||e.isComposing)return
 const p=x.selectionStart
 if(e.inputType==='deleteContentBackward'&&x.value[p-1]===',')x.setSelectionRange(p-1,p-1)
 if(e.inputType==='deleteContentForward'&&x.value[p]===',')x.setSelectionRange(p+1,p+1)
})
document.addEventListener('input',e=>{
 if(!e.isComposing&&e.target.matches(amountSelector))formatAmount(e.target)
},true)
document.addEventListener('compositionend',e=>{
 if(e.target.matches(amountSelector))formatAmount(e.target)
})
function renderBook(){
 const [y,k]=month.split('-');draft=JSON.parse(JSON.stringify(state.data))
 $('app').innerHTML=`<div class="book"><div class="line top"><div><div class="center"><h1>${y}년 ${+k}월</h1><button class="arrow" id="prev" aria-label="이전 달">${icon('prev')}</button><button class="arrow" id="next" aria-label="다음 달">${icon('next')}</button></div><span class="period">${start().replaceAll('-','.')} ~ ${end().replaceAll('-','.')}</span></div><button class="ghost" id="csv">CSV 저장 ↓</button></div>
 <div class="totals">${['합산 수입','총지출','미완료 금액','남은 금액'].map((t,i)=>'<div><small>'+t+'</small><b id="stat'+i+'"></b></div>').join('')}</div>
 <div class="guide"><span>카드별 청구액은 한 줄씩 입력하세요. 비고에 적은 금액은 합산되지 않아요.</span><div class="center" style="flex-wrap:wrap"><button class="ghost" id="template">기본 항목 넣기</button><button class="ghost" id="repeat">지난달 항목 불러오기</button></div></div>
 <div class="viewControls"><div class="switch" role="group" aria-label="납부 상태 필터"><button data-view-paid="all">전체</button><button data-view-paid="open">미완료</button><button data-view-paid="paid">완료</button></div>
 <label><input id="hidePaid" type="checkbox">완료 숨기기</label><small>합계는 전체 내역 기준입니다.</small></div>
 <div class="sheets">${[0,1,2].map(sheet).join('')}</div>
 <div class="writebar"><div><small id="unsaved">저장된 상태</small><button class="link" id="reset">되돌리기</button><button class="primary" id="savebook" disabled>변경 저장</button></div></div>
 <small>남은 금액은 납부 여부와 관계없이 전체 지출을 뺀 금액입니다. 개인 잔액에는 공동 지출을 포함하지 않습니다. 결제일이 없는 달에는 말일을 적용합니다.</small></div>`
 draft.rows.forEach(paintRow)
 for(const w of [0,1,2]){
 foldSheet(w,foldedSheets.has(w))
 $('fold'+w).onclick=()=>foldSheet(w,!foldedSheets.has(w))
 }
 document.querySelectorAll('[data-view-paid]').forEach(btn=>btn.onclick=()=>setPaymentView(btn.dataset.viewPaid))
 $('hidePaid').onchange=e=>setPaymentView(e.target.checked?'open':'all')
 setPaymentView(paymentView)
 $('prev').onclick=()=>load(shift(month,-1));$('next').onclick=()=>load(shift(month,1))
 $('csv').onclick=()=>csv(draft)
 $('reset').onclick=()=>{if(guard()){dirty=false;render()}}
 document.querySelectorAll('[data-new]').forEach(btn=>btn.onclick=()=>{
 const r={id:uid(),w:+btn.dataset.new,c:btn.dataset.card?16:15,t:'',day:25,date:payday(),bank:'',paid:false,note:'',v:0}
 revealRows([r.w]);draft.rows.push(r);paintRow(r);mark();$('lines'+r.w).lastElementChild.querySelector('[data-f=t]').focus()
 })
 document.querySelectorAll('[data-pay]').forEach(x=>x.oninput=()=>{draft.pay[+x.dataset.pay]=parseMoney(x);mark()})
 const book=document.querySelector('.book')
 book.onfocusin=e=>{if(e.target.matches(amountSelector)&&e.target.value==='0')e.target.select()}
 $('template').onclick=()=>{
 if(!confirm('금액 없이 카드와 고정 지출 항목만 추가할까요? 같은 이름의 기존 항목은 유지합니다.'))return
 const templates=[[['현대카드',16],['신한카드',16],['보험',7],['교통비',2]],[['삼성카드',16],['통신비',6],['보험',7],['관리비',1]]]
 let added=0
 templates.forEach((group,w)=>group.forEach(([t,c,day=25])=>{
 if(draft.rows.some(r=>r.w===w&&r.t.trim()===t))return
 const r={w,t,c,day,date:billDate(month,day),bank:'',note:'',paid:false,v:0,id:uid()}
 draft.rows.push(r);paintRow(r);added++
 }))
 if(added){revealRows([0,1]);mark()}
 toast(added?added+'개 항목을 추가했습니다. 금액 입력 후 변경 저장을 눌러 주세요.':'기본 항목이 모두 있습니다.')
 }
 $('repeat').onclick=async()=>{
 if(busy)return
 busy=true;book.inert=true
 try{
 const prev=shift(month,-1),past=(read(prev)).data
 const missing=past.rows.filter(r=>!draft.rows.some(q=>q.w===r.w&&q.t.trim()===r.t.trim()))
 if(!missing.length){toast('새로 가져올 지난달 항목이 없습니다.');return}
 if(!confirm('지난달 항목 '+missing.length+'건을 추가할까요? 카드 금액과 비고는 비우고 일반 지출은 금액을 유지합니다. 납부 여부는 미완료로 시작합니다.'))return
 revealRows(new Set(missing.map(r=>r.w)))
 for(const row of missing){const d=row.day??+row.date.slice(-2),r={...row,id:uid(),paid:false,v:row.c===16?0:row.v,note:'',day:d,date:billDate(month,d)};draft.rows.push(r);paintRow(r)}mark()
 }catch(e){onError(e)}finally{book.inert=false;busy=false}
 }
 $('savebook').onclick=async()=>{
 if(busy)return
 for(const x of book.querySelectorAll('input,textarea')){
 if(!x.validity.valid||(x.dataset.f==='t'&&!x.value.trim())){
 revealRows([0,1,2])
 if(!x.reportValidity())return
 }
 if(x.dataset.f==='t'&&!x.value.trim()){x.focus();toast('카드명 또는 지출 내용을 입력해 주세요.');return}
 }
 busy=true;book.inert=true
 try{await commit(draft)}catch(e){onError(e)}finally{busy=false;book.inert=false}
 }
}
function toast(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,4000)}
function onError(e){
 const msg=e.status?e.message:'가계부 처리에 실패했습니다. 인터넷 연결과 접근 권한을 확인하세요.'
 if($('modal').open)$('error').textContent=msg;else toast(msg)
}
async function load(m,quiet=false){
 if(!logged||busy||$('modal').open||!/^20\d\d-/.test(m))return
 if(dirty&&(quiet||!guard()))return
 const g=++gen
 try{const next=read(m)
 if(g!==gen||$('modal').open||busy||!logged)return
 if(quiet&&state&&next.rev===state.rev)return
 dirty=false;month=m;state=next;render()
 }catch(e){onError(e)}
}
const loans=makeLoans({db,$,esc,won,fmt,uid,current,shift,modal,toast,parseMoney,problem,names,active:()=>logged&&loanView})
$('loans').onclick=()=>{
 if(!state||!logged||busy||!guard())return
 dirty=false;writing=historyView=false;loanView=true;loans.start(family);render()
}
function render(){
 textObserver.disconnect()
 $('loans').classList.toggle('active',loanView)
 if(loanView){
  document.body.classList.remove('writing')
  for(const k of ['overview','history','write'])$(k).classList.remove('active')
  return loans.render()
 }
 document.body.classList.toggle('writing',writing)
 $('app').hidden=false
 $('write').classList.toggle('active',writing)
 if(writing){$('overview').classList.remove('active');$('history').classList.remove('active');return renderBook()}

 const {pay,rows}=state.data,income=pay[0]+pay[1],spent=sum(rows),balance=income-spent,ratio=income?Math.round(spent/income*1000)/10:0
 const [y,k]=month.split('-'),next=shift(month,1)
 $('app').hidden=false
 $('overview').classList.toggle('active',!historyView);$('history').classList.toggle('active',historyView)
 if(historyView)return renderReport()
 $('app').innerHTML=`<div class="line top"><div><div class="center"><h1>${y}년 ${+k}월</h1><button class="arrow" id="prev" aria-label="이전 달">${icon('prev')}</button><button class="arrow" id="next" aria-label="다음 달">${icon('next')}</button></div><span class="period">${start().replaceAll('-','.')} ~ ${end().replaceAll('-','.')}</span></div><button class="primary" id="add">${icon('plus',20)} 지출 추가</button></div>`+
 `<section class="grid"><div class="card hero">${$('art').innerHTML}<div><h3 class="center">${icon('wallet',21)} 남은 금액</h3><div class="money ${balance<0?'neg':''}">${balance.toLocaleString('ko-KR')}<span>원</span></div></div><div class="track"><div class="stats"><div class="line">합산 수입 <b>${won(income)}</b></div><div class="line">총지출 <b>${won(spent)}</b></div></div><div class="meter"><div style="width:${Math.min(100,Math.max(0,ratio))}%"></div></div><small>${income?'수입의 '+ratio+'% 사용':'월급을 입력해 주세요'}</small></div></div>
 <div class="card summary"><div class="line"><h2>월별 수입</h2><button class="link" id="pay">${icon('edit',16)} 월급 입력</button></div>${pay.map((p,i)=>`<div class="row"><span class="who"><span class="avatar p${i}">${esc(names[i][0])}</span>${esc(names[i])}</span><b>${won(p)}</b></div>`).join('')}<div class="line detail">${names.map((name,i)=>`<div><small>${esc(name)} 지출</small><b>${won(sum(rows.filter(r=>r.w===i)))}</b></div>`).join('')}</div></div></section>`+
 `<section><div id="list"></div></section>
 <footer class="line"><span>매월 1일~말일 기준 · 카드 상세와 내부 이체 제외 · 저축과 대출 원금 포함</span><button class="link" id="csv">이번 달 CSV 저장 ↓</button></footer>`
 $('prev').onclick=()=>load(shift(month,-1));$('next').onclick=()=>load(next);$('add').onclick=()=>expense()
 $('pay').onclick=salary
 $('csv').onclick=csv;list()
}
function view(flag){if(!state||!logged||busy||!guard())return;dirty=false;loanView=false;writing=false;historyView=flag;render()}
$('overview').onclick=()=>view(false);$('history').onclick=()=>view(true)
const percent=(value,total)=>total>0?(Math.round(1000*value/total)/10)+'%':'—'
let breakdown='category'
function renderReport(){
 const {rows,pay}=state.data
 const income=pay[0]+pay[1],spent=sum(rows),has=rows.length>0
 const months=Array.from({length:6},(_,i)=>{
  const m=shift(month,i-5),data=read(m).data.rows
  return {m,n:data.length,v:sum(data)}
 })
 const prev=months[4],change=spent-prev.v,compare=has&&prev.n>0
 const maximum=Math.max(1,...months.map(x=>Math.abs(x.v)))
 const groups=names.map((name,i)=>({name,color:['#3182f6','#6cc4fc','#5968cb'][i],v:sum(rows.filter(r=>r.w===i))}))
 const base=items=>items.reduce((t,g)=>t+Math.max(0,g.v),0)
 const positive=base(groups),open=rows.filter(r=>!r.paid)
 const delta=compare?(change===0?'변동 없음':won(Math.abs(change))+(change>0?' 증가':' 감소')):has?'전월 기록 없음':'이번 달 기록 없음'
 const biggest=cats.map((name,i)=>({name,v:sum(rows.filter(r=>r.c===i))})).sort((a,b)=>b.v-a.v)[0]
 let hint=!has?'아직 지출을 입력하지 않았습니다. 월별 작성에서 내역을 추가해 주세요.':biggest.v>0?'가장 큰 지출은 <b>'+biggest.name+' '+won(biggest.v)+'</b>입니다.':'환불을 반영한 이번 달 순지출은 '+won(spent)+'입니다.'
 if(compare&&change!==0){
  const previous=read(prev.m).data.rows
  const driver=cats.map((name,i)=>({name,diff:sum(rows.filter(r=>r.c===i))-sum(previous.filter(r=>r.c===i))}))
   .sort((a,b)=>Math.sign(change)*(b.diff-a.diff))[0]
  hint+=' 전월보다 가장 많이 '+(change>0?'늘어난':'줄어든')+' 항목은 <b>'+driver.name+'</b>입니다. ('+(driver.diff>0?'+':'')+won(driver.diff)+')'
 }
 $('app').innerHTML=`<section class="report">
 <div class="line top"><div><div class="center"><h1>${month.slice(0,4)}년 ${+month.slice(-2)}월</h1><button id="prev" class="arrow" aria-label="이전 달">${icon('prev')}</button><button id="next" class="arrow" aria-label="다음 달">${icon('next')}</button></div><span class="period">${start().replaceAll('-','.')} ~ ${end().replaceAll('-','.')}</span></div><button id="csv" class="ghost">CSV 저장 ↓</button></div>
 <div class="rstats">
 <div><small>총지출</small><strong id="spent">${won(spent)}</strong><span>${rows.length}건 · 환불 반영</span></div>
 <div><small>전월 대비</small><strong class="${compare&&change>0?'neg':''}">${compare&&prev.v>0?(change>0?'+':'')+percent(change,prev.v):'—'}</strong><span>${delta}</span></div>
 <div><small>수입 대비 지출률</small><strong>${percent(spent,income)}</strong><span>${income?'수입 '+won(income):'수입 미입력'}</span></div>
 <div><small>남은 금액</small><strong class="${income<spent?'neg':''}">${won(income-spent)}</strong><span>미납분 포함</span></div></div>
 <div class="insight">${icon('wallet',19)}<div>${hint} ${open.length?'미완료 지출은 '+open.length+'건으로 '+won(sum(open))+'입니다.':''}</div></div>
 <div class="rgrid">
 <div class="card distribution"><div class="line"><h2>지출 비중</h2><div class="switch"><button id="byCat">항목별</button><button id="byCard">카드별</button></div></div><div id="donut"></div></div>
 <div class="card"><h2>남편 · 아내 · 공동 지출</h2>
 <div class="share">${groups.map(g=>`<i style="width:${positive?100*Math.max(0,g.v)/positive:0}%;background:${g.color}"></i>`).join('')}</div>
 ${groups.map(g=>legend(g,positive)).join('')}
 <div class="rule"></div><div class="line"><h2>최근 6개월 지출</h2><small>월 선택 가능</small></div>
 <div class="bars">${months.map(({m,v,n})=>`<button aria-label="${m} ${n?won(v):'기록 없음'}" data-month="${m}" title="${n?won(v):'기록 없음'}" aria-pressed="${m===month}"><span>${n?(Math.abs(v)>=10000?fmt(Math.round(v/1000)/10)+'만':fmt(v)):'—'}</span><i style="height:${n?Math.max(3,Math.abs(v)/maximum*95):2}px;background:${!n?'#e5e8eb':v<0?'#dfa04e':m===month?'#3182f6':'#b6d6ff'}"></i>${+m.slice(-2)}월</button>`).join('')}</div>
 <small>— 기록 없음${months.some(t=>t.v<0)?' · 주황색은 순환불':''}</small></div></div>
 <div class="card rdetail"><div class="line"><h2>지출 금액순</h2><b id="total"></b></div>
 <div class="filters"><input type="search" id="query" aria-label="사용처 검색" placeholder="사용처 검색"><select id="category" aria-label="항목"><option value="">모든 항목</option>${options(cats)}</select><select id="owner" aria-label="사람"><option value="">전체</option>${options(names)}</select></div>
 <div id="results"></div></div>
 <footer>매월 1일~말일 기준 · 저축과 대출 원금 포함 · 내부 이체와 카드 상세 제외<br>비중은 각 그룹의 환불을 차감한 뒤 양수인 금액으로 계산합니다.</footer></section>`
 $('prev').onclick=()=>load(shift(month,-1));$('next').onclick=()=>load(shift(month,1));$('csv').onclick=csv
 document.querySelectorAll('[data-month]').forEach(b=>b.onclick=()=>load(b.dataset.month))
 function legend(g,total){
 return `<div class="rlegend"><span><i class="dot" style="background:${g.color}"></i>${esc(g.name)}</span><b>${won(g.v)}</b><small>${g.v<0?'환불':percent(g.v,total)}</small></div>`
 }
 function draw(){
 const cards=breakdown==='card',items=new Map()
 $('byCat').setAttribute('aria-pressed',!cards);$('byCard').setAttribute('aria-pressed',cards)
 for(const r of rows){
 if(cards&&r.c!==16)continue
 const label=cards?names[r.w]+' · '+r.t:cats[r.c]
 if(!items.has(label))items.set(label,{name:label,color:colors[cards?items.size%colors.length:r.c],v:0})
 items.get(label).v+=r.v
 }
 const arr=[...items.values()].sort((a,b)=>b.v-a.v),total=base(arr)
 let angle=0
 const stops=arr.filter(x=>x.v>0).map(g=>{const start=angle;angle+=100*g.v/total;return g.color+' '+start+'% '+angle+'%'}).join(',')
 $('donut').innerHTML=`<div class="ring" style="background:${stops?'conic-gradient('+stops+')':'#f2f4f6'}"><div><small>${cards?'카드 합계':'총지출'}</small><b>${won(sum(arr))}</b></div></div>`+(arr.map(g=>legend(g,total)).join('')||'<div class="empty">'+(cards?'신용카드 항목이 없습니다.':'이달의 지출 기록이 없습니다.')+'</div>')
 }
 $('byCat').onclick=()=>{breakdown='category';draw()};$('byCard').onclick=()=>{breakdown='card';draw()};draw()
 function detail(){
 const filtered=rows.filter(r=>r.t.toLowerCase().includes($('query').value.trim().toLowerCase())&&(!$('category').value||r.c===+$('category').value)&&(!$('owner').value||r.w===+$('owner').value)).sort((a,b)=>b.v-a.v)
 $('total').textContent=filtered.length+'건 · '+won(sum(filtered))
 $('results').innerHTML=filtered.map(r=>`<button class="expense"><small class="date">${r.day===0?'미정':r.date.slice(5).replace('-','.')}</small><span class="icon" style="color:${colors[r.c]};background:${colors[r.c]}17">${icon(r.c)}</span><span class="desc">${esc(r.t)}<small>${cats[r.c]} · ${r.paid?'완료':'미완료'}</small></span><span class="badge p${r.w}">${esc(names[r.w])}</span><strong>${won(r.v)}</strong></button>`).join('')||'<div class="empty">표시할 내역이 없습니다.</div>'
 Array.from($('results').children).forEach((el,i)=>{if(filtered[i])el.onclick=()=>expense(filtered[i])})
 }
 for(const id of ['query','category','owner'])$(id).oninput=detail
 detail()
}
function list(){
 const rows=[...state.data.rows].sort((a,b)=>b.date.localeCompare(a.date))
 function panel(i){
 const mine=rows.filter(r=>r.w===i),title=esc(names[i])
 return `<section class="card ledger member${i}"><div class="head"><div class="line"><h2>${title}<span class="wide"> 지출</span></h2><button aria-label="${title} 지출 추가" data-add="${i}">${icon('plus',18)}<span class="wide">지출 </span>추가</button></div><div class="line"><span class="amount">${won(sum(mine))}</span><small>${mine.length}건</small></div></div><div class="ledgerRows" id="rows${i}">${mine.map(r=>`<button class="expense" data-id="${esc(r.id)}"><small class="date">${r.date.slice(5).replace('-','.')}</small><span class="icon" style="background:${colors[r.c]}19;color:${colors[r.c]}">${icon(r.c,21)}</span><span class="desc">${esc(r.t)}<small><span class="compact">${r.date.slice(5).replace('-','.')} · </span>${cats[r.c]}</small></span><strong>${won(r.v)}</strong></button>`).join('')||'<div class="empty">'+('<button data-add="'+i+'">'+icon('plus',16)+' 첫 지출 입력</button>')+'</div>'}</div></section>`
 }
 $('list').innerHTML='<div class="pair">'+panel(0)+panel(1)+'</div><div class="grid">'+panel(2)+'<div class="card chart"><h2>'+'항목별 지출'+'</h2><div id="chart"></div></div></div>'
 $('list').querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>expense(null,+b.dataset.add))
 const byId=new Map(rows.map(r=>[r.id,r]))
 $('list').querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>expense(byId.get(b.dataset.id)))
 chart(rows,sum(rows))
}
function chart(rows,spent){
 const items=cats.map((name,i)=>({name,value:sum(rows.filter(r=>r.c===i)),color:colors[i]})).filter(o=>o.value).sort((a,b)=>b.value-a.value)
 const total=items.reduce((a,b)=>a+Math.max(0,b.value),0)
 let n=0
 const stops=items.filter(o=>o.value>0).map(o=>{const x=n;n+=100*o.value/total;return o.color+' '+x+'% '+n+'%'}).join(',')
 $('chart').innerHTML=`<div class="ring" style="background:${total?'conic-gradient('+stops+')':'#f2f4f6'}"><div><small>총지출</small><b>${won(spent)}</b></div></div>`+items.map(o=>`<div class="line legend"><span><i class="dot" style="background:${o.color}"></i>${o.name}</span><span><b>${won(o.value)}</b><small>${o.value>0?Math.round(o.value*100/total)+'%':'환불'}</small></span></div>`).join('')+(items.length?(items.some(o=>o.value<0)?'<small>비율은 순지출이 양수인 항목 기준입니다.</small>':''):'<div class="empty">지출을 추가하면 비율이 표시됩니다.</div>')
}
function options(arr,k){return arr.map((t,i)=>'<option value="'+i+'" '+(k===i?'selected':'')+'>'+esc(t)+'</option>').join('')}
function modal(title,fields,submit,label='저장하기',lock=false){
 $('modalTitle').textContent=title;$('fields').innerHTML=fields;$('error').textContent='';$('save').textContent=label;$('close').hidden=lock
 $('modal').oncancel=e=>{if(lock||busy)e.preventDefault()}
 $('close').onclick=()=>{if(!busy)$('modal').close()}
 $('form').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;$('save').disabled=true
 try{await submit()}catch(e){onError(e)}finally{busy=false;$('save').disabled=false}}
 if(!$('modal').open)$('modal').showModal()
}
async function commit(data){
 ++gen
 try{
 const saved=await saveData(data);if(!logged)return;state=saved
 dirty=false;$('modal').close();render();toast('저장했습니다.')
 }catch(e){if(e.status===409&&dirty){toast('다른 기기에서 먼저 저장했습니다. CSV로 편집본을 보관한 뒤 새로고침하세요.');return}if(e.status===409){$('modal').close();toast(e.message);busy=false;await load(month)}else throw e}
}
function salary(){modal('월급 입력','<p>'+month+'월의 총수입을 입력하세요. 기존 수입이 있으면 차액을 월급에 반영합니다.</p>'+state.data.pay.map((p,i)=>`<label>${esc(names[i])} 월급 (원)<input id="p${i}" type="text" inputmode="numeric" value="${p?fmt(p):''}" placeholder="0"></label>`).join(''),()=>commit({...state.data,pay:[parseMoney($('p0')),parseMoney($('p1'))]}))}
function expense(r,owner=user){
 const date=r?.date||(today()>=start()&&today()<=end()?today():start())
 modal(names[r?.w??owner]+(r?' 지출 수정':' 지출 추가'),`<label>사용처·내용<input id="desc" required maxlength="100" placeholder="예) 주말 장보기" value="${esc(r?.t||'')}"></label><label>금액 (원)<input type="text" inputmode="text" id="value" required value="${r?fmt(r.v):''}" placeholder="환불은 음수로 입력"></label><label>지출일<input type="date" id="date" min="${start()}" max="${end()}" required value="${date}"></label><div class="line"><label style="flex:1">지출 구분<select id="w">${options(names,r?.w??owner)}</select></label><label style="flex:1">항목<select id="c">${options(cats,r?.c??0)}</select></label></div><p>공동 지출은 한 번만 기록하세요. 카드 청구액에 포함된 개별 사용 내역은 비고에 적어 주세요.</p>${r?'<button class="danger" type="button" id="del">이 내역 삭제</button>':''}`,()=>{
 const obj={...r,day:r&&r.date===$('date').value?(r.day??+r.date.slice(-2)):+$('date').value.slice(-2),t:$('desc').value.trim(),date:$('date').value,v:parseMoney($('value')),w:+$('w').value,c:+$('c').value,id:r?.id||(crypto.randomUUID?.() || Date.now().toString(36)+'-'+Math.random().toString(36).slice(2))}
 if(!obj.t||(!obj.v&&!r)){$('error').textContent='사용처와 0원이 아닌 금액을 입력하세요.';return}
 const rows=r?state.data.rows.map(o=>o.id===r.id?obj:o):[obj,...state.data.rows];return commit({...state.data,rows})})
 if(r)$('del').onclick=async()=>{if(!busy&&confirm('이 지출 내역을 삭제할까요?')){busy=true;try{await commit({...state.data,rows:state.data.rows.filter(o=>o.id!==r.id)})}catch(e){onError(e)}finally{busy=false}}}
}
function csv(data=state.data){if(data instanceof Event)data=state.data
 const rows=[['날짜','구분','항목','내용','금액','은행','납부 여부','비고'],...data.pay.map((p,i)=>[payday(),names[i],'월급','실수령액',p,'','','']),...data.rows.map(r=>[r.day===0?'미정':r.date,names[r.w],cats[r.c],r.t,r.v,r.bank||'',r.paid?'완료':'미완료',r.note||''])]
 const text=rows.map(row=>row.map(x=>typeof x==='number'?x:'"'+(/^\s*[=+@-]/.test(x)?"'":'')+x.replaceAll('"','""')+'"').join(',')).join('\r\n')
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+text],{type:'text/csv;charset=utf-8'}));a.download='가계부-'+month+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
startAuth()
setInterval(()=>{if(logged&&!dirty&&!document.hidden&&!document.activeElement.matches('input,select,textarea'))load(month,true)},15000)


