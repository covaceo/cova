import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import load from './helpers/load-ts.cjs';
const {analyze,sampleTrades}=load('src/lib/risk.ts');
const {DashboardTradeSummary}=load('src/components/DashboardTradeSummary.tsx');
const {AstraEquityCurve}=load('src/components/AstraEquityCurve.tsx');
const render=(component,props)=>renderToStaticMarkup(React.createElement(component,props));
const {deskTradeMoney}=load('src/components/deskTradeMoney.ts');
const {journalSummary}=load('src/lib/journalAccuracy.ts');
const summary=(trades)=>render(DashboardTradeSummary,{trades,analysis:analyze(trades,[]),cash:{status:'unavailable',reason:'No verified cash'},tradovateOnly:false,range:'all',money:deskTradeMoney(journalSummary(trades))});
const row=(n,pnl,opening,closing)=>({...sampleTrades[0],id:`tradovate-72:${opening}:${closing}`,market:'MNQ',side:'Long',date:'2026-10-12',pnl,source:{provider:'Tradovate',accountId:'72',pnlBasis:'gross_before_fees',timeZone:'UTC',openedAt:'2026-10-12T08:00:00.000Z',closedAt:`2026-10-12T12:0${n}:00.000Z`}});
const factorCard = trades => summary(trades).split('data-astra-stat="profit-factor"')[1].split('data-astra-stat="drawdown"')[0];
test('profit factor uses grouped counts without a ratio or chart when no loss is available', () => {
  const win = row(1, 40, 10, 11), partial = row(2, 5, 10, 12), second = row(3, 10, 20, 21);
  const flat = row(4, 0, 30, 31), anotherFlat = row(5, 0, 40, 41);
  for (const [trades, headline, caption] of [
    [[], 'No closed trades', undefined],
    [[flat], 'Breakeven only', '1 closed trade'],
    [[flat, anotherFlat], 'Breakeven only', '2 closed trades'],
    [[win], 'No losing trades', '1 win'],
    [[win, partial, flat], 'No losing trades', '1 win · 1 breakeven'],
    [[win, second, flat, anotherFlat], 'No losing trades', '2 wins · 2 breakevens'],
  ]) {
    const card = factorCard(trades);
    assert.match(card, /aria-label="Profit factor details"/);
    assert.ok(card.includes(`>${headline}<`), card);
    assert.equal(card.match(/class="desk-stat-caption">([^<]*)</)?.[1], caption);
    assert.doesNotMatch(card, /∞|desk-mini|won per/);
  }
});
test('profit factor retains gross loss ratios and never treats unverified money as wins', () => {
  const loss = row(2, -10, 10, 12), win = row(1, 40, 10, 11);
  for (const [trades, ratio] of [[[loss], '0.00'], [[win, loss], '4.00']]) {
    const card = factorCard(trades);
    assert.ok(card.includes(`>${ratio}<`));
    assert.ok(card.includes(`$${ratio} won per $1 lost`));
    assert.match(card, /class="desk-mini"><svg/);
  }
  const unverified = factorCard([{...win, source:undefined}]);
  assert.match(unverified, /Unavailable/);
  assert.doesNotMatch(unverified, /No losing trades|Breakeven only|No closed trades/);
});
test('grouped entry wins never replace individual close results, gross factor or drawdown',()=>{
 const html=summary([row(1,60,10,11),row(2,-90,10,12),row(3,45,30,31)]);
 for(const text of ['Entry win rate','50.00%','1 of 2 entries won','1.17','−$90.00','Last 3 closes'])assert.ok(html.includes(text),text);
 assert.deepEqual([...html.matchAll(/<li [^>]+>([^<]+)<\/li>/g)].map(m=>m[1]),['+$60','−$90','+$45']);
});
test('unsupported currency never gains a new USD claim in result captions or recent closes',()=>{
 const source={provider:'Rithmic',accountKey:'test',accountId:'81',currency:'EUR'};
 const html=summary([row(1,1.25,10,11),row(2,-.25,12,13)].map(t=>({...t,source})));
 assert.ok(html.includes('1.25 (EUR)')&&html.includes('0.25 (EUR)'));
 assert.ok(!html.includes('$5.00 won per $1 lost'),'ratio does not invent a currency');
});
test('journal review keeps unavailable boundaries and shows individual matched-row results without assuming USD',()=>{
 const {Dashboard}=load('src/components/DashboardView.tsx');
 const trades=[{...row(1,2.25,10,11),source:{provider:'Rithmic',accountId:'81',accountKey:'test',currency:'EUR'}}];
 const html=render(Dashboard,{analysis:analyze(trades,[]),rules:[],go(){},journalReview:true});
 assert.match(html,/id="desk-summary-title">Trade summary/);assert.match(html,/Last matched row/);assert.match(html,/2\.25 \(EUR\)/);
 assert.ok(html.includes('Completed-trade win rate')&&html.includes('Unavailable')&&html.includes('Fees unknown'));
 assert.ok(!html.includes('class="astra-chart-svg"')&&!html.includes('class="desk-series'));
});
test('lost companion uses a one-cent source close even when projected balances coincide',()=>{
 const {deskCurveSeries}=load('src/components/deskCurveSeries.ts');
 const {buildEquityGeometry}=load('src/lib/dashboardPresentation.ts');
 const rows=[75000000000000,.01,-.01].map((v,i)=>row(i,v,10+i,20+i));
 const {points}=deskTradeMoney(journalSummary(rows));
 // Zoom into the companion near zero. Projection cannot recover these deltas.
 const chart=buildEquityGeometry(points);Object.assign(chart,{min:0,max:1,zeroY:100,height:120,top:0,bottom:20});
 const lost=deskCurveSeries(chart,points).find(line=>line.key==='lost');
 assert.equal(Number(lost.line.split(',').at(-1)),99);
});
test('zero observed cash days are not a zero-valued trade or day',()=>{
 const html=render(AstraEquityCurve,{compact:true,desk:true,basis:'daily-net',points:[],accountPnlCents:0});
 assert.ok(!html.includes('data-observation-index'));assert.match(html,/No trading cash movements in this period/);
});
