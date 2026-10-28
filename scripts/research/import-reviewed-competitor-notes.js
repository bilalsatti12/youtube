const fs = require('node:fs/promises');
const path = require('node:path');
const { Database } = require('../../database/db');
const { ChannelIntelligenceService } = require('../../utils/channel-intelligence-service');

// Imports a dated record of actual inspections; it never performs or simulates viewing.
// This does not reset references. An existing matching approved generation is required.
async function importReviewedNotes({ apply = false } = {}) {
  const snapshot = require('../../reports/mind-decode-us/competitor-observations-2026-10-28.json');
  if (!apply) return { dryRun: true, generationId: snapshot.generationId, reviewedVideos: snapshot.reviews.length };
  const db = new Database(); await fs.access(db.dbPath); await db.initialize();
  try {
    const service = new ChannelIntelligenceService(db);
    if ((await service.research.generation())?.id !== snapshot.generationId) throw new Error('Snapshot generation does not match the existing approved source set');
    let imported = 0;
    for (const review of snapshot.reviews) {
      const ref = (await service.listReferences()).find(item => item.metadata.verifiedHandle === review.handle);
      if (!ref) throw new Error('Exact approved source missing: ' + review.handle);
      await service.research.recordReview(ref, review); imported++;
    }
    return { imported, generationId: snapshot.generationId, fullWatches: 0, audioReviews: 0, snapshot: path.basename(require.resolve('../../reports/mind-decode-us/competitor-observations-2026-10-28.json')) };
  } finally { await db.close(); }
}
module.exports = { importReviewedNotes };
if (require.main === module) importReviewedNotes({ apply: process.argv.includes('--apply') }).then(result => console.log(JSON.stringify(result, null, 2))).catch(error => { console.error(error); process.exitCode = 1; });
