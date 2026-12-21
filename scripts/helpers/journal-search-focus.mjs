import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

export async function checkJournalSearch(page,{touch=false,evidence}={}) {
  const field=page.getByRole('searchbox',{name:'Find a session'}), row=page.locator('.jw-days button').first();
  if(!await field.isVisible())await page.getByRole('button',{name:'Session history',exact:true}).click();
  await field.waitFor(); await page.evaluate(()=>document.fonts.ready);
  const state=()=>field.evaluate(el=>{const s=getComputedStyle(el),wrap=getComputedStyle(el.closest('label'));return {focused:el===document.activeElement,shadow:s.boxShadow,outline:s.outlineStyle,line:wrap.borderBottomColor,width:wrap.borderBottomWidth,extra:wrap.boxShadow};});
  const idle=await state();
  if(touch)await field.tap();else await field.click();
  if(evidence){await mkdir(evidence,{recursive:true});const rect=await page.locator('.jw-find').boundingBox();await page.screenshot({path:path.join(evidence,`search-${page.viewportSize().width}.png`),clip:{x:Math.floor(rect.x-4),y:Math.floor(rect.y-12),width:Math.ceil(rect.width+8),height:Math.ceil(rect.height+30)}});}
  const pointer=await state();assert.ok(pointer.focused);assert.equal(pointer.shadow,'none','mouse/touch focus must not paint a box shadow');assert.equal(pointer.outline,'none','mouse/touch focus must not draw an input rectangle');
  await field.pressSequentially('no-such-symbol');await page.getByText('No sessions match this search.').waitFor();await field.fill('');await row.waitFor();
  await page.keyboard.press('Tab');assert.ok(await row.evaluate(el=>document.activeElement===el));await page.keyboard.press('Shift+Tab');const keyboard=await state();assert.ok(keyboard.focused);assert.equal(keyboard.line,'rgb(203, 208, 216)');assert.notEqual(keyboard.line,idle.line);assert.ok(parseFloat(keyboard.width)>0);assert.equal(keyboard.shadow,'none');
  await page.emulateMedia({forcedColors:'active'});assert.ok(await field.evaluate(el=>{const s=getComputedStyle(el.closest('label'));return s.outlineStyle==='solid'&&parseFloat(s.outlineWidth)>=2}),'high contrast focus must remain visible');await page.emulateMedia({forcedColors:'none'});await page.getByRole('button',{name:'Back to entry',exact:true}).click();
}
