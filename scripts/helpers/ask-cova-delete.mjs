// Keep the final destructive click separate so retained-action tests can run it in the same browser task.
export async function armActiveDelete(page) {
  const nav = page.locator('#cova-history');
  if (!await nav.isVisible()) await page.getByRole('button', {name:'Conversation history', exact:true}).click();
  const row = nav.locator('.ask-recent-row').filter({has:page.locator('.ask-recent-open[aria-current="page"]')});
  await row.locator('.ask-recent-delete').click();
  const confirm = row.getByRole('button', {name:'Confirm delete', exact:true});
  await confirm.waitFor();
  return confirm;
}
export async function deleteActiveConversation(page) {
  await (await armActiveDelete(page)).click();
}