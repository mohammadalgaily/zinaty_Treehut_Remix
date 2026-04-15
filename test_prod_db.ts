import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import config from './firebase-applet-config.json';

const app = initializeApp(config);
const db = getFirestore(app, config.firestoreDatabaseId);

async function test() {
  try {
    console.log(`Testing connection to ${config.firestoreDatabaseId} database...`);
    const snap = await getDocs(collection(db, 'users'));
    console.log(`Success, docs in ${config.firestoreDatabaseId}:`, snap.size);
  } catch (e: any) {
    console.error(`Error connecting to ${config.firestoreDatabaseId}:`, e.message);
  }
  process.exit(0);
}
test();
