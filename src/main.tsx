import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';

import {lazy,Suspense} from 'react'
const App=lazy(()=>import('./App.tsx'))
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback="Tree Hut…"><App /></Suspense>
  </StrictMode>,
);
