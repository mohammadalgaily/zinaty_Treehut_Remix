import { initializeApp } from 'firebase/app';
import { getFirestore, doc, setDoc } from 'firebase/firestore';
import config from './firebase-applet-config.json';

const app = initializeApp(config);
const db = getFirestore(app, config.firestoreDatabaseId);

async function test() {
  try {
    await setDoc(doc(db, 'users', 'OfOUPB8E3PN1KsoTFIZ14rcTHTu2'), { geminiApiKey: 'test_key' }, { merge: true });
    console.log('Success');
  } catch (e: any) {
    console.error('Error:', e.message);
  }
  process.exit(0);
}
test();
