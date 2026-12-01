import assert from 'node:assert/strict';
import test from 'node:test';
import load from './helpers/load-ts.cjs';
const { ledgerCsv, ledgerDisplay, orderLedger } = load('src/lib/recentTradesLedger.ts');
const manual={id:'a',market:'ABC',side:'Long',date:'2026-01-02',setup:'',pnl:-17.13,contracts:1,entry:0,exit:-0.005,risk:0,riskStatus:'missing',manual:{accountKey:'private-account',currency:'USD',pnlBasis:'reported_net'},notes:'private note'};
const unknown={...manual,id:'b',manual:undefined,entry:NaN,exit:0,source:{provider:'Rithmic',accountKey:'private-key',accountId:'private-account',currency:'EUR'}};

test('manual zero is a price; absent price, setup and unprovided planned risk are not zeroes',()=>{
  assert.equal(ledgerDisplay(manual,'entry'),'0.00');assert.equal(ledgerDisplay(manual,'exit'),'-0.005');
  for(const key of ['entry','exit','setup','r'])assert.equal(ledgerDisplay(unknown,key),'—');
  assert.equal(ledgerDisplay(unknown,'pnl'),'−17.13 (EUR)');
});
test('sorts raw numerics without mutating history; missing values stay last in either direction',()=>{
  const list=Object.freeze([manual,unknown,{...manual,id:'c',entry:100}]);
  assert.deepEqual(orderLedger(list,{field:'entry',direction:1}).map(x=>x.id),['a','c','b']);
  assert.deepEqual(orderLedger(list,{field:'entry',direction:-1}).map(x=>x.id),['c','a','b']);
  assert.deepEqual(list.map(x=>x.id),['a','b','c']);
});
test('export preserves denominations and typed negative numbers, omits private fields, neutralizes CSV formulas',()=>{
  const csv=ledgerCsv([{...manual,setup:'  ="x,y"'},unknown]);
  assert(csv.includes(`"'  =""x,y"""`));assert(csv.includes('"-17.13"'));assert(csv.includes('"Manual","USD"'));
  assert(csv.includes('"Rithmic","EUR"'));assert(!csv.includes('private'));assert(!csv.includes('NaN'));assert(csv.endsWith('\r\n'));
});
