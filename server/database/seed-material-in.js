// Optional DEMO data for Material In (vendors only). Run after db:setup:  npm run db:seed:sample
// Safe to re-run: existing vendor codes are left unchanged. Do not run against production.
import { db } from '../src/config/db.js';

const VENDORS = [
  // code, name, contact, phone, warehouse, grade
  ['V-001', 'Sri Lakshmi Waste Traders', 'Murugan K', '+91 94440 11111', 'WH-01', 'OCC'],
  ['V-002', 'Green Earth Recyclers', 'Anitha R', '+91 94440 22222', 'WH-01', 'MIX'],
  ['V-003', 'Kongu Paper Collections', 'Senthil P', '+91 94440 33333', 'WH-02', 'OCC'],
  ['V-004', 'Madurai Plastic Scrap Co', 'Farook S', '+91 94440 44444', 'WH-03', 'PET'],
];

async function seedSample() {
  let added = 0;
  for (const [code, name, contact, phone, wh, grade] of VENDORS) {
    const [res] = await db.query(
      `INSERT IGNORE INTO vendors (vendor_code, name, contact_person, phone, warehouse_id, grade_id)
       SELECT ?, ?, ?, ?, w.id, g.id FROM warehouses w, material_grades g WHERE w.code = ? AND g.code = ?`,
      [code, name, contact, phone, wh, grade],
    );
    added += res.affectedRows;
  }
  console.log(`[seed:sample] ${added} demo vendor(s) added (${VENDORS.length - added} already present).`);
  console.log('[seed:sample] Try uploading docs/samples/purchase-sample.csv on Documents › Uploaded Reports.');
  await db.end();
}

seedSample().catch((err) => {
  console.error('[seed:sample] FAILED:', err.message);
  process.exit(1);
});
