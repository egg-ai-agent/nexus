import { snapshotNexusState } from '../services/core/src/persistence/snapshot.js';

if (import.meta.main) {
  const [source, destination] = process.argv.slice(2);
  if (!source || !destination || process.argv.length !== 4) {
    console.error('Usage: npm run snapshot:state -- <existing database> <unused destination database>');
    process.exitCode = 1;
  } else {
    try {
      console.log(JSON.stringify(await snapshotNexusState(source, destination)));
    } catch {
      console.error('State snapshot failed. Check source integrity, schema compatibility, and destination permissions or conflicts.');
      process.exitCode = 1;
    }
  }
}
