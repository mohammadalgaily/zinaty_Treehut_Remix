import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {connected} from './lib/stage'
import {lazy,Suspense} from 'react'
const App=lazy(()=>connected?import('./App.tsx'):import('./catalog/Planner.tsx'))
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback="Tree Hut…"><App /></Suspense>
  </StrictMode>,
);
