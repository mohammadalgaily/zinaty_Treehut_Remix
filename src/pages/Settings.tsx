import {project} from '../lib/stage'
import {APP_BUILD} from '../lib/release'
export default function Settings(){
 return <section dir="rtl" className="p-8 bg-white rounded-xl"><h1>Tree Hut · {APP_BUILD}</h1>
 <p>{project}</p><p>Staging · Provider keys and paid rendering disabled</p></section>
}
