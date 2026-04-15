import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, query, where } from 'firebase/firestore';
import config from './firebase-applet-config.json';

const app = initializeApp(config);
const db = getFirestore(app, config.firestoreDatabaseId);

async function test() {
  try {
    const snap = await getDocs(query(collection(db, 'campaigns'), where('authorId', '==', 'OfOUPB8E3PN1KsoTFIZ14rcTHTu2')));
    console.log('Success, docs:', snap.size);
  } catch (e: any) {
    console.error('Error:', e.message);
  }
  process.exit(0);
}
test();
