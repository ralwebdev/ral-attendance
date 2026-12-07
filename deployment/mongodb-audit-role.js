// Run manually in mongosh against the intended application database as a database security administrator.
// This role does not grant update or delete on audit_logs. Never combine it with built-in readWrite or dbAdmin.
// Grant other needed privileges through explicitly scoped custom roles that exclude audit_logs.
const targetDatabase = db.getName();
if (['admin', 'local', 'config'].includes(targetDatabase)) throw new Error('Select the application database before running this script');
db.createRole({
  role: 'ralAuditAppendAndRead',
  privileges: [{ resource: { db: targetDatabase, collection: 'audit_logs' }, actions: ['find', 'insert', 'listIndexes'] }],
  roles: []
});
