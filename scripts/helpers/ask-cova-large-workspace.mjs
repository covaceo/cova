// Full-size synthetic workspace snapshot for paging/deadline tests; no customer data.
export function fillWorkspaceSnapshot(empty, size) {
  const snapshot = structuredClone(empty), stamp = '2026-10-30T00:00:00Z';
  snapshot.workspaceRecords = Array.from({length:4000}, (_,i) => {
    const date = new Date(Date.UTC(2020,0,1+i)).toISOString().slice(0,10);
    return {kind:'daily_note',recordId:JSON.stringify(['local',date]),accountId:'local',schemaVersion:1,
      payload:{date,note:'',tradeId:null},revision:1,createdAt:stamp,updatedAt:stamp,deletedAt:null};
  });
  let remaining = size - Buffer.byteLength(JSON.stringify(snapshot));
  for (const row of snapshot.workspaceRecords) {
    const n = Math.min(2000,remaining); row.payload.note = 'x'.repeat(n); remaining -= n;
  }
  if (remaining || Buffer.byteLength(JSON.stringify(snapshot)) !== size) throw Error('Invalid workspace size fixture');
  return snapshot;
}
export function storageRows(snapshot) {
  return snapshot.workspaceRecords.map(r=>({kind:r.kind,record_id:r.recordId,account_id:r.accountId,
    schema_version:r.schemaVersion,payload:r.payload,revision:r.revision,created_at:r.createdAt,updated_at:r.updatedAt,deleted_at:r.deletedAt}));
}
