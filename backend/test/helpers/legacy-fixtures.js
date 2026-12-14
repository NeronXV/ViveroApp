// Only synthetic integration fixtures. Never called by production sources.
function isolated() {
  const compose=process.env.API_URL==='http://api:3001'&&process.env.DB_HOST==='db';
  const native=process.env.TEST_SCOPE==='release-native-synthetic'&&process.env.API_URL==='http://127.0.0.1:33003'
    &&process.env.DB_HOST==='127.0.0.1'&&process.env.DB_PORT==='43392';
  if(process.env.DB_NAME!=='vivero'||!compose&&!native)throw new Error('Isolated synthetic integration required');
}
export async function asLegacyFixture(db,id) {
  isolated();
  await db.execute("UPDATE products SET preparation_mode='LEGACY' WHERE id=?",[id]);
}
export async function clearFixturePlantHistory(db,id) {
  isolated();
  await db.execute('DELETE FROM plant_history WHERE product_id=?',[id]);
  await db.execute('DELETE FROM plant_edit_events WHERE product_id=?',[id]);
}
