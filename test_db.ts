import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, query, where } from 'firebase/firestore';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import config from './firebase-applet-config.json';

const app = initializeApp(config);
const db = getFirestore(app, config.firestoreDatabaseId);
const auth = getAuth(app);

async function test() {
  try {
    // We can't easily sign in without password, but we can try an unauthenticated request
    // to see if it's a database existence issue or a rules issue.
    const snap = await getDocs(collection(db, 'products'));
    console.log('Success:', snap.size);
  } catch (e: any) {
    console.error('Error:', e.message);
  }
  process.exit(0);
}
test();
