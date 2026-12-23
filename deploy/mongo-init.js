// The Mongo image runs this once on a new database volume.
const app = db.getSiblingDB('syncspace')
const password = process.env.SYNCSPACE_APP_PASSWORD
if (!password) throw new Error('Missing application password')
app.createUser({
  user: 'syncspace_app',
  pwd: password,
  roles: [{ role: 'readWrite', db: 'syncspace' }],
})
