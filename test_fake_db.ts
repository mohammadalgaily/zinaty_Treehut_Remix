import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import config from './firebase-applet-config.json';

const app = initializeApp(config);
const db = getFirestore(app, 'some-fake-db-name-123');

async function test() {
  try {
    console.log(`Testing connection to fake database...`);
    const snap = await getDocs(collection(db, 'users'));
    console.log(`Success`);
  } catch (e: any) {
    console.error(`Error:`, e.message);
  }
  process.exit(0);
}
test();
