import {useEffect,useRef,useState,type ReactNode} from 'react';
import {baseCardById,CARDS,HEROES} from './core/content';
import {balanceOf,applyBalance,validateBalance,EFFECT_FIELDS,type CardBalance} from './core/cardBalance';
import {buildCardBalanceProposal,CONDITION_LABELS,TARGET_LABELS} from './core/cardBalanceProposal';
import {ecologyCard} from './core/ecologyCards';
import {cardText} from './core/cardText';
import {refineTrialCard} from './core/sixSchool';
import type {Card} from './core/types';
import type {EcoIndividual} from '@lxh/shared-types/models';
import type {CardBalanceService} from './useCardBalance';
import {downloadJSON} from './storage';
import './card-admin.css';

export function CardCollection({service,individuals,renderCard}:{service:CardBalanceService;individuals:EcoIndividual[];renderCard:(card:Card,open:()=>void)=>ReactNode}){
  const [showConfig,setShowConfig]=useState(false);
  const [search,setSearch]=useState(''),[owner,setOwner]=useState('全部'),[selected,setSelected]=useState<string|null>(null),[notice,setNotice]=useState('');
  const cards=Object.values(CARDS).filter(c=>!c.id.startsWith('rebirth:')&&(owner==='全部'||(c.owner==='all'?'通用':HEROES[c.owner].name)===owner)&&`${c.name} ${c.id} ${c.text} ${c.source??''}`.toLowerCase().includes(search.toLowerCase()));
  const card=selected?CARDS[selected]:undefined,individual=individuals.find(i=>i.id===selected);
  return <section className="card-library"><div className="section-heading"><div><span className="eyebrow">SPIRIT CARD COLLECTION</span><h1>灵卡图鉴</h1><p className="subtle">收录 {Object.keys(CARDS).length} 张灵卡 · 点击卡牌查看效果、调整数值。</p></div><button className="secondary" onClick={()=>void service.reload()} disabled={service.busy}>重新加载配置</button></div>
    <button type="button" className="collection-config-toggle" aria-controls="collection-balance-status"
      aria-expanded={showConfig} onClick={()=>setShowConfig(open=>!open)}>配置详情</button>
    <div className="balance-status" id="collection-balance-status" hidden={!showConfig}><span role="status">{service.busy?'正在连接数值后台…':service.error||`数值配置已连接 · 版本 ${service.snapshot?.revision??0} · ${Object.keys(service.snapshot?.overrides||{}).length} 张已调整`}</span><span>{service.snapshot?.editable?'本机可编辑':'可预览调参并生成工单草案'}</span>{service.snapshot?.backup&&<button className="text-button" onClick={()=>downloadJSON(service.snapshot!.backup,'card-balance-export.json')}>导出数值备份</button>}</div>
    {notice&&<p className="admin-notice" role="status">{notice}</p>}
    <div className="card-search"><label>搜索灵卡<input type="search" placeholder="名称、效果或编号" value={search} onChange={e=>setSearch(e.target.value)}/></label><label>适用同行者<select value={owner} onChange={e=>setOwner(e.target.value)}>{['全部','罗小黑','无限','风息','通用'].map(x=><option key={x}>{x}</option>)}</select></label><span>显示 {cards.length} 张</span></div>
    <div className="collection-grid">{cards.map(c=><div key={c.id} className="collection-entry">{renderCard(c,()=>{setSelected(c.id);setNotice('');})}{service.snapshot?.overrides[c.id]&&<span className="adjusted-badge">已调整</span>}</div>)}</div>
    {!cards.length&&<p>没有找到匹配的灵卡，试试其他名称或筛选。</p>}
    {card&&<CardEditor key={card.id} card={card} base={baseCardById(card.id)||(individual?ecologyCard(individual):card)} individual={individual} service={service} onClose={()=>setSelected(null)} onSaved={message=>setNotice(message)}/>}
  </section>;
}
function CardEditor({card,base,individual,service,onClose,onSaved}:{card:Card;base:Card;individual?:EcoIndividual;service:CardBalanceService;onClose:()=>void;onSaved:(message:string)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [initial]=useState(()=>({balance:balanceOf(card),revision:service.snapshot?.revision??null}));
  const [draft,setDraft]=useState<CardBalance>(initial.balance),[saving,setSaving]=useState(false),[error,setError]=useState(''),[showAll,setShowAll]=useState(false),[showProposal,setShowProposal]=useState(false);
  const editable=!!service.snapshot?.editable&&!service.error;
  const currentRevision=!service.error&&!service.busy&&service.snapshot?.revision===initial.revision;
  useEffect(()=>{dialog.current?.showModal();const element=dialog.current;return()=>element?.close();},[]);
  const trial=card.id.startsWith('six-');
  let validation='',preview=card;
  let proposal: ReturnType<typeof buildCardBalanceProposal> = null;
  try {
    const next=validateBalance(draft,base);
    preview=applyBalance(base,next);
    if(trial)preview=refineTrialCard(preview);
    if(!editable&&currentRevision)proposal=buildCardBalanceProposal(base,initial.balance,next,initial.revision);
  }catch(e){validation=(e as Error).message;}
  const fields=EFFECT_FIELDS.filter(f=>(!f.sixSchoolOnly||(trial&&(f.key==='recall'?card.school==='kongjian':f.key==='reserveEnergy'?card.school==='shengling':!!card.element)))&&(showAll||Object.hasOwn(draft.effect,f.key)||Object.hasOwn(base.effect,f.key)));
  async function submit(reset=false){if(!editable||saving||(!reset&&validation))return;setSaving(true);setError('');try{await service.save(card.id,reset?null:draft,individual);onSaved(reset?`${card.name}已恢复默认并保存。`:`${card.name}数值已保存，${trial?'新试炼使用新配置':'后续出牌使用新配置'}。`);onClose();}catch(e){setError((e as Error).message);}finally{setSaving(false);}}
  return <dialog ref={dialog} className="game-modal card-editor" onCancel={e=>{e.preventDefault();if(!saving)onClose();}}><div className="modal-head"><div><small>灵卡数值管理</small><h2>{card.name}</h2></div><button aria-label="关闭数值管理" disabled={saving} onClick={onClose}>×</button></div>
    <p className="subtle">{card.source||'基础灵术'} · {card.id}</p>
    <div className="card-preview" aria-label="效果预览"><span>灵力消耗 <b>{Number.isFinite(draft.cost)?draft.cost:'—'}</b></span><p>{validation?'请先修正下方数值。':cardText(preview)}</p>{trial && !validation && preview.upgrade && <p>专属精进：{preview.upgrade.name} · 费用 {preview.upgrade.cost} · {preview.upgrade.text}</p>}</div>
    <p className="admin-scope">{editable?(trial?'数值从下一次六系试炼起生效。其他页面需重新加载。精进加成保持原规则。':'保存后更新这张卡的基础配置，影响本页后续出牌；已造成的伤害、已获得的状态不回算。其他页面需重新加载。精进加成保持原规则。'):'修改数值可立即预览。在这里生成草案后，前往工单页面核对并提交。'}</p>
    <form onSubmit={e=>{e.preventDefault();void submit();}}><fieldset disabled={saving}><legend>使用规则</legend><div className="admin-fields">
      <label>灵力消耗<input aria-label="灵力消耗" type="number" min="0" max="10" step="1" required value={Number.isFinite(draft.cost)?draft.cost:''} onChange={e=>setDraft({...draft,cost:e.target.valueAsNumber})}/><small>0–10；{trial?'基础回合灵力为 3，蓄灵可跨到下一回合。':'每回合默认恢复 3 灵力。'}</small></label>
      <label>作用目标<select value={draft.target} onChange={e=>setDraft({...draft,target:e.target.value as CardBalance['target']})}>{Object.entries(TARGET_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select><small>只扩展敌方效果，自身增益仍结算一次。</small></label>
      <label>出牌条件<select value={draft.condition} onChange={e=>setDraft({...draft,condition:e.target.value as CardBalance['condition']})}>{Object.entries(CONDITION_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      <label className="admin-checkbox"><span><input type="checkbox" checked={draft.exhaust} onChange={e=>setDraft({...draft,exhaust:e.target.checked})}/>使用后消耗</span><small>本场战斗不再抽到，下场恢复。</small></label>
    </div></fieldset><fieldset disabled={saving}><legend>效果数值</legend><p className="subtle">设为 0 关闭该效果。每个字段旁都列出实际结算方式。</p><div className="admin-fields">{fields.map(field=><label key={field.key}>{field.label}<input aria-label={field.label} type="number" min="0" max={field.max} step="1" required value={Number.isFinite(draft.effect[field.key]??0)?draft.effect[field.key]??0:''} onChange={e=>setDraft({...draft,effect:{...draft.effect,[field.key]:e.target.valueAsNumber}})}/><small>{field.help} 范围 0–{field.max}。</small></label>)}</div><button type="button" className="text-button" onClick={()=>setShowAll(!showAll)}>{showAll?'只看已有效果':`显示全部 ${EFFECT_FIELDS.length} 种效果`}</button></fieldset>
      {(error||validation)&&<p className="admin-error" role="alert">{error||validation}</p>}
      {!editable&&!currentRevision&&<p role="status">{service.error||'生成草案需要当前配置修订。请重新加载配置并打开卡牌。'}</p>}
      {error&&<button type="button" className="secondary" disabled={saving} onClick={()=>{onClose();void service.reload();}}>取消草稿并重新加载配置</button>}
      <div className="admin-actions">
        {editable?<><button type="submit" className="primary" disabled={saving||!!validation}>{saving?'正在保存…':'保存数值'}</button><button type="button" className="secondary" disabled={saving} onClick={()=>void submit(true)}>恢复默认并保存</button></>:<button type="button" className="primary" disabled={!proposal} onClick={()=>setShowProposal(true)}>生成工单草案</button>}
        <button type="button" className="text-button" disabled={saving} onClick={onClose}>取消修改</button>
      </div>
      {showProposal&&proposal&&<section className="balance-proposal" aria-label="工单草案">
        <h3>{proposal.title}</h3>
        <textarea aria-label="工单验收标准" readOnly value={proposal.acceptance} rows={9}/>
        <a className="secondary" href={proposal.href} target="_blank" rel="noopener noreferrer">在工单页面打开草案</a>
      </section>}
    </form><details className="admin-defaults"><summary>查看原始配置与获取方式</summary><p>默认灵力消耗 {base.cost} · {cardText(base)}</p><p>{card.id.startsWith('eco-')?'生态结缘解锁后，下一次历练才加入奖励池；调数值不会自动获得卡牌。':card.id.startsWith('legacy-')?'旧版灵术依六系、五行和同行者能力筛选进入奖励池。':'基础灵术按同行者进入初始牌组或奖励池；封灵之契需要在会馆日常封灵。'}</p><p>每次保存、恢复默认都由后台备份上一版。备份不含浏览器的旅途进度。</p></details>
  </dialog>;
}
