import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import config from './firebase-applet-config.json';

const app = initializeApp(config);
// Omit the databaseId to connect to the (default) database
const db = getFirestore(app);

async function test() {
  try {
    console.log('Testing connection to (default) database...');
    const snap = await getDocs(collection(db, 'users'));
    console.log('Success, docs in (default):', snap.size);
  } catch (e: any) {
    console.error('Error connecting to (default):', e.message);
  }
  process.exit(0);
}
test();
