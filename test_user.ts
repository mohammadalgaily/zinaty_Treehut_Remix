import { initializeApp } from 'firebase/app';
import { getFirestore, doc, getDoc } from 'firebase/firestore';
import config from './firebase-applet-config.json';

const app = initializeApp(config);
const db = getFirestore(app, config.firestoreDatabaseId);

async function test() {
  try {
    const snap = await getDoc(doc(db, 'users', 'OfOUPB8E3PN1KsoTFIZ14rcTHTu2'));
    console.log('User exists:', snap.exists());
    if (snap.exists()) {
      console.log('User data:', snap.data());
    }
  } catch (e: any) {
    console.error('Error:', e.message);
  }
  process.exit(0);
}
test();
