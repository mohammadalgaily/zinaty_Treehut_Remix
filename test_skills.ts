import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import config from './firebase-applet-config.json';

const app = initializeApp(config);
const db = getFirestore(app, config.firestoreDatabaseId);

async function checkSkills() {
  try {
    console.log("--- AGENT SKILLS ---");
    const skillsSnap = await getDocs(collection(db, 'agentSkills'));
    skillsSnap.forEach(d => {
      console.log(`ID: ${d.id}`);
      console.log(`Name: ${d.data().name}`);
      console.log(`Enabled: ${d.data().enabled}`);
      console.log(`Instructions:\n${d.data().instructions}`);
      console.log("------------------------");
    });

    console.log("--- AGENT TOOLS ---");
    const toolsSnap = await getDocs(collection(db, 'agentTools'));
    toolsSnap.forEach(d => {
      console.log(`ID: ${d.id}`);
      console.log(`Name: ${d.data().name}`);
      console.log(`Enabled: ${d.data().enabled}`);
      console.log("------------------------");
    });
  } catch (e: any) {
    console.error('Error:', e.message);
  }
  process.exit(0);
}
checkSkills();
